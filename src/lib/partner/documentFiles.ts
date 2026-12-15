// Opening the files behind the partner directory. Every open goes through the
// one file rule (canOpenStoredFile) and is written to file_access_log.

import JSZip from "jszip";

import { canOpenStoredFile, logFileOpen, type FileUser } from "@/lib/storage/fileAuthz";
import { filesProxyTarget } from "@/lib/storage/fileAccess";
import { contentTypeForName, readBucketObject } from "@/lib/storage/readStoredDocument";
import { locateDocument } from "@/lib/partner/directory";
import { downloadName, type DocumentSource, type PartnerDocument } from "@/lib/partner/directoryRules";

export type OpenedFile =
    | { ok: true; buffer: Buffer; contentType: string; filename: string }
    | { ok: false; status: 403 | 404; message: string };

export function requestIp(req: Request): string | null {
    return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

export async function openPartnerDocument(
    user: FileUser,
    source: DocumentSource,
    id: string,
    ip: string | null,
): Promise<OpenedFile> {
    const doc = await locateDocument(source, id);
    const target = doc?.url ? filesProxyTarget(doc.url) : null;
    if (!doc || !target) return { ok: false, status: 404, message: "This file is not stored in the CRM." };

    const { bucket, key } = target;
    const { allowed, file } = await canOpenStoredFile(user, bucket, key);
    await logFileOpen({ file, bucket, key, userId: user.id, role: user.role, via: "session", allowed, ip });
    if (!allowed) return { ok: false, status: 403, message: "Your login can't open this file." };

    const buffer = await readBucketObject(bucket, key);
    if (!buffer?.byteLength) return { ok: false, status: 404, message: "The file was not found in storage." };
    const ext = /\.([a-zA-Z0-9]{1,8})$/.exec(key)?.[1] ?? "";
    return {
        ok: true,
        buffer,
        contentType: contentTypeForName(key),
        filename: downloadName([doc.owner, doc.label], ext),
    };
}

/** One ZIP is built in memory on a small shared server, so it has a ceiling. */
const ZIP_LIMIT_BYTES = 120 * 1024 * 1024;

export async function zipPartnerDocuments(
    user: FileUser,
    groups: { group: string; items: PartnerDocument[] }[],
    ip: string | null,
): Promise<{ buffer: Buffer; included: number }> {
    const zip = new JSZip();
    const missed: string[] = [];
    let bytes = 0;
    let included = 0;
    for (const { group, items } of groups) {
        const folder = downloadName([group], "");
        for (const [i, d] of items.entries()) {
            if (bytes >= ZIP_LIMIT_BYTES) {
                missed.push(`${group} - ${d.label}: left out, the ZIP is full. Download it on its own.`);
                continue;
            }
            const f = await openPartnerDocument(user, d.source, d.id, ip);
            if (!f.ok) {
                missed.push(`${group} - ${d.label}: ${f.message}`);
                continue;
            }
            const ext = f.filename.includes(".") ? f.filename.split(".").pop()! : "";
            zip.file(`${folder}/${String(i + 1).padStart(2, "0")}-${downloadName([d.label], ext)}`, f.buffer);
            bytes += f.buffer.byteLength;
            included++;
        }
    }
    if (missed.length) zip.file("NOT_INCLUDED.txt", missed.join("\r\n"));
    // Photos and PDFs are already compressed.
    return { buffer: await zip.generateAsync({ type: "nodebuffer", compression: "STORE" }), included };
}

export function attachment(buffer: Buffer, contentType: string, filename: string): Response {
    return new Response(new Uint8Array(buffer), {
        headers: {
            "Content-Type": contentType,
            "Content-Disposition": `attachment; filename="${filename}"`,
            "Content-Length": String(buffer.byteLength),
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    });
}
