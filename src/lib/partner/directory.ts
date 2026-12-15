// Partner directory queries. Server-only and READ-ONLY: nothing in this file
// writes. Aadhaar never leaves in full; PAN and bank account numbers follow the
// same rule as everywhere else (seesFullDealerIds: Admin, CEO, Sales Head).

import { sql, type SQL } from "drizzle-orm";

import { db } from "@/lib/db";
import { maskAadhaar } from "@/lib/kyc/aadhaarMask";
import { maskBankAccount, maskDealerIdsDeep } from "@/lib/kyc/dealerIdMask";
import { maskPan } from "@/lib/kyc/panMask";
import { stateCodeFromGstin } from "@/lib/leads/quote-pdf/config";
import { gstStateName } from "@/lib/leads/quote-pdf/gst-states";
import { resolveDealerAddress } from "@/lib/onboarding/dealer-address";
import { filesProxyTarget } from "@/lib/storage/fileAccess";
import { viewableFileUrl } from "@/lib/storage/legacyUrl";
import {
    checkOutcome,
    checkScore,
    dealerStatus,
    documentLabel,
    fileKind,
    kycStage,
    titleCase,
    type DocumentSource,
    type PartnerCustomerRow,
    type PartnerDealerRow,
    type PartnerDocument,
    type Tone,
} from "@/lib/partner/directoryRules";

async function rows<T>(q: SQL): Promise<T[]> {
    const r = (await db.execute(q)) as unknown;
    return ((r as { rows?: T[] }).rows ?? r) as T[];
}

type Json = Record<string, unknown>;

const iso = (v: unknown): string | null => {
    if (!v) return null;
    const d = v instanceof Date ? v : new Date(String(v));
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
};
const text = (v: unknown): string | null => {
    const s = v === null || v === undefined ? "" : String(v).trim();
    return s || null;
};
const isUuid = (v: string) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);

// Same rule as the Dealer Validation queue: a form the dealer never sent in is
// not a dealer yet.
const SUBMITTED = sql`(a.onboarding_status <> 'draft' OR a.submitted_at IS NOT NULL)
    AND NOT (a.onboarding_status = 'withdrawn' AND a.submitted_at IS NULL)`;
const LIVE_DOC = sql`d.doc_status NOT IN ('superseded', 'pending_correction')`;
// accounts also holds buyback vendors; they are not dealers.
const DEALER_ACCOUNT = sql`ac.onboarding_status NOT LIKE 'vendor%'`;
const LIVE_LEAD = sql`l.deleted_by_admin_at IS NULL AND l.deleted_by_dealer_at IS NULL`;

// ── dealers ─────────────────────────────────────────────────────────────────

type AccountRow = Json & { id: string };
type ApplicationRow = Json & { id: string };

/** The application that stands for a dealer: approved first, then the latest. */
function pickApplication(apps: ApplicationRow[]): ApplicationRow | null {
    const rank = (a: ApplicationRow) => (a.onboarding_status === "approved" ? 1 : 0);
    const at = (a: ApplicationRow) => new Date(String(a.updated_at ?? 0)).getTime() || 0;
    return [...apps].sort((x, y) => rank(y) - rank(x) || at(y) - at(x))[0] ?? null;
}

