import { describe, expect, it } from "vitest";
import { EMPTY_FILTERS, cityOptions, emiStateOf, filterFiles, filterFilesExceptTab, filtersFromQuery, filtersToQuery, type FilterableFile } from "../file-filters";

const TODAY = "2026-12-14";
const base: FilterableFile = {
  status: "active", file_no: "OF-2026-00009", lead_id: "LEAD-AE-APR26-003", customer: "RAMA DEVI", phone: "7080562274", city: "Prayagraj",
  battery: "51.2V-105AH", battery_serial: "TK-51105-02AZ-179523", created_at: "2026-12-14T06:00:00Z", disbursed_at: "2026-04-01T18:30:00Z",
  progress: { outstanding: 40500, overdue_count: 2, next_due: { due_date: "2026-11-01" } },
};
const rows: FilterableFile[] = [
  base,
  { ...base, file_no: "OF-2026-00010", customer: "RAJKARAN", phone: "+91 80903 20045", city: "Muzaffarnagar", disbursed_at: "2026-05-10T00:00:00Z", progress: { outstanding: 5500, overdue_count: 0, next_due: { due_date: "2026-12-19" } } },
  { ...base, file_no: "OF-2026-00011", customer: "SONU", status: "closed", progress: { outstanding: 0, overdue_count: 0, next_due: null } },
  { ...base, file_no: "OF-2026-00045", customer: "Krishn Kumar Singh", status: "approved", disbursed_at: null, created_at: "2026-12-14T06:00:00Z", progress: null },
  { ...base, file_no: "OF-2026-00012", customer: "ASLAM", progress: { outstanding: 11000, overdue_count: 0, next_due: { due_date: "2027-01-05" } } },
];

describe("other-finance file filters", () => {
  it("classifies EMI state", () => {
    expect(rows.map((r) => emiStateOf(r, TODAY))).toEqual(["overdue", "due_week", "paid", "no_plan", "on_track"]);
  });

  it("searches name, file no, serial and phone digits", () => {
    expect(filterFiles(rows, { ...EMPTY_FILTERS, q: "rajk" }, TODAY).map((r) => r.file_no)).toEqual(["OF-2026-00010"]);
    expect(filterFiles(rows, { ...EMPTY_FILTERS, q: "00045" }, TODAY)).toHaveLength(1);
    expect(filterFiles(rows, { ...EMPTY_FILTERS, q: "8090320045" }, TODAY).map((r) => r.file_no)).toEqual(["OF-2026-00010"]);
    expect(filterFiles(rows, { ...EMPTY_FILTERS, q: "179523" }, TODAY)).toHaveLength(5);
  });

  it("combines tab, EMI state, city and the file-date range", () => {
    expect(filterFiles(rows, { ...EMPTY_FILTERS, tab: "active", emi: "overdue" }, TODAY).map((r) => r.file_no)).toEqual(["OF-2026-00009"]);
    expect(filterFiles(rows, { ...EMPTY_FILTERS, city: "muzaffarnagar" }, TODAY)).toHaveLength(1);
    // dispatch date wins; approved file falls back to the opened date (14 Dec)
    expect(filterFiles(rows, { ...EMPTY_FILTERS, from: "2026-05-01", to: "2026-05-31" }, TODAY).map((r) => r.file_no)).toEqual(["OF-2026-00010"]);
    expect(filterFiles(rows, { ...EMPTY_FILTERS, from: "2026-12-01" }, TODAY).map((r) => r.file_no)).toEqual(["OF-2026-00045"]);
    expect(filterFilesExceptTab(rows, { ...EMPTY_FILTERS, tab: "closed" }, TODAY)).toHaveLength(5);
  });

  it("round-trips through the query string and ignores junk", () => {
    const f = { tab: "active", q: "rama", emi: "overdue", city: "Prayagraj", from: "2026-04-01", to: "bad" } as const;
    const back = filtersFromQuery(new URLSearchParams(filtersToQuery({ ...f })));
    expect(back).toEqual({ ...f, to: "" });
    expect(filtersFromQuery(new URLSearchParams("tab=nope&emi=x"))).toEqual(EMPTY_FILTERS);
  });

  it("lists distinct cities", () => {
    expect(cityOptions([{ city: "Prayagraj" }, { city: "prayagraj " }, { city: null }, { city: "Agra" }])).toEqual(["Agra", "Prayagraj"]);
  });
});
