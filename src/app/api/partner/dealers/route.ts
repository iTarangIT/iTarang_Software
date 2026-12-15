// GET /api/partner/dealers                                every dealer, for the directory
// GET /api/partner/dealers?format=csv&q=&status=&state=   the same list as a CSV
import { guardApi } from "@/lib/auth/apiGuard";
import { successResponse, withErrorHandler } from "@/lib/api-utils";
import { csvDate, csvDateTime, csvPretty, csvResponse } from "@/lib/leads/queueCsv";
import { listPartnerDealers } from "@/lib/partner/directory";
import { csvSafe, DEALER_STATUS_LABEL, filterDealers, PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async (req: Request) => {
    const gate = await guardApi(PARTNER_DIRECTORY_ROLES);
    if (!gate.ok) return gate.response;

    const all = await listPartnerDealers();
    const sp = new URL(req.url).searchParams;
    if (sp.get("format") !== "csv") return successResponse(all);

    const rows = filterDealers(all, {
        q: sp.get("q") ?? "",
        status: sp.get("status") ?? "",
        state: sp.get("state") ?? "",
    });
    return csvResponse({
        rows,
        total: rows.length,
        filename: "dealers",
        columns: [
            { header: "Dealer code", value: (r) => csvSafe(r.dealer_code) },
            { header: "Dealer name", value: (r) => csvSafe(r.name) },
            { header: "Owner", value: (r) => csvSafe(r.owner_name) },
            { header: "Phone", value: (r) => csvSafe(r.phone) },
            { header: "Email", value: (r) => csvSafe(r.email) },
            { header: "GSTIN", value: (r) => csvSafe(r.gstin) },
            { header: "Company type", value: (r) => csvPretty(r.company_type) },
            { header: "Dealer type", value: (r) => csvPretty(r.dealer_type) },
            { header: "Address", value: (r) => csvSafe(r.address) },
            { header: "City", value: (r) => csvSafe(r.city) },
            { header: "State", value: (r) => csvSafe(r.state) },
            { header: "Pincode", value: (r) => csvSafe(r.pincode) },
            { header: "Status", value: (r) => DEALER_STATUS_LABEL[r.status] },
            { header: "Finance enabled", value: (r) => (r.finance_enabled ? "Yes" : "No") },
            { header: "Salesperson", value: (r) => csvSafe(r.salesperson) },
            { header: "Onboarded on", value: (r) => csvDate(csvDateTime(r.onboarded_at)) },
            { header: "Dealer documents", value: (r) => String(r.documents) },
            { header: "Customers", value: (r) => String(r.customers) },
            { header: "Customers with KYC approved", value: (r) => String(r.kyc_approved) },
        ],
    });
});
