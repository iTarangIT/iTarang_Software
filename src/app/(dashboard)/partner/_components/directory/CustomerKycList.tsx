"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";

import {
    filterCustomers,
    KYC_STAGE_LABEL,
    KYC_STAGE_TONE,
    KYC_STAGES,
    type PartnerCustomerRow,
} from "@/lib/partner/directoryRules";
import { CustomerTable } from "./CustomerTable";
import {
    DownloadButton,
    Empty,
    Failed,
    getJson,
    Hero,
    Loading,
    Picker,
    SearchBox,
    StageChips,
    toQuery,
    useUrlFilters,
} from "./ui";

export function CustomerKycList() {
    const { data, error, isLoading, refetch } = useQuery({
        queryKey: ["partner-customer-kyc"],
        queryFn: () => getJson<PartnerCustomerRow[]>("/api/partner/customer-kyc"),
    });
    const { values, set, clear, active } = useUrlFilters(["q", "stage", "dealer", "docs"] as const);
    const all = useMemo(() => data ?? [], [data]);
    const beforeStage = useMemo(
        () => filterCustomers(all, { q: values.q, dealer: values.dealer, docs: values.docs }),
        [all, values.q, values.dealer, values.docs],
    );
    const rows = useMemo(() => filterCustomers(beforeStage, { stage: values.stage }), [beforeStage, values.stage]);
    const dealers = useMemo(
        () =>
            [...new Map(all.filter((c) => c.dealer_id).map((c) => [c.dealer_id!, c.dealer_name ?? c.dealer_id!])).entries()]
                .map(([value, label]) => ({ value, label }))
                .sort((a, b) => a.label.localeCompare(b.label)),
        [all],
    );

    if (isLoading) return <Loading />;
    if (error) return <Failed error={error} retry={() => refetch()} />;

    return (
        <div className="space-y-6">
            <Hero
                title="Customer KYC"
                sub="Every customer's details, checks and papers, across all dealers."
                actions={
                    <DownloadButton
                        tone="onDark"
                        href={`/api/partner/customer-kyc?${toQuery({ ...values, format: "csv" })}`}
                        label="Download CSV"
                        disabled={rows.length === 0}
                    />
                }
                stats={[
                    { label: "Customers", value: all.length },
                    { label: "KYC approved", value: all.filter((c) => c.stage === "approved").length },
                    { label: "In review", value: all.filter((c) => c.stage === "in_review").length },
                    { label: "With documents", value: all.filter((c) => c.documents > 0).length },
                ]}
            />
            <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                    <SearchBox value={values.q} onChange={(v) => set("q", v)} label="Search customer, phone, file no. or dealer" />
                    <Picker value={values.dealer} onChange={(v) => set("dealer", v)} label="Dealer" all="All dealers" options={dealers} />
                    <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-border bg-white px-3 text-sm text-ink">
                        <input
                            type="checkbox"
                            checked={values.docs === "1"}
                            onChange={(e) => set("docs", e.target.checked ? "1" : "")}
                            className="h-4 w-4 accent-brand-sky"
                        />
                        With documents only
                    </label>
                </div>
                <StageChips
                    label="KYC stage"
                    value={values.stage}
                    onChange={(v) => set("stage", v)}
                    total={beforeStage.length}
                    options={KYC_STAGES.map((s) => ({
                        value: s,
                        label: KYC_STAGE_LABEL[s],
                        tone: KYC_STAGE_TONE[s],
                        count: beforeStage.filter((c) => c.stage === s).length,
                    }))}
                />
            </div>
            {rows.length === 0 ? (
                <Empty title={active ? "No customer matches these filters" : "No customers yet"}>
                    {active && (
                        <button type="button" onClick={clear} className="font-medium text-brand-700 hover:underline">
                            Clear filters
                        </button>
                    )}
                </Empty>
            ) : (
                <CustomerTable key={toQuery(values)} rows={rows} />
            )}
        </div>
    );
}