function shapeDealer(
    account: AccountRow | null,
    app: ApplicationRow | null,
    counts: { documents: number; customers: number; kyc_approved: number },
): PartnerDealerRow {
    const gst = (app?.gst_principal ?? null) as Json | null;
    const gstin = text(account?.gstin) ?? text(app?.gst_number);
    return {
        id: account?.id ?? app!.id,
        dealer_code: text(account?.dealer_code) ?? account?.id ?? text(app?.dealer_code),
        name: text(account?.business_entity_name) ?? text(app?.company_name) ?? text(app?.owner_name) ?? "Unnamed dealer",
        owner_name: text(app?.owner_name) ?? text(account?.contact_name),
        phone: text(account?.contact_phone) ?? text(app?.owner_phone),
        email: text(account?.contact_email) ?? text(app?.owner_email),
        gstin,
        company_type: text(app?.company_type),
        dealer_type: text(app?.dealer_type),
        city: titleCase(text(account?.city) ?? text(app?.city) ?? text(gst?.city)) || null,
        // Most dealers have no state saved, but a GSTIN starts with its state's code.
        state:
            titleCase(text(account?.state) ?? text(app?.state) ?? text(gst?.state)) ||
            gstStateName(stateCodeFromGstin(gstin)),
        pincode: text(account?.pincode) ?? text(app?.pincode) ?? text(gst?.pincode),
        address:
            [text(account?.address_line1), text(account?.address_line2)].filter(Boolean).join(", ") ||
            resolveDealerAddress(app?.business_address, gst ? { principal: gst } : null) ||
            null,
        status: dealerStatus({
            accountStatus: text(account?.status),
            onboardingStatus: text(app?.onboarding_status),
            reviewStatus: text(app?.review_status),
        }),
        finance_enabled: app?.finance_enabled === true,
        salesperson: text(app?.sales_manager_name),
        onboarded_at: iso(app?.approved_at ?? account?.created_at ?? app?.submitted_at),
        ...counts,
    };
}

const APPLICATION_COLUMNS = sql`
    a.id::text AS id, a.dealer_code, a.company_name, a.company_type, a.dealer_type, a.gst_number,
    a.owner_name, a.owner_phone, a.owner_email, a.city, a.state, a.pincode, a.business_address,
    a.onboarding_status, a.review_status, a.finance_enabled, a.sales_manager_name, a.submitted_at, a.approved_at, a.updated_at,
    a.provider_raw_response #> '{submissionSnapshot,gstAddresses,principal}' AS gst_principal`;

export async function listPartnerDealers(): Promise<PartnerDealerRow[]> {
    const [accounts, apps, docs, customers] = await Promise.all([
        rows<AccountRow>(sql`SELECT ac.* FROM accounts ac WHERE ${DEALER_ACCOUNT}`),
        rows<ApplicationRow>(sql`SELECT ${APPLICATION_COLUMNS} FROM dealer_onboarding_applications a WHERE ${SUBMITTED}`),
        rows<{ id: string; n: number }>(sql`
            SELECT d.application_id::text AS id, count(DISTINCT d.document_type)::int AS n
              FROM dealer_onboarding_documents d WHERE ${LIVE_DOC} GROUP BY 1`),
        rows<{ dealer_id: string; kyc_status: string | null; n: number }>(sql`
            SELECT l.dealer_id, l.kyc_status, count(*)::int AS n FROM leads l
             WHERE l.dealer_id IS NOT NULL AND ${LIVE_LEAD} GROUP BY 1, 2`),
    ]);

    const docCount = new Map(docs.map((d) => [d.id, Number(d.n)]));
    const custCount = new Map<string, { customers: number; kyc_approved: number }>();
    for (const c of customers) {
        const at = custCount.get(c.dealer_id) ?? { customers: 0, kyc_approved: 0 };
        at.customers += Number(c.n);
        if (kycStage(c.kyc_status) === "approved") at.kyc_approved += Number(c.n);
        custCount.set(c.dealer_id, at);
    }
    const appsByCode = new Map<string, ApplicationRow[]>();
    for (const a of apps) {
        const code = text(a.dealer_code);
        if (code) appsByCode.set(code, [...(appsByCode.get(code) ?? []), a]);
    }

    const out: PartnerDealerRow[] = [];
    const used = new Set<string>();
    for (const acc of accounts) {
        const code = text(acc.dealer_code);
        const mine = [
            ...(appsByCode.get(acc.id) ?? []),
            ...(code && code !== acc.id ? (appsByCode.get(code) ?? []) : []),
        ];
        mine.forEach((a) => used.add(a.id));
        const app = pickApplication(mine);
        // An account opened without an application (demo, test and our own
        // accounts) is left out, so the list matches Dealer Verification.
        if (!app) continue;
        out.push(
            shapeDealer(acc, app, {
                documents: docCount.get(app.id) ?? 0,
                ...(custCount.get(acc.id) ?? { customers: 0, kyc_approved: 0 }),
            }),
        );
    }
    for (const a of apps) {
        if (used.has(a.id)) continue;
        out.push(shapeDealer(null, a, { documents: docCount.get(a.id) ?? 0, customers: 0, kyc_approved: 0 }));
    }
    return out.sort((x, y) => x.name.localeCompare(y.name, "en", { sensitivity: "base" }));
}

