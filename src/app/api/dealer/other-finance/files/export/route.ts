/**
 * GET /api/dealer/other-finance/files/export?tab=&q=&emi=&city=&from=&to=
 * CSV of the dealer's Other/Self Finance files — the same filters as the list on
 * the Other/Self Finance home page (file-filters.ts), with every detail per file:
 * customer, plan, EMI progress, payments, credit check and access period.
 */
import { NextResponse } from "next/server";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { leads, otherFinanceInstallments, otherFinancePayments, otherFinancePlans } from "@/lib/db/schema";
import { dealerCaller, ofRoute } from "@/lib/other-finance/api";
import { istDate } from "@/lib/other-finance/collections-rules";
import { emiStateOf, EMI_STATES, fileDate, filterFiles, filtersFromQuery } from "@/lib/other-finance/file-filters";
import { fileRows } from "@/lib/other-finance/views";
import { csvEscape } from "@/lib/leads/queueCsv";

export const dynamic = "force-dynamic";

const MODE: Record<string, string> = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", cheque: "Cheque", qr: "QR" };
const ist = (d: Date | string | null | undefined) => (d ? new Date(new Date(d).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10) : "");
const amt = (v: unknown) => (v == null || v === "" ? "" : Math.round(Number(v) * 100) / 100);

