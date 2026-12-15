"use client";

// Shared pieces of the partner directory (dealers + customer KYC). Everything
// here shows or downloads; there is no input that changes a record.

import { useCallback, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ArrowLeft, Download, Eye, Loader2, Search, X } from "lucide-react";

import type { Tone } from "@/lib/partner/directoryRules";

const DATE = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
});
export function fmtDate(v: string | null | undefined): string {
    if (!v) return "—";
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? "—" : DATE.format(d);
}

export async function getJson<T>(url: string): Promise<T> {
    const res = await fetch(url, { cache: "no-store" });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.success) throw new Error(json?.error?.message ?? "Could not load this page. Try again.");
    return json.data as T;
}

// ── tone ────────────────────────────────────────────────────────────────────

const PILL: Record<Tone, string> = {
    good: "bg-success-bg text-success",
    wait: "bg-warning-bg text-warning",
    bad: "bg-danger-bg text-danger",
    idle: "bg-slate-100 text-slate-600",
};
export const DOT: Record<Tone, string> = {
    good: "bg-success",
    wait: "bg-amber-500",
    bad: "bg-danger",
    idle: "bg-slate-400",
};

export function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
    return (
        <span
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${PILL[tone]}`}
        >
            <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${DOT[tone]}`} />
            {children}
        </span>
    );
}

// ── identity ────────────────────────────────────────────────────────────────

const MONO_BG = ["bg-brand-royal", "bg-brand-teal", "bg-brand-600", "bg-brand-800", "bg-slate-600"];

/** Two initials on a colour that stays the same for the same name. */
export function Monogram({ name, size = "md" }: { name: string; size?: "md" | "lg" }) {
    const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
    const initials = ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
    let h = 0;
    for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return (
        <span
            aria-hidden
            className={`inline-flex shrink-0 items-center justify-center font-semibold text-white ${MONO_BG[h % MONO_BG.length]} ${
                size === "lg" ? "h-16 w-16 rounded-2xl text-xl ring-4 ring-white/15" : "h-11 w-11 rounded-xl text-sm"
            }`}
        >
            {initials}
        </span>
    );
}

// ── page header ─────────────────────────────────────────────────────────────

export function Hero({
    title,
    sub,
    lead,
    back,
    actions,
    stats,
}: {
    title: string;
    sub?: ReactNode;
    lead?: ReactNode;
    back?: { href: string; label: string };
    actions?: ReactNode;
    stats?: { label: string; value: ReactNode }[];
}) {
    return (
        <header className="relative overflow-hidden rounded-2xl bg-[image:var(--gradient-dark)] text-white shadow-soft">
            {/* A battery-cell grid, fading out towards the text. */}
            <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 right-0 w-2/3 opacity-20 [background-image:linear-gradient(90deg,rgba(255,255,255,.35)_1px,transparent_1px),linear-gradient(rgba(255,255,255,.35)_1px,transparent_1px)] [background-size:28px_44px] [mask-image:linear-gradient(90deg,transparent,black)]"
            />
            <div className="relative p-5 sm:p-7">
                {back && (
                    <Link
                        href={back.href}
                        className="mb-4 inline-flex items-center gap-1.5 rounded-md text-sm text-brand-200 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                        <ArrowLeft className="h-4 w-4" aria-hidden /> {back.label}
                    </Link>
                )}
                <div className="flex flex-wrap items-start justify-between gap-5">
                    <div className="flex min-w-0 items-center gap-4">
                        {lead}
                        <div className="min-w-0">
                            <h1 className="text-balance break-words text-2xl font-semibold tracking-tight text-white sm:text-[1.7rem]">
                                {title}
                            </h1>
                            {sub && <div className="mt-1.5 text-sm text-brand-100">{sub}</div>}
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 px-3 py-1 text-xs font-medium text-brand-100">
                            <Eye className="h-3.5 w-3.5" aria-hidden /> View only
                        </span>
                        {actions}
                    </div>
                </div>
                {stats && (
                    <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-white/15 pt-5 sm:grid-cols-4">
                        {stats.map((s) => (
                            <div key={s.label}>
                                <dd className="text-2xl font-semibold tabular-nums text-white">{s.value}</dd>
                                <dt className="mt-0.5 text-xs text-brand-200">{s.label}</dt>
                            </div>
                        ))}
                    </dl>
                )}
            </div>
        </header>
    );
}

