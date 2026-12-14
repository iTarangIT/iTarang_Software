/**
 * 15-minute battery rule for the NBFC immobilisation paths (single + bulk).
 * The vehicle comes from the live loan row; the IMEI captured with the request
 * is only the fallback name.
 */
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { nbfcLoans } from "@/lib/db/schema";
import { readMotion } from "@/lib/iot/motion";
import { motionGate, type MotionVerdict } from "@/lib/iot/motion-rules";

export interface LoanMotion {
  loan_application_id: string;
  allowed: boolean;
  message: string;
  motion: MotionVerdict;
}

export async function immobilisationMotion(
  tenant_id: string,
  loans: Array<{ loan_application_id: string; imei?: string | null }>,
): Promise<LoanMotion[]> {
  if (!loans.length) return [];
  const rows = await db
    .select({ id: nbfcLoans.loan_application_id, vehicleno: nbfcLoans.vehicleno })
    .from(nbfcLoans)
    .where(and(eq(nbfcLoans.tenant_id, tenant_id), inArray(nbfcLoans.loan_application_id, loans.map((l) => l.loan_application_id))));
  const vehicles = new Map(rows.map((r) => [r.id, r.vehicleno]));
  const verdicts = await readMotion(loans.map((l) => [vehicles.get(l.loan_application_id), l.imei]));
  return loans.map((l, i) => ({ loan_application_id: l.loan_application_id, ...motionGate("off", verdicts[i]), motion: verdicts[i] }));
}

const imeiOf = (evidence: unknown): string | null => {
  const imei = (evidence as { imei?: unknown } | null)?.imei;
  return typeof imei === "string" ? imei : null;
};

/**
 * Throws CONFLICT when an approval would switch off a battery the rule protects.
 * Runs BEFORE the request is marked approved, so it stays pending and can be
 * approved once the vehicle has stopped. A bulk request is refused only when no
 * battery in it may be switched off; the rest are skipped one by one on execute.
 */
export async function assertImmobilisationAllowed(request: {
  tenant_id: string;
  action_type: string;
  entity_id: string;
  evidence_snapshot: unknown;
}): Promise<void> {
  if (request.action_type === "battery_immobilisation") {
    const [m] = await immobilisationMotion(request.tenant_id, [{ loan_application_id: request.entity_id, imei: imeiOf(request.evidence_snapshot) }]);
    if (!m.allowed) throw new Error(`CONFLICT: ${m.message}`);
  } else if (request.action_type === "bulk_immobilisation") {
    const ids = (request.evidence_snapshot as { loan_application_ids?: unknown } | null)?.loan_application_ids;
    const loans = Array.isArray(ids) ? ids.map((id) => ({ loan_application_id: String(id) })) : [];
    const all = await immobilisationMotion(request.tenant_id, loans);
    if (!all.some((m) => m.allowed)) {
      throw new Error("CONFLICT: None of the batteries in this batch can be switched off now — each must have reported in the last 15 min and be stopped for 15 min or more.");
    }
  }
}