export type PartnerDealerDetail = {
    dealer: PartnerDealerRow;
    business: { pan: string | null; cin: string | null; registered_address: string | null; source: string | null };
    bank: { bank_name: string | null; account_number: string | null; ifsc: string | null; beneficiary: string | null };
    people: { role: string; name: string; phone: string | null; email: string | null; pan: string | null }[];
    owner_aadhaar: string | null;
    sales_contact: { name: string | null; phone: string | null; email: string | null };
    timeline: { label: string; at: string }[];
    documents: PartnerDocument[];
    customers: PartnerCustomerRow[];
};

/** `id` is an account id or, for a dealer without an account yet, an application id. */
async function findDealer(id: string): Promise<{ account: AccountRow | null; app: ApplicationRow | null } | null> {
    const [account] = await rows<AccountRow>(
        sql`SELECT ac.* FROM accounts ac WHERE ac.id = ${id} AND ${DEALER_ACCOUNT} LIMIT 1`,
    );
    if (account) {
        const code = text(account.dealer_code) ?? account.id;
        const apps = await rows<ApplicationRow>(sql`
            SELECT a.*, ${APPLICATION_COLUMNS} FROM dealer_onboarding_applications a
             WHERE a.dealer_code IN (${account.id}, ${code}) AND ${SUBMITTED}`);
        return { account, app: pickApplication(apps) };
    }
    if (!isUuid(id)) return null;
    const [app] = await rows<ApplicationRow>(sql`
        SELECT a.*, ${APPLICATION_COLUMNS} FROM dealer_onboarding_applications a
         WHERE a.id = ${id}::uuid AND ${SUBMITTED} LIMIT 1`);
    return app ? { account: null, app } : null;
}

/** The link when it is a file in our own storage; a provider link or nothing reads as null. */
const stored = (url: unknown): string | null => {
    const u = viewableFileUrl(text(url));
    return u && filesProxyTarget(u) ? u : null;
};

function shapeDocument(d: {
    source: DocumentSource;
    id: string;
    label: string;
    url: unknown;
    file_name?: unknown;
    status?: unknown;
    uploaded_at?: unknown;
}): PartnerDocument {
    const o = checkOutcome(text(d.status));
    return {
        source: d.source,
        id: d.id,
        label: d.label,
        file_name: text(d.file_name),
        kind: fileKind(text(d.url)),
        // Most rows are never ticked one by one, so "pending" here would read
        // as a problem on a dealer who was approved long ago.
        tone: o.tone === "wait" ? "idle" : o.tone,
        status: o.tone === "wait" ? "Uploaded" : o.label,
        uploaded_at: iso(d.uploaded_at),
        available: !!stored(d.url),
    };
}

async function dealerDocuments(app: ApplicationRow | null): Promise<PartnerDocument[]> {
    if (!app) return [];
    const docs = await rows<Json>(sql`
        SELECT DISTINCT ON (d.document_type) d.id::text AS id, d.document_type, d.file_name, d.file_url,
               d.verification_status, d.uploaded_at
          FROM dealer_onboarding_documents d
         WHERE d.application_id = ${app.id}::uuid AND ${LIVE_DOC}
         ORDER BY d.document_type, d.uploaded_at DESC`);
    const out = docs.map((d) =>
        shapeDocument({
            source: "dealer",
            id: String(d.id),
            label: documentLabel(text(d.document_type)),
            url: d.file_url,
            file_name: d.file_name,
            status: d.verification_status,
            uploaded_at: d.uploaded_at,
        }),
    );
    if (text(app.signed_agreement_url)) {
        out.push(
            shapeDocument({
                source: "agreement",
                id: app.id,
                label: "Signed dealer agreement",
                url: app.signed_agreement_url,
                status: "signed",
                uploaded_at: app.agreement_completed_at ?? app.signed_at,
            }),
        );
    }
    return out;
}