// ── download ────────────────────────────────────────────────────────────────

/**
 * Fetch, then save. A plain link would replace the page with an error when a
 * file is missing; here the page stays and says what went wrong.
 */
export function useDownload() {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const run = useCallback(async (href: string) => {
        setBusy(true);
        setError(null);
        try {
            const res = await fetch(href, { cache: "no-store" });
            if (!res.ok) {
                const json = await res.json().catch(() => null);
                throw new Error(json?.error?.message ?? "Could not download the file. Try again.");
            }
            const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "download";
            const url = URL.createObjectURL(await res.blob());
            const a = document.createElement("a");
            a.href = url;
            a.download = name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 10_000);
        } catch (e) {
            setError(e instanceof Error ? e.message : "Could not download the file. Try again.");
        } finally {
            setBusy(false);
        }
    }, []);
    return { busy, error, run };
}

export function DownloadButton({
    href,
    label,
    tone = "plain",
    disabled,
}: {
    href: string;
    label: string;
    tone?: "plain" | "onDark";
    disabled?: boolean;
}) {
    const { busy, error, run } = useDownload();
    return (
        <span className="relative inline-flex">
            <button
                type="button"
                onClick={() => run(href)}
                disabled={busy || disabled}
                className={`inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-lg px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                    tone === "onDark"
                        ? "bg-white text-brand-navy hover:bg-brand-50 focus-visible:outline-white"
                        : "border border-border bg-white text-ink hover:bg-brand-50 focus-visible:outline-brand-sky"
                }`}
            >
                {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                    <Download className="h-4 w-4" aria-hidden />
                )}
                {busy ? "Preparing…" : label}
            </button>
            {error && (
                <span
                    role="alert"
                    className="absolute right-0 top-full z-20 mt-1.5 w-64 rounded-lg border border-red-200 bg-danger-bg px-3 py-2 text-xs text-danger shadow-soft"
                >
                    {error}
                </span>
            )}
        </span>
    );
}

// ── filters ─────────────────────────────────────────────────────────────────

/** Filters live in the address, so Back from a profile returns to the same list. */
export function useUrlFilters<K extends string>(keys: readonly K[]) {
    const params = useSearchParams();
    const pathname = usePathname() ?? "";
    const [values, setValues] = useState<Record<K, string>>(
        () => Object.fromEntries(keys.map((k) => [k, params?.get(k) ?? ""])) as Record<K, string>,
    );
    const apply = (next: Record<K, string>) => {
        setValues(next);
        const q = toQuery(next);
        window.history.replaceState(null, "", q ? `${pathname}?${q}` : pathname);
    };
    return {
        values,
        set: (k: K, v: string) => apply({ ...values, [k]: v }),
        clear: () => apply(Object.fromEntries(keys.map((k) => [k, ""])) as Record<K, string>),
        active: keys.some((k) => values[k] !== ""),
    };
}

export function toQuery(values: Record<string, string>): string {
    return new URLSearchParams(Object.entries(values).filter(([, v]) => v !== "")).toString();
}

export function SearchBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
    return (
        <div className="relative min-w-0 flex-1 basis-64">
            <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input
                type="search"
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={label}
                aria-label={label}
                className="h-10 w-full rounded-lg border border-border bg-white pl-9 pr-9 text-sm text-ink placeholder:text-ink-muted focus:border-brand-sky focus:outline-none focus:ring-2 focus:ring-brand-sky/25 [&::-webkit-search-cancel-button]:hidden"
            />
            {value && (
                <button
                    type="button"
                    onClick={() => onChange("")}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-ink-muted hover:bg-slate-100 hover:text-ink"
                >
                    <X className="h-4 w-4" aria-hidden />
                </button>
            )}
        </div>
    );
}

export function Picker({
    value,
    onChange,
    label,
    all,
    options,
}: {
    value: string;
    onChange: (v: string) => void;
    label: string;
    all: string;
    options: { value: string; label: string }[];
}) {
    return (
        <select
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-label={label}
            className="h-10 max-w-56 rounded-lg border border-border bg-white px-3 text-sm text-ink focus:border-brand-sky focus:outline-none focus:ring-2 focus:ring-brand-sky/25"
        >
            <option value="">{all}</option>
            {options.map((o) => (
                <option key={o.value} value={o.value}>
                    {o.label}
                </option>
            ))}
        </select>
    );
}

