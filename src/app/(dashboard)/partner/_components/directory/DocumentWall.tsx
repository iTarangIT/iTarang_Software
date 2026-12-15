"use client";

// The documents of one dealer or customer as paper sheets: open one to read it
// in the page, step through the rest with the arrow keys, or download it.
//
// The sheets show no thumbnail on purpose: every file read is written to the
// access log, and a wall of thumbnails would log opens nobody made.

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Eye, FileText, ImageIcon, Loader2, Paperclip, X } from "lucide-react";

import type { PartnerDocument } from "@/lib/partner/directoryRules";
import { Empty, fmtDate, Pill, useDownload } from "./ui";

const fileHref = (d: PartnerDocument) => `/api/partner/documents/${d.source}/${encodeURIComponent(d.id)}`;
const KIND = {
    image: { icon: ImageIcon, label: "Photo", tint: "bg-brand-50 text-brand-700" },
    pdf: { icon: FileText, label: "PDF", tint: "bg-danger-bg text-danger" },
    file: { icon: Paperclip, label: "File", tint: "bg-slate-100 text-slate-600" },
} as const;
const canPreview = (d: PartnerDocument) => d.available && d.kind !== "file";

export function DocumentWall({ groups }: { groups: { group: string; items: PartnerDocument[] }[] }) {
    const viewable = groups.flatMap((g) => g.items).filter(canPreview);
    const [open, setOpen] = useState<number | null>(null);

    if (groups.every((g) => g.items.length === 0)) {
        return <Empty title="No documents uploaded yet">They will appear here as soon as they are uploaded.</Empty>;
    }
    return (
        <div className="space-y-8">
            {groups
                .filter((g) => g.items.length > 0)
                .map((g) => (
                    <section key={g.group}>
                        {groups.length > 1 && (
                            <h3 className="mb-3 text-sm font-semibold text-brand-navy">
                                {g.group} <span className="font-normal tabular-nums text-ink-muted">({g.items.length})</span>
                            </h3>
                        )}
                        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {g.items.map((d) => (
                                <Sheet
                                    key={`${d.source}-${d.id}`}
                                    doc={d}
                                    onView={canPreview(d) ? () => setOpen(viewable.indexOf(d)) : undefined}
                                />
                            ))}
                        </ul>
                    </section>
                ))}
            {open !== null && viewable[open] && (
                <Preview docs={viewable} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
            )}
        </div>
    );
}