function personRows(snapshot: unknown, role: string): PartnerDealerDetail["people"] {
    if (!Array.isArray(snapshot)) return [];
    return snapshot.flatMap((p: Json | null) => {
        const name = text(p?.name) ?? text(p?.fullName);
        if (!p || !name) return [];
        return [
            {
                role,
                name,
                phone: text(p.phone) ?? text(p.mobile),
                email: text(p.email),
                pan: text(p.pan) ?? text(p.panNumber),
            },
        ];
    });
}

function submissionOwnership(app: ApplicationRow | null): Json {
    try {
        const raw = app?.provider_raw_response;
        const parsed = (typeof raw === "string" ? JSON.parse(raw) : raw) as { submissionSnapshot?: { ownership?: Json } } | null;
        return parsed?.submissionSnapshot?.ownership ?? {};
    } catch {
        return {};
    }
}

export async function getPartnerDealer(id: string, fullIds: boolean): Promise<PartnerDealerDetail | null> {
    const found = await findDealer(id);
    if (!found) return null;
    const { account, app } = found;
    const [documents, customers] = await Promise.all([
        dealerDocuments(app),
        account ? listPartnerCustomers(account.id) : Promise.resolve([]),
    ]);
    const ownership = submissionOwnership(app);
    // Masked by field, not only by shape: a mistyped PAN is still somebody's PAN.
    const pan = (v: string | null) => (fullIds ? v : maskPan(v));
    const accountNo = (v: string | null) => (fullIds ? v : maskBankAccount(v));
    const events: [string, unknown][] = [
        ["Application sent", app?.submitted_at],
        ["Approved", app?.approved_at],
        ["Rejected", app?.onboarding_status === "rejected" ? app?.rejected_at : null],
        ["Agreement signed", app?.agreement_completed_at ?? app?.signed_at],
        ["Account opened", account?.created_at],
    ];

    const data: PartnerDealerDetail = {
        dealer: shapeDealer(account, app, {
            documents: documents.filter((d) => d.source === "dealer").length,
            customers: customers.length,
            kyc_approved: customers.filter((c) => c.stage === "approved").length,
        }),
        business: {
            pan: pan(text(account?.pan) ?? text(app?.pan_number)),
            cin: text(app?.cin_number),
            registered_address: resolveDealerAddress(app?.registered_address, null) || null,
            source: text(app?.source),
        },
        bank: {
            bank_name: text(account?.bank_name) ?? text(app?.bank_name),
            account_number: accountNo(text(account?.bank_account_number) ?? text(app?.account_number)),
            ifsc: text(account?.ifsc_code) ?? text(app?.ifsc_code),
            beneficiary: text(account?.bank_beneficiary_name) ?? text(app?.beneficiary_name),
        },
        people: [...personRows(ownership.partners, "Partner"), ...personRows(ownership.directors, "Director")].map((p) => ({
            ...p,
            pan: pan(p.pan),
        })),
        owner_aadhaar: maskAadhaar(app?.owner_aadhaar_no),
        sales_contact: {
            name: text(app?.sales_manager_name),
            phone: text(app?.sales_manager_mobile),
            email: text(app?.sales_manager_email),
        },
        timeline: events
            .flatMap(([label, v]) => {
                const at = iso(v);
                return at ? [{ label, at }] : [];
            })
            .sort((a, b) => a.at.localeCompare(b.at)),
        documents,
        customers,
    };
    return maskDealerIdsDeep(data, fullIds);
}

// ── customer KYC ────────────────────────────────────────────────────────────

function shapeCustomer(l: Json, documents: number, hasCoBorrower: boolean): PartnerCustomerRow {
    return {
        lead_id: String(l.id),
        reference_id: text(l.reference_id),
        name: text(l.full_name) ?? text(l.owner_name) ?? "Unnamed customer",
        phone: text(l.phone) ?? text(l.mobile) ?? text(l.owner_contact),
        city: titleCase(text(l.city)) || null,
        state: titleCase(text(l.state)) || null,
        dealer_id: text(l.dealer_id),
        dealer_name: text(l.dealer_name),
        kyc_status: text(l.kyc_status),
        stage: kycStage(text(l.kyc_status)),
        consent_status: text(l.consent_status),
        payment_method: text(l.payment_method),
        product: text(l.asset_model),
        has_co_borrower: hasCoBorrower,
        documents,
        created_at: iso(l.created_at),
        updated_at: iso(l.updated_at),
    };
}

