"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";

import { KYC_STAGE_LABEL, KYC_STAGE_TONE, type PartnerCustomerRow } from "@/lib/partner/directoryRules";
import { leadStatusLabel } from "@/lib/whatsapp/labels";
import { fmtDate, Monogram, Pill } from "./ui";

const PAGE = 25;

/** Customers as rows on a wide screen and as stacked cards on a phone. */
export function CustomerTable({ rows, showDealer = true }: { rows: PartnerCustomerRow[]; showDealer?: boolean }) {
    const [shown, setShown] = useState(PAGE);
    const cols = showDealer
        ? "md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.6fr)_minmax(0,1.7fr)_5.5rem_6.5rem_1.25rem]"
        : "md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.7fr)_5.5rem_6.5rem_1.25rem]";
    return (
        <div className="overflow-hidden rounded-2xl border border-border bg-white shadow-card">
            <div aria-hidden className={`hidden gap-4 border-b border-border bg-bg px-5 py-2.5 text-xs font-medium text-ink-muted md:grid ${cols}`}>
                <span>Customer</span>
                {showDealer && <span>Dealer</span>}
                <span>KYC</span>
                <span className="text-right">Documents</span>
                <span>Updated</span>
                <span />
            </div>
            <ul className="divide-y divide-border">
                {rows.slice(0, shown).map((c) => (
                    <li key={c.lead_id}>
                        <Link
                            href={`/partner/customer-kyc/${encodeURIComponent(c.lead_id)}`}
                            className={`group grid gap-x-4 gap-y-2 px-5 py-3.5 hover:bg-brand-50/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-sky md:items-center ${cols}`}
                        >
                            <span className="flex min-w-0 items-center gap-3">
                                <Monogram name={c.name} />
                                <span className="min-w-0">
                                    <span className="block truncate text-sm font-semibold text-ink">{c.name}</span>
                                    <span className="block truncate text-xs text-ink-muted">
                                        {[c.phone, c.city].filter(Boolean).join(" · ") || "No phone recorded"}
                                    </span>
                                </span>
                            </span>
                            {showDealer && (
                                <span className="min-w-0 text-sm text-ink">
                                    <span className="block truncate">{c.dealer_name ?? "No dealer yet"}</span>
                                </span>
                            )}
                            <span className="min-w-0">
                                <Pill tone={KYC_STAGE_TONE[c.stage]}>{KYC_STAGE_LABEL[c.stage]}</Pill>
                                <span className="mt-1 block truncate text-xs text-ink-muted">{leadStatusLabel(c.kyc_status)}</span>
                            </span>
                            <span className="text-sm tabular-nums text-ink md:text-right">
                                {c.documents}
                                <span className="text-ink-muted md:hidden"> documents</span>
                            </span>
                            <span className="text-xs text-ink-muted">{fmtDate(c.updated_at)}</span>
                            <ChevronRight
                                aria-hidden
                                className="hidden h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none md:block"
                            />
                        </Link>
                    </li>
                ))}
            </ul>
            {rows.length > shown && (
                <button
                    type="button"
                    onClick={() => setShown((n) => n + PAGE)}
                    className="w-full border-t border-border py-3 text-sm font-medium text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-sky"
                >
                    Show more ({rows.length - shown} left)
                </button>
            )}
        </div>
    );
}
