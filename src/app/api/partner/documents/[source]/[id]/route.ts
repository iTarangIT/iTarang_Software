// GET /api/partner/documents/<source>/<row id>          download the file
// GET /api/partner/documents/<source>/<row id>?view=1   show it in the preview
//
// The browser names a ROW, never a storage path. The file rule decides and the
// open is logged (src/lib/partner/documentFiles.ts).
import { guardApi } from "@/lib/auth/apiGuard";
import { errorResponse, withErrorHandler } from "@/lib/api-utils";
import { attachment, openPartnerDocument, requestIp } from "@/lib/partner/documentFiles";
import { isDocumentSource, PARTNER_DIRECTORY_ROLES } from "@/lib/partner/directoryRules";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Only these are shown in the page; anything else (an SVG can carry script) downloads.
const INLINE = /^(application\/pdf|image\/(jpeg|png|webp|gif))$/;

export const GET = withErrorHandler(
    async (req: Request, { params }: { params: Promise<{ source: string; id: string }> }) => {
        const gate = await guardApi(PARTNER_DIRECTORY_ROLES);
        if (!gate.ok) return gate.response;
        const { source, id } = await params;
        if (!isDocumentSource(source)) return errorResponse("Document not found.", 404);

        const f = await openPartnerDocument(gate.user, source, id, requestIp(req));
        if (!f.ok) return errorResponse(f.message, f.status);
        const res = attachment(f.buffer, f.contentType, f.filename);
        if (new URL(req.url).searchParams.get("view") === "1" && INLINE.test(f.contentType)) {
            res.headers.set("Content-Disposition", `inline; filename="${f.filename}"`);
        }
        return res;
    },
);