export async function listPartnerCustomers(dealerId?: string): Promise<PartnerCustomerRow[]> {
    const list = await rows<Json>(sql`
        SELECT l.id, l.reference_id, l.full_name, l.owner_name, l.phone, l.mobile, l.owner_contact, l.city, l.state,
               l.dealer_id, ac.business_entity_name AS dealer_name, l.kyc_status, l.consent_status, l.payment_method,
               l.asset_model, l.created_at, l.updated_at,
               EXISTS (SELECT 1 FROM co_borrowers cb WHERE cb.lead_id = l.id) AS co_borrower,
               (COALESCE(k.n, 0) + COALESCE(c.n, 0) + COALESCE(o.n, 0) + COALESCE(s.n, 0))::int AS documents
          FROM leads l
          LEFT JOIN accounts ac ON ac.id = l.dealer_id
          LEFT JOIN (SELECT lead_id, count(DISTINCT (doc_for, doc_type)) AS n FROM kyc_documents
                      WHERE file_url IS NOT NULL AND NOT purged GROUP BY 1) k ON k.lead_id = l.id
          LEFT JOIN (SELECT lead_id, count(DISTINCT (co_borrower_id, document_type)) AS n FROM co_borrower_documents
                      WHERE document_url IS NOT NULL GROUP BY 1) c ON c.lead_id = l.id
          LEFT JOIN (SELECT lead_id, count(*) AS n FROM other_document_requests
                      WHERE COALESCE(file_url, document_url) IS NOT NULL GROUP BY 1) o ON o.lead_id = l.id
          LEFT JOIN (SELECT lead_id, count(DISTINCT consent_for) AS n FROM consent_records
                      WHERE signed_consent_url IS NOT NULL GROUP BY 1) s ON s.lead_id = l.id
         WHERE ${LIVE_LEAD}
           AND ${dealerId ? sql`l.dealer_id = ${dealerId}` : sql`(l.dealer_id IS NOT NULL OR k.n > 0)`}
         ORDER BY l.updated_at DESC`);
    return list.map((l) => shapeCustomer(l, Number(l.documents) || 0, l.co_borrower === true));
}

export type PartnerCustomerDetail = {
    customer: PartnerCustomerRow;
    personal: {
        father_or_husband: string | null;
        dob: string | null;
        email: string | null;
        aadhaar: string | null;
        pan: string | null;
        marital_status: string | null;
        current_address: string | null;
        permanent_address: string | null;
    };
    bank: { bank_name: string | null; account_number: string | null; ifsc: string | null; branch: string | null };
    vehicle: { rc: string | null; ownership: string | null; owner_name: string | null; battery_type: string | null };
    co_borrowers: {
        id: string;
        name: string;
        relationship: string | null;
        phone: string | null;
        dob: string | null;
        aadhaar: string | null;
        pan: string | null;
        address: string | null;
    }[];
    checks: { label: string; applicant: string; tone: Tone; status: string; score: string | null; at: string | null }[];
    documents: { group: string; items: PartnerDocument[] }[];
};

const day = (v: unknown): string | null => {
    if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    const i = iso(v);
    // Read the calendar day in IST: an IST midnight is the previous day in UTC.
    return i ? new Date(new Date(i).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10) : null;
};

// "borrower" is the older word for the CO-borrower in doc_for and consent_for.
const isPrimary = (v: unknown) => v === "primary" || v === "customer" || !v;

