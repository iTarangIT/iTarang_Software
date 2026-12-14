/**
 * Other/Self Finance — dealer file list filters (search, status tab, EMI state,
 * city, date range). PURE — shared by the dealer home page and the CSV export
 * so the download is exactly the list on screen.
 */

export const FILE_TABS = [
  { id: "all", label: "All" },
  { id: "action", label: "Needs my action", statuses: ["approved", "waiting_wallet", "document_requested"] },
  { id: "itarang", label: "With iTarang", statuses: ["checks_pending", "report_pending", "needs_decision"] },
  { id: "active", label: "Active", statuses: ["active"] },
  { id: "closed", label: "Closed", statuses: ["closed", "rejected", "cancelled"] },
] as const;
export type FileTab = (typeof FILE_TABS)[number]["id"];

export const EMI_STATES = [
  { id: "", label: "Any EMI state" },
  { id: "overdue", label: "Overdue" },
  { id: "due_week", label: "Due in next 7 days" },
  { id: "on_track", label: "On track" },
  { id: "paid", label: "Fully paid" },
  { id: "no_plan", label: "No EMIs yet" },
] as const;
export type EmiState = (typeof EMI_STATES)[number]["id"];

export interface FileFilters {
  tab: FileTab;
  q: string;
  emi: EmiState;
  city: string;
  /** YYYY-MM-DD, inclusive, on the file date (dispatch date, else opened date). */
  from: string;
  to: string;
}

export const EMPTY_FILTERS: FileFilters = { tab: "all", q: "", emi: "", city: "", from: "", to: "" };

/** The fields the filters read — FileRowView from the API (dates as Date or ISO string). */
export interface FilterableFile {
  status: string;
  file_no: string;
  lead_id: string;
  customer: string;
  phone: string | null;
  city: string | null;
  battery: string | null;
  battery_serial: string | null;
  created_at: Date | string;
  disbursed_at: Date | string | null;
  progress: {
    outstanding: number;
    overdue_count: number;
    next_due: { due_date: string } | null;
  } | null;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const istIso = (d: Date | string) => new Date(new Date(d).getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const digits = (s: string) => s.replace(/\D/g, "");

/** File date used by the date range: the dispatch date, else the day the file was opened (IST). */
export function fileDate(f: Pick<FilterableFile, "created_at" | "disbursed_at">): string {
  return istIso(f.disbursed_at ?? f.created_at);
}

export function emiStateOf(f: FilterableFile, today: string): Exclude<EmiState, ""> {
  const p = f.progress;
  if (!p) return "no_plan";
  if (p.overdue_count > 0) return "overdue";
  if (p.outstanding <= 0 || f.status === "closed") return "paid";
  const weekEnd = new Date(today + "T00:00:00Z");
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  if (p.next_due && p.next_due.due_date <= weekEnd.toISOString().slice(0, 10)) return "due_week";
  return "on_track";
}

export function inTab(f: Pick<FilterableFile, "status">, tab: FileTab): boolean {
  const t = FILE_TABS.find((x) => x.id === tab);
  return !t || !("statuses" in t) || (t.statuses as readonly string[]).includes(f.status);
}

export function matchesSearch(f: FilterableFile, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const hay = [f.customer, f.file_no, f.lead_id, f.battery, f.battery_serial, f.city].filter(Boolean).join(" ").toLowerCase();
  if (hay.includes(needle)) return true;
  const d = digits(needle);
  return d.length >= 3 && !!f.phone && digits(f.phone).includes(d);
}

/** Everything except the tab — the tab counts are taken over this set. */
export function filterFilesExceptTab<T extends FilterableFile>(rows: T[], f: FileFilters, today: string): T[] {
  const city = f.city.trim().toLowerCase();
  const from = ISO.test(f.from) ? f.from : "";
  const to = ISO.test(f.to) ? f.to : "";
  return rows.filter((r) => {
    if (!matchesSearch(r, f.q)) return false;
    if (city && (r.city ?? "").trim().toLowerCase() !== city) return false;
    if (f.emi && emiStateOf(r, today) !== f.emi) return false;
    if (from || to) {
      const d = fileDate(r);
      if (from && d < from) return false;
      if (to && d > to) return false;
    }
    return true;
  });
}

export function filterFiles<T extends FilterableFile>(rows: T[], f: FileFilters, today: string): T[] {
  return filterFilesExceptTab(rows, f, today).filter((r) => inTab(r, f.tab));
}

export function cityOptions(rows: Array<Pick<FilterableFile, "city">>): string[] {
  const seen = new Map<string, string>();
  for (const r of rows) {
    const c = (r.city ?? "").trim();
    if (c && !seen.has(c.toLowerCase())) seen.set(c.toLowerCase(), c);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

export function filtersToQuery(f: FileFilters): string {
  const p = new URLSearchParams();
  if (f.tab !== "all") p.set("tab", f.tab);
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.emi) p.set("emi", f.emi);
  if (f.city) p.set("city", f.city);
  if (ISO.test(f.from)) p.set("from", f.from);
  if (ISO.test(f.to)) p.set("to", f.to);
  return p.toString();
}

export function filtersFromQuery(sp: URLSearchParams): FileFilters {
  const tab = sp.get("tab") ?? "all";
  const emi = sp.get("emi") ?? "";
  return {
    tab: (FILE_TABS.some((t) => t.id === tab) ? tab : "all") as FileTab,
    q: sp.get("q") ?? "",
    emi: (EMI_STATES.some((e) => e.id === emi) ? emi : "") as EmiState,
    city: sp.get("city") ?? "",
    from: ISO.test(sp.get("from") ?? "") ? sp.get("from")! : "",
    to: ISO.test(sp.get("to") ?? "") ? sp.get("to")! : "",
  };
}
