/**
 * E-409 end-to-end on database-1 (sandbox) ONLY: what the Sales Head sets for a
 * dealer is what the file, the wallet and WhatsApp do. Drives the real modules.
 *
 *   node --import tsx --env-file=.env.local scripts/_e2e-other-finance-dealer-control.ts
 *
 * Uses one UNSUBMITTED file (OF_FILE_NO, default OF-2026-00002) and restores the
 * file, its verification row, the dealer configuration and the wallet. Leaves
 * bell notifications and KYC history lines on that test file. Nothing is sent
 * (WhatsApp dry run, SMS / email / Razorpay keys blanked) and no provider check
 * runs: the only Submit that goes through has every check switched off.
 */
process.env.WA_DRY_RUN = "1";
// Dry run only: pretend Meta approved these, to see which template each message picks.
process.env.WA_TEMPLATES_APPROVED = "lead_action,of_wallet_low,of_score_ready";
for (const k of Object.keys(process.env)) if (/RAZORPAY|EXOTEL|SMTP|MAIL|RESEND|MSG91|DECENTRO|DIGIO|VAPID/.test(k)) process.env[k] = "";
export {};

const FILE_NO = process.env.OF_FILE_NO || "OF-2026-00002";
let failures = 0;
const check = (name: string, ok: boolean, info?: unknown) => {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${info !== undefined ? `  ${JSON.stringify(info)}` : ""}`);
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { db } = await import("@/lib/db");
  const { and, eq, gte, inArray } = await import("drizzle-orm");
  const { otherFinancePlans, otherFinanceVerifications, otherFinanceDealerConfigs, consentRecords, dealerWalletLedger, dealerWallets, leads, users } = await import("@/lib/db/schema");
  const settings = await import("@/lib/other-finance/settings");
  const wallet = await import("@/lib/other-finance/wallet");
  const vc = await import("@/lib/other-finance/verification-charge");
  const gate = await import("@/lib/other-finance/kyc-submit-gate");
  const files = await import("@/lib/other-finance/files");
  const submit = await import("@/lib/other-finance/submit");
  const views = await import("@/lib/other-finance/views");
  const auto = await import("@/lib/other-finance/auto-recharge");
  const notify = await import("@/lib/other-finance/notify");
  const { ofTemplateStatus } = await import("@/lib/other-finance/wa-status");
  const { dryRunSends, dryRunClear } = await import("@/lib/whatsapp/dry-run");

  const host = new URL(process.env.DATABASE_URL!).hostname.split(".")[0];
  console.log("DB:", host);
  if (host !== "database-1") throw new Error("refusing to run outside database-1 (sandbox)");

  const [plan] = await db.select().from(otherFinancePlans).where(eq(otherFinancePlans.file_no, FILE_NO)).limit(1);
  if (!plan || plan.status !== "checks_pending" || plan.required_checks) throw new Error(`${FILE_NO} is not an unsubmitted file`);
  const DEALER = plan.dealer_code;
  const [admin] = await db.select({ id: users.id }).from(users).where(eq(users.role, "admin")).limit(1);
  const by = admin?.id ?? null;
  const [cfg0] = await db.select().from(otherFinanceDealerConfigs).where(eq(otherFinanceDealerConfigs.dealer_code, DEALER)).limit(1);
  if (!cfg0) throw new Error("dealer has no configuration row to restore");
  const [ver0] = await db.select().from(otherFinanceVerifications).where(eq(otherFinanceVerifications.plan_id, plan.id)).limit(1);
  const w0 = await wallet.getOrCreateDealerWallet(DEALER);
  const balance0 = wallet.n(w0.balance);
  const t0 = new Date();
  const consents0 = await db.select().from(consentRecords).where(eq(consentRecords.lead_id, plan.lead_id));
  if (!consents0.length) throw new Error("the file's customer has no consent row to use");
  const now = () => db.select().from(otherFinancePlans).where(eq(otherFinancePlans.id, plan.id)).then((r) => r[0]);
  const lead = { id: plan.lead_id, dealer_id: DEALER, payment_method: "other_finance" };

  try {
    console.log("\n── 1. configuration is stored and priced");
    await settings.setDealerConfig(DEALER, { charge_mode: "step", verification_prices: null, processing_charge: null, disbursal_charge: null, required_checks: ["pan", "credit_report"], recharge_amount: 750, wa_notifications: { results: false, wallet_short: true }, wa_templates: null }, by);
    const p = await settings.effectivePrices(DEALER);
    check("checks and recharge read back", p.checks.join() === "pan,credit_report" && p.recharge_amount === 750, { checks: p.checks, recharge: p.recharge_amount });
    check("step total = PAN + report + dispatch", p.step_total === p.verification_prices.pan + p.processing_charge + p.disbursal_charge, p.step_total);
    const g = await gate.kycSubmitWalletGate(lead);
    check("Submit gate quotes only the required checks", !g.message.includes("Aadhaar") && g.message.includes("PAN"), g.message);
    check("a check that is off is never charged", (await vc.chargeVerificationOnce(plan.lead_id, "bank", by)) === 0);

    console.log("\n── 2. checks frozen at Submit");
    await vc.freezeModeAndChargeAtSubmit(plan.lead_id, by);
    await settings.setDealerConfig(DEALER, { required_checks: ["aadhaar"] }, by);
    const d = await views.fileDetail(plan.id);
    check("file keeps its checks after the dealer changes", d.checks.join() === "pan,credit_report", d.checks);
    await db.update(otherFinancePlans).set({ charge_mode: plan.charge_mode, required_checks: null }).where(eq(otherFinancePlans.id, plan.id));

    console.log("\n── 3. WhatsApp submit, one-time ₹300, wallet too low");
    dryRunClear();
    await db.update(otherFinancePlans).set({ channel: "whatsapp" }).where(eq(otherFinancePlans.id, plan.id));
    await settings.setDealerConfig(DEALER, { charge_mode: "full_file", full_file_charge: balance0 + 300, recharge_amount: null, required_checks: [] }, by);
    check("short wallet parks the file", (await submit.submitFromChat(plan.lead_id, null)) === "waiting_wallet" && (await now()).status === "waiting_wallet");
    console.log("\n── 4. recharge resumes it");
    await settings.setDealerConfig(DEALER, { full_file_charge: 300 }, by);
    if (balance0 < 300) await wallet.postManualCredit({ dealerCode: DEALER, amount: 300, reason: "e2e E-409 credit", description: "Manual credit (e2e E-409)", postedBy: by });
    dryRunClear();
    await files.advanceWaitingFiles(DEALER);
    await wait(6000);
    const after = await now();
    check("₹300 taken once, checks frozen as none", !!after.full_file_charge_ledger_id && Array.isArray(after.required_checks) && after.required_checks.length === 0);
    check("no consent yet: the file waits", after.status === "checks_pending", after.status);
    await db.update(consentRecords).set({ consent_status: "verified" }).where(eq(consentRecords.lead_id, plan.lead_id));
    dryRunClear();
    await files.advanceFile(plan.id, { trigger: "consent" });
    await wait(4000);
    const released = await now();
    check("file went on to the dealer without a credit report", released.status === "approved", released.status);
    check("results message stays off when Sales switched it off", !dryRunSends().some((s) => /result|approved|ready/i.test(s.body)), dryRunSends().map((s) => s.body.slice(0, 60)));
    const fc = (await views.walletFileCharges(DEALER, await settings.effectivePrices(DEALER))).find((f) => f.plan_id === plan.id);
    check("wallet summary: one-time full payment ₹300 of ₹300", fc?.mode === "full_file" && fc.paid === 300 && fc.total === 300, fc);

    console.log("\n── 5. auto-recharge rule uses the Sales Head's amount");
    await settings.setDealerConfig(DEALER, { recharge_amount: 900 }, by);
    const ar = await auto.saveAutoRecharge(DEALER, { enabled: true, threshold: 200 });
    check("amount follows the configuration", ar.amount === 900 && ar.threshold === 200, { amount: ar.amount });

    console.log("\n── 5b. messages and templates (a dealer with WhatsApp; the house account never gets dealer messages)");
    const others = (await db.select().from(otherFinanceDealerConfigs)).filter((c) => c.dealer_code !== DEALER);
    let tested = false;
    for (const c of others) {
      const [l] = await db.select({ id: leads.id }).from(leads).where(eq(leads.dealer_id, c.dealer_code)).limit(1);
      if (!l) continue;
      const fake = { id: plan.id, file_no: "E2E", lead_id: l.id, dealer_code: c.dealer_code, status: "waiting_wallet" } as never;
      const say = async (cfg: object) => {
        await settings.setDealerConfig(c.dealer_code, cfg, by);
        dryRunClear();
        await notify.notifyWalletShort(fake, 100, 300);
        return dryRunSends().map((s) => s.body);
      };
      try {
        const own = await say({ wa_notifications: null, wa_templates: null });
        const gen = await say({ wa_templates: { wallet_short: "general" } });
        const off = await say({ wa_notifications: { wallet_short: false } });
        check("wallet message uses its own template", own.length === 1 && own[0].includes("itarang_of_wallet_low"), own);
        check("Sales picks the general template instead", gen.length === 1 && gen[0].includes("itarang_lead_action_required"), gen);
        check("switched off = no WhatsApp", off.length === 0);
        tested = true;
      } finally {
        await db.update(otherFinanceDealerConfigs).set(c).where(eq(otherFinanceDealerConfigs.dealer_code, c.dealer_code));
      }
      break;
    }
    if (!tested) console.log("SKIP  no other dealer with a lead");

    console.log("\n── 6. templates (dealer ones: as approved above for the dry run)");
    const st = await ofTemplateStatus();
    console.log(`general ${st.general.name}: ${st.general.ready ? "ready" : "NOT ready"}`);
    for (const t of st.templates) console.log(`  ${t.audience.padEnd(8)} ${String(t.message).padEnd(16)} ${t.name ?? "(general)"} ${t.name ? (t.ready ? "ready" : "NOT ready") : ""}`);
  } finally {
    console.log("\n── restore");
    await wait(1500);
    for (const c of consents0) await db.update(consentRecords).set(c).where(eq(consentRecords.id, c.id));
    await db.update(otherFinancePlans).set(plan).where(eq(otherFinancePlans.id, plan.id));
    if (ver0) await db.update(otherFinanceVerifications).set(ver0).where(eq(otherFinanceVerifications.plan_id, plan.id));
    await db.update(otherFinanceDealerConfigs).set(cfg0).where(eq(otherFinanceDealerConfigs.dealer_code, DEALER));
    const lines = await db.select().from(dealerWalletLedger).where(and(eq(dealerWalletLedger.dealer_code, DEALER), gte(dealerWalletLedger.created_at, t0), inArray(dealerWalletLedger.kind, ["charge", "manual_credit"])));
    for (const l of lines.sort((a, b) => Number(a.amount) - Number(b.amount))) {
      try { await wallet.reverseLedgerLine({ ledgerId: l.id, reason: "e2e E-409 clean-up", postedBy: by }); } catch (e) { console.log("reverse", l.id, (e as Error).message); }
    }
    await db.update(dealerWallets).set({ auto_recharge_enabled: w0.auto_recharge_enabled, auto_recharge_threshold: w0.auto_recharge_threshold, auto_recharge_amount: w0.auto_recharge_amount }).where(eq(dealerWallets.dealer_code, DEALER));
    const end = await now();
    check("file restored", end.status === plan.status && end.channel === plan.channel && end.required_checks === null && !end.full_file_charge_ledger_id);
    const balance1 = wallet.n((await wallet.getOrCreateDealerWallet(DEALER)).balance);
    check("wallet restored", Math.abs(balance1 - balance0) < 0.01, { before: balance0, after: balance1 });
  }
}
main().then(
  () => { console.log(failures ? `\n${failures} FAILED` : "\nALL PASS"); process.exit(failures ? 1 : 0); },
  (e) => { console.error(e); process.exit(1); },
);