export function StageChips<T extends string>({
    value,
    onChange,
    options,
    total,
    label,
}: {
    value: string;
    onChange: (v: string) => void;
    options: { value: T; label: string; count: number; tone: Tone }[];
    total: number;
    label: string;
}) {
    const chip = (v: string, text: string, n: number, tone?: Tone) => (
        <button
            key={v || "all"}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
            className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-sky ${
                value === v
                    ? "border-brand-navy bg-brand-navy text-white"
                    : "border-border bg-white text-ink hover:border-brand-300"
            }`}
        >
            {tone && <span aria-hidden className={`h-2 w-2 rounded-full ${DOT[tone]}`} />}
            {text}
            <span className={`tabular-nums ${value === v ? "text-brand-200" : "text-ink-muted"}`}>{n}</span>
        </button>
    );
    return (
        <div role="group" aria-label={label} className="flex flex-wrap gap-2">
            {chip("", "All", total)}
            {options.filter((o) => o.count > 0 || value === o.value).map((o) => chip(o.value, o.label, o.count, o.tone))}
        </div>
    );
}

// ── detail blocks ───────────────────────────────────────────────────────────

export function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
    return (
        <section className="rounded-2xl border border-border bg-white p-5 shadow-card sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-brand-navy">{title}</h2>
                {aside}
            </div>
            {children}
        </section>
    );
}

export type FieldItem = { label: string; value: ReactNode; mono?: boolean; wide?: boolean };

/** Label and value pairs; a missing value says so instead of disappearing. */
export function Fields({ items }: { items: FieldItem[] }) {
    return (
        <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
            {items.map((f) => (
                <div key={f.label} className={`min-w-0 ${f.wide ? "sm:col-span-2" : ""}`}>
                    <dt className="text-xs text-ink-muted">{f.label}</dt>
                    <dd
                        className={`mt-0.5 break-words text-sm ${
                            f.value ? "font-medium text-ink" : "text-slate-400"
                        } ${f.mono && f.value ? "font-mono" : ""}`}
                    >
                        {f.value || "Not recorded"}
                    </dd>
                </div>
            ))}
        </dl>
    );
}

export function Tabs<T extends string>({
    value,
    onChange,
    tabs,
}: {
    value: T;
    onChange: (v: T) => void;
    tabs: { id: T; label: string; count?: number }[];
}) {
    return (
        <div className="flex gap-1 overflow-x-auto border-b border-border" role="group" aria-label="Sections">
            {tabs.map((t) => (
                <button
                    key={t.id}
                    type="button"
                    aria-pressed={value === t.id}
                    onClick={() => onChange(t.id)}
                    className={`-mb-px inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-4 py-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-sky ${
                        value === t.id
                            ? "border-brand-sky text-brand-navy"
                            : "border-transparent text-ink-muted hover:text-ink"
                    }`}
                >
                    {t.label}
                    {t.count !== undefined && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs tabular-nums text-ink-muted">
                            {t.count}
                        </span>
                    )}
                </button>
            ))}
        </div>
    );
}

// ── states ──────────────────────────────────────────────────────────────────

export function Loading() {
    return (
        <div className="space-y-5" aria-busy="true" aria-label="Loading">
            <div className="h-44 animate-pulse rounded-2xl bg-slate-200 motion-reduce:animate-none" />
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="h-48 animate-pulse rounded-2xl bg-white motion-reduce:animate-none" />
                ))}
            </div>
        </div>
    );
}

export function Failed({ error, retry }: { error: unknown; retry: () => void }) {
    return (
        <div role="alert" className="rounded-2xl border border-red-200 bg-danger-bg p-6 text-sm text-danger">
            <p className="font-medium">{error instanceof Error ? error.message : "Could not load this page."}</p>
            <button
                type="button"
                onClick={retry}
                className="mt-3 rounded-lg border border-red-300 bg-white px-3 py-1.5 font-medium hover:bg-red-50"
            >
                Try again
            </button>
        </div>
    );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
    return (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
            <p className="font-medium text-ink">{title}</p>
            {children && <div className="mt-1 text-sm text-ink-muted">{children}</div>}
        </div>
    );
}
