// GET /api/partner/dealers/<account id | application id> — one dealer, view only.
import { guardApi } from "@/lib/auth/apiGuard";
import { errorResponse, successResponse, withErrorHandler } from "@/lib/api-utils";
import { seesFullDealerIds } from "@/lib/kyc/dealerIdMask";
import { getPartnerDealer } from "@/lib/partner/directory";
import { PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ id: string }> }) => {
    const gate = await guardApi(PARTNER_DIRECTORY_ROLES);
    if (!gate.ok) return gate.response;
    const data = await getPartnerDealer((await params).id, seesFullDealerIds(gate.user.role));
    return data ? successResponse(data) : errorResponse("Dealer not found.", 404);
});