export async function getPartnerCustomer(leadId: string, fullIds: boolean): Promise<PartnerCustomerDetail | null> {
    const [lead] = await rows<Json>(sql`
        SELECT l.*, ac.business_entity_name AS dealer_name FROM leads l LEFT JOIN accounts ac ON ac.id = l.dealer_id
         WHERE l.id = ${leadId} AND ${LIVE_LEAD} LIMIT 1`);
    if (!lead) return null;

    const [personal, coBorrowers, checks, kyc, coDocs, requested, consents] = await Promise.all([
        rows<Json>(sql`SELECT * FROM personal_details WHERE lead_id = ${leadId} ORDER BY updated_at DESC LIMIT 1`),
        rows<Json>(sql`SELECT * FROM co_borrowers WHERE lead_id = ${leadId} ORDER BY created_at`),
        rows<Json>(sql`
            SELECT DISTINCT ON (applicant, verification_type) applicant, verification_type, status, admin_action,
                   match_score, COALESCE(admin_action_at, completed_at, updated_at) AS at
              FROM kyc_verifications
             WHERE lead_id = ${leadId} AND verification_type <> 'esign_consent_sync'
             ORDER BY applicant, verification_type, created_at DESC`),
        rows<Json>(sql`
            SELECT DISTINCT ON (doc_for, doc_type) id, doc_for, doc_type, file_name, file_url, verification_status, uploaded_at
              FROM kyc_documents WHERE lead_id = ${leadId} AND file_url IS NOT NULL AND NOT purged
             ORDER BY doc_for, doc_type, uploaded_at DESC NULLS LAST`),
        rows<Json>(sql`
            SELECT DISTINCT ON (co_borrower_id, document_type) id, document_type, file_name, document_url,
                   verification_status, uploaded_at
              FROM co_borrower_documents WHERE lead_id = ${leadId} AND document_url IS NOT NULL
             ORDER BY co_borrower_id, document_type, uploaded_at DESC NULLS LAST`),
        rows<Json>(sql`
            SELECT id, doc_label, document_name, COALESCE(file_url, document_url) AS url, status, uploaded_at
              FROM other_document_requests
             WHERE lead_id = ${leadId} AND COALESCE(file_url, document_url) IS NOT NULL
             ORDER BY uploaded_at DESC NULLS LAST`),
        rows<Json>(sql`
            SELECT DISTINCT ON (consent_for) id, consent_for, signed_consent_url AS url, consent_status,
                   COALESCE(signed_at, updated_at) AS at
              FROM consent_records WHERE lead_id = ${leadId} AND signed_consent_url IS NOT NULL
             ORDER BY consent_for, created_at DESC`),
    ]);

    const kycDocument = (d: Json) =>
        shapeDocument({
            source: "customer",
            id: String(d.id),
            label: documentLabel(text(d.doc_type)),
            url: d.file_url,
            file_name: d.file_name,
            status: d.verification_status,
            uploaded_at: d.uploaded_at,
        });
    const groups: PartnerCustomerDetail["documents"] = [
        { group: "Customer KYC", items: kyc.filter((d) => isPrimary(d.doc_for)).map(kycDocument) },
        {
            // A co-borrower's papers sit in either table, depending on when they were uploaded.
            group: "Co-borrower KYC",
            items: [
                ...kyc.filter((d) => !isPrimary(d.doc_for)).map(kycDocument),
                ...coDocs.map((d) =>
                    shapeDocument({
                        source: "co_borrower",
                        id: String(d.id),
                        label: documentLabel(text(d.document_type)),
                        url: d.document_url,
                        file_name: d.file_name,
                        status: d.verification_status,
                        uploaded_at: d.uploaded_at,
                    }),
                ),
            ],
        },
        {
            group: "Extra documents",
            items: requested.map((d) =>
                shapeDocument({
                    source: "requested",
                    id: String(d.id),
                    label: text(d.doc_label) ?? "Extra document",
                    url: d.url,
                    file_name: d.document_name,
                    status: d.status,
                    uploaded_at: d.uploaded_at,
                }),
            ),
        },
        {
            group: "Signed consent",
            items: consents.map((d) =>
                shapeDocument({
                    source: "consent",
                    id: String(d.id),
                    label: isPrimary(d.consent_for) ? "Customer consent" : "Co-borrower consent",
                    url: d.url,
                    status: d.consent_status,
                    uploaded_at: d.at,
                }),
            ),
        },
    ].filter((g) => g.items.length > 0);

    const p = personal[0] ?? {};
    const data: PartnerCustomerDetail = {
        customer: shapeCustomer(
            lead,
            groups.reduce((n, g) => n + g.items.length, 0),
            coBorrowers.length > 0,
        ),
        personal: {
            father_or_husband: text(lead.father_or_husband_name) ?? text(p.father_husband_name),
            dob: day(p.dob ?? lead.dob),
            email: text(p.email) ?? text(lead.owner_email),
            aadhaar: maskAadhaar(p.aadhaar_no),
            pan: fullIds ? text(p.pan_no) : maskPan(p.pan_no),
            marital_status: text(p.marital_status),
            current_address: text(lead.current_address) ?? text(p.local_address) ?? text(lead.local_address),
            permanent_address: text(lead.permanent_address) ?? text(p.permanent_address),
        },
        bank: {
            bank_name: text(p.bank_name),
            account_number: fullIds ? text(p.bank_account_number) : maskBankAccount(p.bank_account_number),
            ifsc: text(p.bank_ifsc),
            branch: text(p.bank_branch),
        },
        vehicle: {
            rc: text(lead.vehicle_rc) ?? text(p.vehicle_rc),
            ownership: text(lead.vehicle_ownership),
            owner_name: text(lead.vehicle_owner_name),
            battery_type: text(lead.battery_type),
        },
        co_borrowers: coBorrowers.map((c) => ({
            id: String(c.id),
            name: text(c.full_name) ?? "Unnamed co-borrower",
            relationship: text(c.relationship),
            phone: text(c.phone),
            dob: day(c.dob),
            aadhaar: maskAadhaar(c.aadhaar_no),
            pan: fullIds ? text(c.pan_no) : maskPan(c.pan_no),
            address: text(c.current_address) ?? text(c.address) ?? text(c.permanent_address),
        })),
        checks: checks.map((c) => {
            // A person's decision on the check outranks the provider's answer.
            const o = checkOutcome(text(c.admin_action) ?? text(c.status));
            return {
                label: documentLabel(text(c.verification_type)),
                applicant: isPrimary(c.applicant) ? "Customer" : "Co-borrower",
                tone: o.tone,
                status: o.label,
                score: checkScore(text(c.verification_type), c.match_score),
                at: iso(c.at),
            };
        }),
        documents: groups,
    };
    return maskDealerIdsDeep(data, fullIds);
}

