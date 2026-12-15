// GET /api/partner/customer-kyc/<lead id> — one customer's KYC, view only.
import { guardApi } from "@/lib/auth/apiGuard";
import { errorResponse, successResponse, withErrorHandler } from "@/lib/api-utils";
import { seesFullDealerIds } from "@/lib/kyc/dealerIdMask";
import { getPartnerCustomer } from "@/lib/partner/directory";
import { PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ leadId: string }> }) => {
    const gate = await guardApi(PARTNER_DIRECTORY_ROLES);
    if (!gate.ok) return gate.response;
    const data = await getPartnerCustomer((await params).leadId, seesFullDealerIds(gate.user.role));
    return data ? successResponse(data) : errorResponse("Customer not found.", 404);
});
