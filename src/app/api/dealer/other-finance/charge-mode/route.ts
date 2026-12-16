/**
 * GET /api/dealer/other-finance/charge-mode — the payment plan iTarang set for
 * this dealer and what one file costs. Read only: the plan, the amounts and the
 * checks are set by the Sales Head / Admin per dealer (E-409), so there is no
 * PUT any more.
 */
import { dealerCaller, ofRoute, ok } from "@/lib/other-finance/api";
import { effectivePrices, priceLines } from "@/lib/other-finance/settings";
import { paymentPlanSentence } from "@/lib/other-finance/payment-structure";

export const dynamic = "force-dynamic";

export const GET = ofRoute(async () => {
  const { dealerCode } = await dealerCaller();
  const p = await effectivePrices(dealerCode);
  return ok({
    mode: p.charge_mode,
    per_file: p.per_file,
    sentence: paymentPlanSentence(p),
    lines: p.charge_mode === "full_file" ? [{ key: "full_file", label: "Full payment for the whole file", amount: p.full_file_charge, when: "when you submit the KYC" }] : priceLines(p),
  });
});