// ── one stored document ─────────────────────────────────────────────────────

/** The stored link behind a document on these pages. Never sent to the browser. */
export async function locateDocument(
    source: DocumentSource,
    id: string,
): Promise<{ url: string | null; label: string; owner: string } | null> {
    const onLead = (table: SQL, url: SQL, label: SQL, where: SQL) => sql`
        SELECT ${url} AS url, ${label} AS label, COALESCE(l.full_name, l.owner_name, l.id) AS owner
          FROM ${table} x JOIN leads l ON l.id = x.lead_id
         WHERE x.id = ${id} AND ${LIVE_LEAD} AND ${where} LIMIT 1`;
    const always = sql`TRUE`;
    const q: Record<DocumentSource, SQL> = {
        dealer: sql`
            SELECT d.file_url AS url, d.document_type AS label, COALESCE(a.company_name, a.owner_name) AS owner
              FROM dealer_onboarding_documents d JOIN dealer_onboarding_applications a ON a.id = d.application_id
             WHERE d.id::text = ${id} AND ${LIVE_DOC} AND ${SUBMITTED} LIMIT 1`,
        agreement: sql`
            SELECT a.signed_agreement_url AS url, 'signed_dealer_agreement' AS label,
                   COALESCE(a.company_name, a.owner_name) AS owner
              FROM dealer_onboarding_applications a WHERE a.id::text = ${id} AND ${SUBMITTED} LIMIT 1`,
        customer: onLead(sql`kyc_documents`, sql`x.file_url`, sql`x.doc_type`, sql`NOT x.purged`),
        co_borrower: onLead(
            sql`co_borrower_documents`,
            sql`x.document_url`,
            sql`'co_borrower_' || x.document_type`,
            always,
        ),
        requested: onLead(
            sql`other_document_requests`,
            sql`COALESCE(x.file_url, x.document_url)`,
            sql`x.doc_label`,
            always,
        ),
        consent: onLead(sql`consent_records`, sql`x.signed_consent_url`, sql`'signed_consent_' || x.consent_for`, always),
    };
    const [row] = await rows<{ url: string | null; label: string | null; owner: string | null }>(q[source]);
    return row ? { url: stored(row.url), label: documentLabel(row.label), owner: text(row.owner) ?? "" } : null;
}
