// GET /api/partner/customer-kyc/<lead id>/documents — all KYC papers as one ZIP.
import { guardApi } from "@/lib/auth/apiGuard";
import { errorResponse, withErrorHandler } from "@/lib/api-utils";
import { getPartnerCustomer } from "@/lib/partner/directory";
import { attachment, requestIp, zipPartnerDocuments } from "@/lib/partner/documentFiles";
import { downloadName, PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export const GET = withErrorHandler(async (req: Request, { params }: { params: Promise<{ leadId: string }> }) => {
    const gate = await guardApi(PARTNER_DIRECTORY_ROLES);
    if (!gate.ok) return gate.response;
    const d = await getPartnerCustomer((await params).leadId, false);
    if (!d) return errorResponse("Customer not found.", 404);
    const { buffer, included } = await zipPartnerDocuments(gate.user, d.documents, requestIp(req));
    if (included === 0) return errorResponse("None of this customer's files could be read from storage.", 404);
    return attachment(buffer, "application/zip", downloadName([d.customer.name, "KYC"], "zip"));
});
