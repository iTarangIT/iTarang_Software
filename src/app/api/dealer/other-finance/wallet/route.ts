/** GET /api/dealer/other-finance/wallet?month=YYYY-MM&format=csv — balance + ledger (statement). */
import { dealerCaller, ofRoute, ok } from "@/lib/other-finance/api";
import { ledger, walletSummary } from "@/lib/other-finance/wallet";
import { effectivePrices } from "@/lib/other-finance/settings";
import { chargeLabel, PAYMENT_PLAN_LABEL, paymentPlanSentence } from "@/lib/other-finance/payment-structure";
import { walletFileCharges } from "@/lib/other-finance/views";

export const dynamic = "force-dynamic";

const KIND: Record<string, string> = { topup: "Recharge", charge: "Charge", refund: "Refund", manual_credit: "Credit by iTarang", reversal: "Reversal", adjustment: "Adjustment" };

export const GET = ofRoute(async (req: Request) => {
  const { dealerCode } = await dealerCaller();
  const url = new URL(req.url);
  const month = url.searchParams.get("month");
  const [summary, lines, prices] = await Promise.all([walletSummary(dealerCode), ledger(dealerCode, { month, limit: 500 }), effectivePrices(dealerCode)]);
  if (url.searchParams.get("format") === "csv") {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Date", "Type", "Payment", "Description", "Amount", "Balance after", "File", "Reference"];
    const rows = lines.map((l) => [
      new Date(l.created_at).toISOString().slice(0, 19).replace("T", " "),
      KIND[l.kind] ?? l.kind,
      chargeLabel(l) ?? "",
      l.description ?? "",
      l.amount,
      l.balance_after,
      l.plan_id ?? "",
      l.provider_event_id ?? l.reason ?? "",
    ]);
    const csv = [head, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
    return new Response("\uFEFF" + csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="wallet-statement-${month ?? "all"}.csv"` },
    });
  }
  return ok({
    wallet: summary,
    prices,
    payment_plan: { mode: prices.charge_mode, label: PAYMENT_PLAN_LABEL[prices.charge_mode], amount: prices.per_file, sentence: paymentPlanSentence(prices) },
    files: await walletFileCharges(dealerCode, prices),
    ledger: lines.map((l) => ({ ...l, payment_label: chargeLabel(l) })),
    month,
  });
});