export const GET = ofRoute(async (req: Request) => {
  const { dealerCode } = await dealerCaller();
  const filters = filtersFromQuery(new URL(req.url).searchParams);
  const today = istDate();

  const plans = await db.select().from(otherFinancePlans).where(eq(otherFinancePlans.dealer_code, dealerCode)).orderBy(desc(otherFinancePlans.updated_at));
  const rows = filterFiles(await fileRows(plans), filters, today);
  const ids = rows.map((r) => r.id);
  const leadIds = rows.map((r) => r.lead_id);

  const [leadRows, insts, pays] = ids.length
    ? await Promise.all([
        db.select({ id: leads.id, father: leads.father_or_husband_name, address: leads.current_address, permanent: leads.permanent_address, state: leads.state, created_at: leads.created_at }).from(leads).where(inArray(leads.id, leadIds)),
        db.select({ plan_id: otherFinanceInstallments.plan_id, due_date: otherFinanceInstallments.due_date }).from(otherFinanceInstallments).where(inArray(otherFinanceInstallments.plan_id, ids)).orderBy(asc(otherFinanceInstallments.seq)),
        db.select().from(otherFinancePayments).where(inArray(otherFinancePayments.plan_id, ids)).orderBy(asc(otherFinancePayments.paid_on), asc(otherFinancePayments.recorded_at)),
      ])
    : [[], [], []];
  const leadById = new Map(leadRows.map((l) => [l.id, l]));
  const lastDue = new Map<string, string>();
  for (const i of insts) lastDue.set(i.plan_id, String(i.due_date));
  const paysByPlan = new Map<string, typeof pays>();
  for (const p of pays) if (!p.reversed_at) paysByPlan.set(p.plan_id, [...(paysByPlan.get(p.plan_id) ?? []), p]);
  const planById = new Map(plans.map((p) => [p.id, p]));
  const emiLabel = Object.fromEntries(EMI_STATES.map((e) => [e.id, e.label]));

  const header = [
    "File no", "Lead ID", "Customer", "Father / husband name", "Phone", "Address", "City", "State", "File status", "EMI state", "Channel",
    "Lead created", "File opened", "Dispatched on", "File date", "Battery model", "Battery serial",
    "Selling price", "Down payment", "Loan amount", "Interest %", "EMI", "Tenure (months)", "First EMI date", "Last EMI date",
    "EMIs total", "EMIs paid", "EMIs overdue", "Total EMI amount", "EMI collected", "Outstanding", "Overdue amount", "Max days late",
    "Next EMI no", "Next EMI date", "Next EMI amount due",
    "Down payment received", "Payments recorded", "Total received", "Last payment date", "Last payment amount", "Last payment mode", "Last payment reference",
    "Credit score", "Credit report", "Decision", "Approval condition", "Access until", "Closed on", "Close reason", "Moved from",
  ];
  const lines = [header.map(csvEscape).join(",")];
  for (const r of rows) {
    const l = leadById.get(r.lead_id);
    const p = planById.get(r.id);
    const g = r.progress;
    const ps = paysByPlan.get(r.id) ?? [];
    const dp = ps.filter((x) => x.kind === "down_payment").reduce((s, x) => s + Number(x.amount), 0);
    const last = ps.filter((x) => x.kind !== "down_payment").at(-1) ?? ps.at(-1);
    const snap = (p?.battery_snapshot ?? null) as { moved_from?: string | null; source?: string } | null;
    lines.push(
      [
        r.file_no, r.lead_id, r.customer, l?.father ?? "", r.phone ?? "", l?.address || l?.permanent || "", r.city ?? "", l?.state ?? "",
        r.status_label, emiLabel[emiStateOf(r, today)] ?? "", r.channel,
        ist(l?.created_at), ist(r.created_at), ist(r.disbursed_at), fileDate(r), r.battery ?? "", r.battery_serial ?? "",
        amt(r.plan?.price), amt(r.plan?.down), amt(r.plan?.loan), amt(r.plan?.rate), amt(r.plan?.emi), r.plan?.months ?? "", r.plan?.first_due ?? "", lastDue.get(r.id) ?? "",
        g?.total_count ?? "", g?.paid_count ?? "", g?.overdue_count ?? "", amt(g?.total), amt(g?.paid), amt(g?.outstanding), amt(g?.overdue_amount), g?.max_overdue_days ?? "",
        g?.next_due?.seq ?? "", g?.next_due?.due_date ?? "", amt(g?.next_due?.remaining),
        amt(dp), ps.length, amt(ps.reduce((s, x) => s + Number(x.amount), 0)),
        last ? String(last.paid_on) : "", last ? amt(last.amount) : "", last ? MODE[last.mode] ?? last.mode : "", last?.reference ?? "",
        r.credit_score ?? "", r.credit_report_status ?? "", r.decision ?? "", r.condition_text ?? "", ist(r.access_until), ist(p?.closed_at), p?.close_reason ?? "",
        snap?.moved_from ?? (snap?.source === "moved_from_ayansh_nbfc" ? "AYANSH ENGINEERING (NBFC)" : ""),
      ].map(csvEscape).join(","),
    );
  }
  lines.push("");
  lines.push(["Files", rows.length].map(csvEscape).join(","));
  lines.push(["Loan amount", rows.reduce((s, r) => s + (r.plan?.loan ?? 0), 0)].map(csvEscape).join(","));
  lines.push(["EMI collected", rows.reduce((s, r) => s + (r.progress?.paid ?? 0), 0)].map(csvEscape).join(","));
  lines.push(["Outstanding", rows.reduce((s, r) => s + (r.progress?.outstanding ?? 0), 0)].map(csvEscape).join(","));
  lines.push(["Overdue", rows.reduce((s, r) => s + (r.progress?.overdue_amount ?? 0), 0)].map(csvEscape).join(","));
  const applied = [filters.tab !== "all" && `tab ${filters.tab}`, filters.q && `search "${filters.q}"`, filters.emi && emiLabel[filters.emi], filters.city && `city ${filters.city}`, (filters.from || filters.to) && `file date ${filters.from || "…"} to ${filters.to || "…"}`].filter(Boolean).join("; ");
  lines.push(["Filters", applied || "none"].map(csvEscape).join(","));

  const body = "﻿" + lines.join("\r\n") + "\r\n";
  return new NextResponse(body, {
    status: 200,
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="other_finance_files_${today}.csv"`, "Cache-Control": "no-store" },
  });
});
