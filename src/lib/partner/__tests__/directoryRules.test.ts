import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
    checkOutcome,
    checkScore,
    csvSafe,
    dealerStatus,
    documentLabel,
    downloadName,
    fileKind,
    filterCustomers,
    filterDealers,
    kycStage,
    type PartnerCustomerRow,
    type PartnerDealerRow,
} from "@/lib/partner/directoryRules";
import { classifyFile, mayOpenFile, type FileViewer } from "@/lib/storage/fileRules";

const dealer = (o: Partial<PartnerDealerRow>) =>
    ({ id: "D1", name: "Shree Motors", status: "active", state: "West Bengal", ...o }) as PartnerDealerRow;
const customer = (o: Partial<PartnerCustomerRow>) =>
    ({ lead_id: "L1", name: "Ramesh", stage: "approved", documents: 2, dealer_id: "D1", ...o }) as PartnerCustomerRow;

describe("partner directory rules", () => {
    it("dealer status: an open account wins, then the application", () => {
        expect(dealerStatus({ accountStatus: "active", onboardingStatus: "correction_requested" })).toBe("active");
        expect(dealerStatus({ accountStatus: "inactive", onboardingStatus: "correction_requested" })).toBe("correction");
        expect(dealerStatus({ accountStatus: "inactive", onboardingStatus: "approved" })).toBe("inactive");
        expect(dealerStatus({ onboardingStatus: "submitted" })).toBe("pending_review");
        expect(dealerStatus({ onboardingStatus: "submitted", reviewStatus: "agreement_in_progress" })).toBe("pending_review");
        expect(dealerStatus({ onboardingStatus: "submitted", reviewStatus: "agreement_completed" })).toBe("agreement_completed");
        expect(dealerStatus({ onboardingStatus: "correction_requested", reviewStatus: "agreement_completed" })).toBe("correction");
        expect(dealerStatus({ accountStatus: "active", onboardingStatus: "approved", reviewStatus: "agreement_completed" })).toBe("active");
        expect(dealerStatus({ onboardingStatus: "rejected" })).toBe("rejected");
    });

    it("KYC stage: an unknown status is never shown as approved", () => {
        expect(kycStage(null)).toBe("not_submitted");
        expect(kycStage("awaiting_enach")).toBe("approved");
        expect(kycStage("kyc_rejected")).toBe("rejected");
        expect(kycStage("loan_rejected")).toBe("rejected");
        expect(kycStage("pending_final_approval")).toBe("in_review");
        expect(kycStage("something_new")).toBe("in_review");
    });

    it("filters combine", () => {
        const rows = [dealer({}), dealer({ id: "D2", name: "Anand EV", state: "BIHAR", status: "pending_review" })];
        expect(filterDealers(rows, { q: "shree" }).map((r) => r.id)).toEqual(["D1"]);
        expect(filterDealers(rows, { state: "bihar" }).map((r) => r.id)).toEqual(["D2"]);
        expect(filterDealers(rows, { state: "bihar", status: "active" })).toEqual([]);
        const cs = [customer({}), customer({ lead_id: "L2", documents: 0, dealer_id: "D2" })];
        expect(filterCustomers(cs, { docs: "1" }).map((r) => r.lead_id)).toEqual(["L1"]);
        expect(filterCustomers(cs, { dealer: "D2" }).map((r) => r.lead_id)).toEqual(["L2"]);
    });

    it("labels, outcomes and file kinds", () => {
        expect(documentLabel("director_photo_1")).toBe("Director photo 1");
        expect(documentLabel("company_pan")).toBe("Company PAN");
        expect(checkScore("cibil", "732.00")).toBe("Score 732");
        expect(checkScore("pan", "100.00")).toBe("100% match");
        expect(checkScore("rc", null)).toBeNull();
        expect(checkOutcome("success").tone).toBe("good");
        expect(checkOutcome("not_verified").tone).toBe("wait");
        expect(checkOutcome("failed").tone).toBe("bad");
        expect(fileKind("/api/files/documents/kyc/L/a.JPG?exp=1")).toBe("image");
        expect(fileKind("/x/a.pdf")).toBe("pdf");
    });

    it("download names and CSV cells are safe", () => {
        expect(downloadName(['Ram "x"\r\n & Sons', "PAN card"], "PDF")).toBe("Ram_x_Sons-PAN_card.pdf");
        expect(downloadName(["राम"], "jpg")).toBe("document.jpg");
        expect(csvSafe("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
        expect(csvSafe("+919876543210")).toBe("+919876543210");
        expect(csvSafe("-cmd")).toBe("'-cmd");
    });
});

describe("partner file access (15 Dec)", () => {
    const partner: FileViewer = { id: "p", role: "partner", dealerCode: null, nbfcTenantIds: [] };
    const may = (bucket: string, key: string) => mayOpenFile(partner, classifyFile(bucket, key));

    it("opens dealer papers, agreements and customer KYC", () => {
        expect(may("documents", "kyc/LEAD-1/aadhaar_front.jpg")).toBe(true);
        expect(may("dealer-documents", "gst-certificate/1.pdf")).toBe(true);
        expect(may("dealer-documents", "agreements/x/signed-agreement.pdf")).toBe(true);
    });

    it("stays out of everything else", () => {
        expect(may("documents", "expenses/u-9/1.jpg")).toBe(false);
        expect(may("documents", "sales/drive/1/a.pdf")).toBe(false);
        expect(may("call-recordings", "attached/DL-7/r.mp3")).toBe(false);
        expect(may("nbfc-documents", "agreements/LEAD-1/signed.pdf")).toBe(false);
        expect(may("private-documents", "dealer_D1/LEAD-1/1-a.jpg")).toBe(false);
        expect(may("documents", "new-folder/a.pdf")).toBe(false);
    });

    it("does not widen any other role", () => {
        for (const role of ["nbfc_partner", "business_head", "asm", "inside_sales_rep", "dealer"]) {
            expect(mayOpenFile({ ...partner, role }, classifyFile("documents", "kyc/LEAD-1/a.jpg")), role).toBe(false);
        }
    });
});

describe("the directory is read-only", () => {
    const API = join(process.cwd(), "src", "app", "api", "partner");
    const walk = (d: string): string[] =>
        readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
    const routes = ["dealers", "customer-kyc", "documents"].flatMap((d) => walk(join(API, d)));

    it("every route is GET only and role-gated", () => {
        expect(routes.length).toBe(7);
        for (const r of routes) {
            const code = readFileSync(r, "utf8");
            expect(code, r).not.toMatch(/export const (POST|PUT|PATCH|DELETE)\b/);
            expect(code, r).toMatch(/guardApi\(PARTNER_DIRECTORY_ROLES\)/);
            expect(code, r).toMatch(/if \(!gate\.ok\) return gate\.response/);
        }
    });

    it("the queries never write", () => {
        const code = readFileSync(join(process.cwd(), "src", "lib", "partner", "directory.ts"), "utf8");
        expect(code).not.toMatch(/\b(INSERT INTO|UPDATE \w+ SET|DELETE FROM)\b|db\.(insert|update|delete)\(/);
    });
});
