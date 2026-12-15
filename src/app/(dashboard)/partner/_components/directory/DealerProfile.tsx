"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";

import type { PartnerDealerDetail } from "@/lib/partner/directory";
import { DEALER_STATUS_LABEL, DEALER_STATUS_TONE } from "@/lib/partner/directoryRules";
import { CustomerTable } from "./CustomerTable";
import { DocumentWall } from "./DocumentWall";
import { DownloadButton, Empty, Failed, Fields, fmtDate, getJson, Hero, Loading, Monogram, Panel, Pill, Tabs } from "./ui";

const pretty = (v: string | null) => {
    const s = (v ?? "").replaceAll("_", " ").trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : null;
};

export function DealerProfile({ id }: { id: string }) {
    const [tab, setTab] = useState<"details" | "documents" | "customers">("details");
    const api = `/api/partner/dealers/${encodeURIComponent(id)}`;
    const { data, error, isLoading, refetch } = useQuery({
        queryKey: ["partner-dealer", id],
        queryFn: () => getJson<PartnerDealerDetail>(api),
    });
    if (isLoading) return <Loading />;
    if (error || !data) return <Failed error={error} retry={() => refetch()} />;

    const { dealer: d, business, bank, people, documents, customers } = data;
    return (
        <div className="space-y-6">
            <Hero
                back={{ href: "/partner/dealers", label: "Dealer directory" }}
                lead={<Monogram name={d.name} size="lg" />}
                title={d.name}
                sub={
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span className="font-mono">{d.dealer_code ?? "No code yet"}</span>
                        <span>{[d.city, d.state].filter(Boolean).join(", ")}</span>
                        <Pill tone={DEALER_STATUS_TONE[d.status]}>{DEALER_STATUS_LABEL[d.status]}</Pill>
                    </span>
                }
                actions={
                    <DownloadButton
                        tone="onDark"
                        href={`${api}/documents`}
                        label="All documents (ZIP)"
                        disabled={!documents.some((x) => x.available)}
                    />
                }
                stats={[
                    { label: "Documents", value: documents.length },
                    { label: "Customers", value: d.customers },
                    { label: "KYC approved", value: d.kyc_approved },
                    { label: "Finance", value: d.finance_enabled ? "On" : "Off" },
                ]}
            />

            <Tabs
                value={tab}
                onChange={setTab}
                tabs={[
                    { id: "details", label: "Details" },
                    { id: "documents", label: "Documents", count: documents.length },
                    { id: "customers", label: "Customers", count: customers.length },
                ]}
            />

            {tab === "details" && (
                <div className="grid gap-5 lg:grid-cols-2">
                    <Panel title="Business">
                        <Fields
                            items={[
                                { label: "Company type", value: pretty(d.company_type) },
                                { label: "Dealer type", value: pretty(d.dealer_type) },
                                { label: "GSTIN", value: d.gstin, mono: true },
                                { label: "PAN", value: business.pan, mono: true },
                                ...(business.cin ? [{ label: "CIN", value: business.cin, mono: true }] : []),
                                { label: "Pincode", value: d.pincode },
                                { label: "Business address", value: d.address, wide: true },
                                ...(business.registered_address && business.registered_address !== d.address
                                    ? [{ label: "Registered address", value: business.registered_address, wide: true }]
                                    : []),
                            ]}
                        />
                    </Panel>
                    <Panel title="Owner and contact">
                        <Fields
                            items={[
                                { label: "Owner", value: d.owner_name },
                                { label: "Phone", value: d.phone },
                                { label: "Email", value: d.email },
                                { label: "Aadhaar", value: data.owner_aadhaar, mono: true },
                                { label: "iTarang salesperson", value: data.sales_contact.name },
                                { label: "Salesperson phone", value: data.sales_contact.phone },
                            ]}
                        />
                    </Panel>
                    <Panel title="Bank account">
                        <Fields
                            items={[
                                { label: "Bank", value: bank.bank_name },
                                { label: "Account holder", value: bank.beneficiary },
                                { label: "Account number", value: bank.account_number, mono: true },
                                { label: "IFSC", value: bank.ifsc, mono: true },
                            ]}
                        />
                    </Panel>
                    <Panel title="Onboarding timeline">
                        {data.timeline.length === 0 ? (
                            <p className="text-sm text-ink-muted">No dates recorded.</p>
                        ) : (
                            <ol className="relative ml-1.5 space-y-5 border-l-2 border-brand-100">
                                {data.timeline.map((t) => (
                                    <li key={t.label} className="relative pl-5">
                                        <span
                                            aria-hidden
                                            className="absolute -left-[7px] top-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-sky"
                                        />
                                        <p className="text-sm font-medium text-ink">{t.label}</p>
                                        <p className="text-xs text-ink-muted">{fmtDate(t.at)}</p>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </Panel>
                    {people.length > 0 && (
                        <div className="lg:col-span-2">
                            <Panel title="Partners and directors">
                                <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                    {people.map((p, i) => (
                                        <li key={`${p.name}-${i}`} className="flex gap-3">
                                            <Monogram name={p.name} />
                                            <div className="min-w-0 text-sm">
                                                <p className="break-words font-medium text-ink">{p.name}</p>
                                                <p className="text-ink-muted">{[p.role, p.phone].filter(Boolean).join(" · ")}</p>
                                                {p.pan && <p className="font-mono text-xs text-ink-muted">PAN {p.pan}</p>}
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </Panel>
                        </div>
                    )}
                </div>
            )}

            {tab === "documents" && <DocumentWall groups={[{ group: "Dealer documents", items: documents }]} />}

            {tab === "customers" &&
                (customers.length === 0 ? (
                    <Empty title="No customers yet">Customers this dealer adds will appear here with their KYC.</Empty>
                ) : (
                    <div className="space-y-3">
                        <div className="flex justify-end">
                            <DownloadButton
                                href={`/api/partner/customer-kyc?format=csv&dealer=${encodeURIComponent(d.id)}`}
                                label="Download CSV"
                            />
                        </div>
                        <CustomerTable rows={customers} showDealer={false} />
                    </div>
                ))}
        </div>
    );
}
