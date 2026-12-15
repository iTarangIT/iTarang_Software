"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, FileText, MapPin, Phone, UserRound } from "lucide-react";

import {
    DEALER_STATUS_LABEL,
    DEALER_STATUS_TONE,
    DEALER_STATUSES,
    filterDealers,
    stateKey,
    type PartnerDealerRow,
} from "@/lib/partner/directoryRules";
import {
    DownloadButton,
    Empty,
    Failed,
    getJson,
    Hero,
    Loading,
    Monogram,
    Picker,
    Pill,
    SearchBox,
    StageChips,
    toQuery,
    useUrlFilters,
} from "./ui";

const PAGE = 24;

export function DealerDirectory() {
    const { data, error, isLoading, refetch } = useQuery({
        queryKey: ["partner-dealers"],
        queryFn: () => getJson<PartnerDealerRow[]>("/api/partner/dealers"),
    });
    const { values, set, clear, active } = useUrlFilters(["q", "status", "state"] as const);
    const [shown, setShown] = useState(PAGE);

    const all = useMemo(() => data ?? [], [data]);
    // The chips count what the other filters leave, so a chip's number is what it opens.
    const beforeStatus = useMemo(() => filterDealers(all, { q: values.q, state: values.state }), [all, values.q, values.state]);
    const rows = useMemo(() => filterDealers(beforeStatus, { status: values.status }), [beforeStatus, values.status]);
    const states = useMemo(
        () =>
            [...new Map(all.filter((d) => d.state).map((d) => [stateKey(d.state), d.state!])).entries()]
                .map(([value, label]) => ({ value, label }))
                .sort((a, b) => a.label.localeCompare(b.label)),
        [all],
    );

    if (isLoading) return <Loading />;
    if (error) return <Failed error={error} retry={() => refetch()} />;

    const change = (k: "q" | "status" | "state", v: string) => {
        set(k, v);
        setShown(PAGE);
    };
    const query = toQuery({ ...values, format: "csv" });
    return (
        <div className="space-y-6">
            <Hero
                title="Dealer directory"
                sub="Every dealer, their papers and their customers."
                actions={<DownloadButton tone="onDark" href={`/api/partner/dealers?${query}`} label="Download CSV" disabled={rows.length === 0} />}
                stats={[
                    { label: "Dealers", value: all.length },
                    { label: "Active", value: all.filter((d) => d.status === "active").length },
                    { label: "Dealer documents", value: all.reduce((n, d) => n + d.documents, 0) },
                    { label: "Customers", value: all.reduce((n, d) => n + d.customers, 0) },
                ]}
            />

            <div className="space-y-3">
                <div className="flex flex-wrap gap-3">
                    <SearchBox value={values.q} onChange={(v) => change("q", v)} label="Search name, code, phone, GSTIN or city" />
                    <Picker value={values.state} onChange={(v) => change("state", v)} label="State" all="All states" options={states} />
                </div>
                <StageChips
                    label="Dealer status"
                    value={values.status}
                    onChange={(v) => change("status", v)}
                    total={beforeStatus.length}
                    options={DEALER_STATUSES.map((s) => ({
                        value: s,
                        label: DEALER_STATUS_LABEL[s],
                        tone: DEALER_STATUS_TONE[s],
                        count: beforeStatus.filter((d) => d.status === s).length,
                    }))}
                />
            </div>

            {rows.length === 0 ? (
                <Empty title={active ? "No dealer matches these filters" : "No dealers yet"}>
                    {active && (
                        <button type="button" onClick={clear} className="font-medium text-brand-700 hover:underline">
                            Clear filters
                        </button>
                    )}
                </Empty>
            ) : (
                <>
                    <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                        {rows.slice(0, shown).map((d) => (
                            <DealerCard key={d.id} d={d} />
                        ))}
                    </ul>
                    {rows.length > shown && (
                        <div className="text-center">
                            <button
                                type="button"
                                onClick={() => setShown((n) => n + PAGE)}
                                className="h-10 rounded-lg border border-border bg-white px-5 text-sm font-medium text-ink hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-sky"
                            >
                                Show more ({rows.length - shown} left)
                            </button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

function DealerCard({ d }: { d: PartnerDealerRow }) {
    const share = d.customers ? Math.round((d.kyc_approved / d.customers) * 100) : 0;
    return (
        <li>
            <Link
                href={`/partner/dealers/${encodeURIComponent(d.id)}`}
                className="group flex h-full flex-col rounded-2xl border border-border bg-white shadow-card transition-[box-shadow,border-color] hover:border-brand-300 hover:shadow-pop focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-sky"
            >
                <div className="flex flex-1 flex-col p-5">
                    <div className="flex items-start gap-3">
                        <Monogram name={d.name} />
                        <div className="min-w-0 flex-1">
                            <p className="break-words font-semibold leading-snug text-ink">{d.name}</p>
                            <p className="mt-0.5 break-all font-mono text-xs text-ink-muted">{d.dealer_code ?? "No code yet"}</p>
                        </div>
                        <Pill tone={DEALER_STATUS_TONE[d.status]}>{DEALER_STATUS_LABEL[d.status]}</Pill>
                    </div>
                    <ul className="mt-4 space-y-1.5 text-sm text-ink-muted">
                        <Line icon={UserRound}>{d.owner_name ?? "Owner not recorded"}</Line>
                        <Line icon={Phone}>{d.phone ?? "Phone not recorded"}</Line>
                        <Line icon={MapPin}>
                            {(d.city ? [d.city, d.state].filter(Boolean).join(", ") : (d.address ?? d.state)) ?? "Location not recorded"}
                        </Line>
                    </ul>
                </div>
                <div className="border-t border-border px-5 py-3.5">
                    <div className="flex items-center justify-between gap-3 text-xs text-ink-muted">
                        <span className="inline-flex items-center gap-1.5">
                            <FileText className="h-3.5 w-3.5" aria-hidden />
                            {d.documents} {d.documents === 1 ? "document" : "documents"}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                            {d.customers === 0 ? "No customers yet" : `${d.kyc_approved} of ${d.customers} customers KYC approved`}
                            <ChevronRight
                                className="h-4 w-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transition-none"
                                aria-hidden
                            />
                        </span>
                    </div>
                    <div aria-hidden className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-brand-sky" style={{ width: `${share}%` }} />
                    </div>
                </div>
            </Link>
        </li>
    );
}

function Line({ icon: Icon, children }: { icon: typeof Phone; children: string }) {
    return (
        <li className="flex items-center gap-2">
            <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
            <span className="truncate">{children}</span>
        </li>
    );
}
