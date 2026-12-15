// GET /api/partner/customer-kyc                                      every customer's KYC standing
// GET /api/partner/customer-kyc?format=csv&q=&stage=&dealer=&docs=   the same list as a CSV
//
// The CSV carries no Aadhaar, PAN or bank number and masks the phone, the same
// as the admin KYC export (/api/admin/exports/kyc.xlsx).
import { guardApi } from "@/lib/auth/apiGuard";
import { successResponse, withErrorHandler } from "@/lib/api-utils";
import { csvDate, csvDateTime, csvPretty, csvResponse } from "@/lib/leads/queueCsv";
import { listPartnerCustomers } from "@/lib/partner/directory";
import { csvSafe, filterCustomers, KYC_STAGE_LABEL, PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";
import { leadStatusLabel } from "@/lib/whatsapp/labels";
import { maskPhone } from "@/lib/whatsapp/notifications";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async (req: Request) => {
    const gate = await guardApi(PARTNER_DIRECTORY_ROLES);
    if (!gate.ok) return gate.response;

    const all = await listPartnerCustomers();
    const sp = new URL(req.url).searchParams;
    if (sp.get("format") !== "csv") return successResponse(all);

    const rows = filterCustomers(all, {
        q: sp.get("q") ?? "",
        stage: sp.get("stage") ?? "",
        dealer: sp.get("dealer") ?? "",
        docs: sp.get("docs") ?? "",
    });
    return csvResponse({
        rows,
        total: rows.length,
        filename: "customer-kyc",
        columns: [
            { header: "File no.", value: (r) => csvSafe(r.reference_id ?? r.lead_id) },
            { header: "Customer", value: (r) => csvSafe(r.name) },
            { header: "Phone", value: (r) => (r.phone ? maskPhone(r.phone) : "") },
            { header: "City", value: (r) => csvSafe(r.city) },
            { header: "State", value: (r) => csvSafe(r.state) },
            { header: "Dealer code", value: (r) => csvSafe(r.dealer_id) },
            { header: "Dealer", value: (r) => csvSafe(r.dealer_name) },
            { header: "KYC stage", value: (r) => KYC_STAGE_LABEL[r.stage] },
            { header: "File status", value: (r) => leadStatusLabel(r.kyc_status) },
            { header: "Consent", value: (r) => csvPretty(r.consent_status) },
            { header: "Payment", value: (r) => csvPretty(r.payment_method) },
            { header: "Product", value: (r) => csvSafe(r.product) },
            { header: "Co-borrower", value: (r) => (r.has_co_borrower ? "Yes" : "No") },
            { header: "Documents", value: (r) => String(r.documents) },
            { header: "Created on", value: (r) => csvDate(csvDateTime(r.created_at)) },
            { header: "Last updated", value: (r) => csvDateTime(r.updated_at) },
        ],
    });
});
