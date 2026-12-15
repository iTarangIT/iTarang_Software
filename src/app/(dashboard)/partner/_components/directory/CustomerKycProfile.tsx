"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, CircleDashed, XCircle } from "lucide-react";

import type { PartnerCustomerDetail } from "@/lib/partner/directory";
import { KYC_STAGE_LABEL, KYC_STAGE_TONE, type Tone } from "@/lib/partner/directoryRules";
import { leadStatusLabel } from "@/lib/whatsapp/labels";
import { DocumentWall } from "./DocumentWall";
import { DownloadButton, Failed, Fields, fmtDate, getJson, Hero, Loading, Monogram, Panel, Pill, Tabs } from "./ui";

const CHECK_ICON: Record<Tone, { icon: typeof CheckCircle2; cls: string }> = {
    good: { icon: CheckCircle2, cls: "text-success" },
    bad: { icon: XCircle, cls: "text-danger" },
    wait: { icon: CircleDashed, cls: "text-amber-600" },
    idle: { icon: CircleDashed, cls: "text-slate-400" },
};
const pretty = (v: string | null) => {
    const s = (v ?? "").replaceAll("_", " ").trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : null;
};

export function CustomerKycProfile({ leadId }: { leadId: string }) {
    const [tab, setTab] = useState<"details" | "documents">("details");
    const api = `/api/partner/customer-kyc/${encodeURIComponent(leadId)}`;
    const { data, error, isLoading, refetch } = useQuery({
        queryKey: ["partner-customer", leadId],
        queryFn: () => getJson<PartnerCustomerDetail>(api),
    });
    if (isLoading) return <Loading />;
    if (error || !data) return <Failed error={error} retry={() => refetch()} />;

    const { customer: c, personal: p, bank, vehicle, co_borrowers, checks, documents } = data;
    const passed = checks.filter((x) => x.tone === "good").length;
    return (
        <div className="space-y-6">
            <Hero
                back={{ href: "/partner/customer-kyc", label: "Customer KYC" }}
                lead={<Monogram name={c.name} size="lg" />}
                title={c.name}
                sub={
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <span className="break-all font-mono">{c.reference_id ?? c.lead_id}</span>
                        {c.dealer_id ? (
                            <Link
                                href={`/partner/dealers/${encodeURIComponent(c.dealer_id)}`}
                                className="underline decoration-white/40 underline-offset-4 hover:text-white hover:decoration-white"
                            >
                                {c.dealer_name ?? c.dealer_id}
                            </Link>
                        ) : (
                            <span>No dealer yet</span>
                        )}
                        <Pill tone={KYC_STAGE_TONE[c.stage]}>{KYC_STAGE_LABEL[c.stage]}</Pill>
                    </span>
                }
                actions={
                    <DownloadButton
                        tone="onDark"
                        href={`${api}/documents`}
                        label="All documents (ZIP)"
                        disabled={!documents.some((g) => g.items.some((d) => d.available))}
                    />
                }
                stats={[
                    { label: "Documents", value: c.documents },
                    { label: "Checks verified", value: checks.length ? `${passed} of ${checks.length}` : "None yet" },
                    { label: "Co-borrower", value: co_borrowers.length || "None" },
                    { label: "Last updated", value: <span className="text-lg">{fmtDate(c.updated_at)}</span> },
                ]}
            />

            <Tabs
                value={tab}
                onChange={setTab}
                tabs={[
                    { id: "details", label: "KYC details" },
                    { id: "documents", label: "Documents", count: c.documents },
                ]}
            />

            {tab === "documents" ? (
                <DocumentWall groups={documents} />
            ) : (
                <div className="grid gap-5 lg:grid-cols-2">
                    <Panel title="Personal details">
                        <Fields
                            items={[
                                { label: "Full name", value: c.name },
                                { label: "Father or husband", value: p.father_or_husband },
                                { label: "Date of birth", value: p.dob ? fmtDate(p.dob) : null },
                                { label: "Marital status", value: pretty(p.marital_status) },
                                { label: "Phone", value: c.phone },
                                { label: "Email", value: p.email },
                                { label: "Aadhaar", value: p.aadhaar, mono: true },
                                { label: "PAN", value: p.pan, mono: true },
                                { label: "Current address", value: p.current_address, wide: true },
                                { label: "Permanent address", value: p.permanent_address, wide: true },
                            ]}
                        />
                    </Panel>

                    <Panel
                        title="KYC checks"
                        aside={
                            checks.length > 0 && (
                                <span className="text-sm tabular-nums text-ink-muted">
                                    {passed} of {checks.length} verified
                                </span>
                            )
                        }
                    >
                        {checks.length === 0 ? (
                            <p className="text-sm text-ink-muted">No checks have been run for this customer yet.</p>
                        ) : (
                            <ul className="divide-y divide-border">
                                {checks.map((k) => {
                                    const { icon: Icon, cls } = CHECK_ICON[k.tone];
                                    return (
                                        <li key={`${k.applicant}-${k.label}`} className="flex items-center gap-3 py-2.5">
                                            <Icon className={`h-5 w-5 shrink-0 ${cls}`} aria-hidden />
                                            <span className="min-w-0 flex-1">
                                                <span className="block text-sm font-medium text-ink">{k.label}</span>
                                                <span className="block text-xs text-ink-muted">
                                                    {[k.applicant, k.score, fmtDate(k.at)].filter(Boolean).join(" · ")}
                                                </span>
                                            </span>
                                            <Pill tone={k.tone}>{k.status}</Pill>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                    </Panel>

                    <Panel title="Application">
                        <Fields
                            items={[
                                { label: "File status", value: leadStatusLabel(c.kyc_status) },
                                { label: "Consent", value: pretty(c.consent_status) },
                                { label: "Payment", value: pretty(c.payment_method) },
                                { label: "Product", value: c.product },
                                { label: "Vehicle RC", value: vehicle.rc, mono: true },
                                { label: "Vehicle ownership", value: pretty(vehicle.ownership) },
                                { label: "Vehicle owner", value: vehicle.owner_name },
                                { label: "Created", value: fmtDate(c.created_at) },
                            ]}
                        />
                    </Panel>

                    <Panel title="Bank account">
                        <Fields
                            items={[
                                { label: "Bank", value: bank.bank_name },
                                { label: "Branch", value: bank.branch },
                                { label: "Account number", value: bank.account_number, mono: true },
                                { label: "IFSC", value: bank.ifsc, mono: true },
                            ]}
                        />
                    </Panel>

                    {co_borrowers.map((b) => (
                        <Panel key={b.id} title="Co-borrower">
                            <Fields
                                items={[
                                    { label: "Full name", value: b.name },
                                    { label: "Relationship", value: pretty(b.relationship) },
                                    { label: "Phone", value: b.phone },
                                    { label: "Date of birth", value: b.dob ? fmtDate(b.dob) : null },
                                    { label: "Aadhaar", value: b.aadhaar, mono: true },
                                    { label: "PAN", value: b.pan, mono: true },
                                    { label: "Address", value: b.address, wide: true },
                                ]}
                            />
                        </Panel>
                    ))}
                </div>
            )}
        </div>
    );
}