function Sheet({ doc, onView }: { doc: PartnerDocument; onView?: () => void }) {
    const { busy, error, run } = useDownload();
    const k = KIND[doc.kind];
    const Icon = k.icon;
    return (
        <li className="group relative flex flex-col rounded-2xl rounded-tr-none border border-border bg-white shadow-card transition-shadow hover:shadow-pop">
            {/* The folded corner. */}
            <span
                aria-hidden
                className="absolute -right-px -top-px h-7 w-7 rounded-bl-lg border-b border-l border-border bg-slate-100 [background-image:linear-gradient(to_bottom_left,var(--color-bg)_50%,transparent_50%)]"
            />
            <div className="flex flex-1 flex-col p-4 pr-9">
                <span className={`mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl ${k.tint}`}>
                    <Icon className="h-5 w-5" aria-hidden />
                </span>
                <p className="break-words text-sm font-semibold text-ink">{doc.label}</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                    {k.label} · {fmtDate(doc.uploaded_at)}
                </p>
                <div className="mt-3">
                    {doc.available ? <Pill tone={doc.tone}>{doc.status}</Pill> : <Pill tone="bad">File not in storage</Pill>}
                </div>
                {error && (
                    <p role="alert" className="mt-2 text-xs text-danger">
                        {error}
                    </p>
                )}
            </div>
            <div className="flex divide-x divide-border border-t border-border text-sm font-medium">
                {onView && (
                    <button
                        type="button"
                        onClick={onView}
                        aria-label={`View ${doc.label}`}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-bl-2xl py-2.5 text-brand-700 hover:bg-brand-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-sky"
                    >
                        <Eye className="h-4 w-4" aria-hidden /> View
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => run(fileHref(doc))}
                    disabled={busy || !doc.available}
                    aria-label={`Download ${doc.label}`}
                    className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-br-2xl py-2.5 text-ink hover:bg-brand-50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-sky disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent ${
                        onView ? "" : "rounded-bl-2xl"
                    }`}
                >
                    {busy ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                        <Download className="h-4 w-4" aria-hidden />
                    )}
                    Download
                </button>
            </div>
        </li>
    );
}

function Preview({
    docs,
    index,
    onIndex,
    onClose,
}: {
    docs: PartnerDocument[];
    index: number;
    onIndex: (i: number) => void;
    onClose: () => void;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const { busy, error, run } = useDownload();
    const doc = docs[index];
    const step = (by: number) => onIndex((index + by + docs.length) % docs.length);

    // showModal traps focus, closes on Esc and hides the page behind it.
    useEffect(() => {
        const el = ref.current;
        if (el && !el.open) el.showModal();
        return () => el?.close();
    }, []);

    const arrow =
        "rounded-full border border-border bg-white p-2 text-ink shadow-card hover:bg-brand-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-sky";
    return (
        <dialog
            ref={ref}
            aria-label={doc.label}
            onCancel={(e) => {
                e.preventDefault();
                onClose();
            }}
            onClick={(e) => e.target === ref.current && onClose()}
            onKeyDown={(e) => {
                if (e.key === "ArrowRight") step(1);
                if (e.key === "ArrowLeft") step(-1);
            }}
            className="m-auto h-[92dvh] w-[min(1100px,94vw)] max-w-none overflow-hidden rounded-2xl bg-white p-0 shadow-pop backdrop:bg-brand-navy/70"
        >
            <div className="flex h-full flex-col">
                <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                    <div className="min-w-0">
                        <p className="truncate font-semibold text-brand-navy">{doc.label}</p>
                        <p className="text-xs tabular-nums text-ink-muted">
                            {index + 1} of {docs.length} · {fmtDate(doc.uploaded_at)}
                        </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                        {docs.length > 1 && (
                            <>
                                <button type="button" className={arrow} onClick={() => step(-1)} aria-label="Previous document">
                                    <ChevronLeft className="h-4 w-4" aria-hidden />
                                </button>
                                <button type="button" className={arrow} onClick={() => step(1)} aria-label="Next document">
                                    <ChevronRight className="h-4 w-4" aria-hidden />
                                </button>
                            </>
                        )}
                        <button
                            type="button"
                            onClick={() => run(fileHref(doc))}
                            disabled={busy}
                            aria-label={`Download ${doc.label}`}
                            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-navy px-3 text-sm font-medium text-white hover:bg-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-sky disabled:opacity-60"
                        >
                            {busy ? (
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                            ) : (
                                <Download className="h-4 w-4" aria-hidden />
                            )}
                            <span className="hidden sm:inline">Download</span>
                        </button>
                        <button type="button" className={arrow} onClick={onClose} aria-label="Close preview">
                            <X className="h-4 w-4" aria-hidden />
                        </button>
                    </div>
                </div>
                {error && (
                    <p role="alert" className="bg-danger-bg px-4 py-2 text-sm text-danger">
                        {error}
                    </p>
                )}
                <PreviewBody key={`${doc.source}-${doc.id}`} doc={doc} />
            </div>
        </dialog>
    );
}

function PreviewBody({ doc }: { doc: PartnerDocument }) {
    const [failed, setFailed] = useState(false);
    const src = `${fileHref(doc)}?view=1`;
    return (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-slate-100">
            {failed ? (
                <p className="px-6 text-center text-sm text-ink-muted">This file could not be opened. It may no longer be in storage.</p>
            ) : doc.kind === "image" ? (
                // The bytes come from our own checked API; next/image cannot carry the login.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} alt={doc.label} onError={() => setFailed(true)} className="max-h-full max-w-full object-contain p-4" />
            ) : (
                <iframe src={src} title={doc.label} className="h-full w-full border-0" />
            )}
        </div>
    );
}
