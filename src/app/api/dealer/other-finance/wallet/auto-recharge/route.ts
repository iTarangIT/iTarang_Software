/**
 * GET    /api/dealer/other-finance/wallet/auto-recharge — threshold, amount, mandate status.
 * DELETE                                                  — remove the mandate and switch off.
 *
 * The rule itself (on/off, threshold, amount) is the Sales Head's, on the dealer
 * configuration page (E-409). The bank mandate stays the dealer's own to give
 * (register/confirm) and to withdraw (DELETE).
 */
import { dealerCaller, ofRoute, ok } from "@/lib/other-finance/api";
import { getAutoRecharge, removeMandate } from "@/lib/other-finance/auto-recharge";

export const dynamic = "force-dynamic";

export const GET = ofRoute(async () => {
  const { dealerCode } = await dealerCaller();
  return ok(await getAutoRecharge(dealerCode));
});

export const DELETE = ofRoute(async () => {
  const { dealerCode } = await dealerCaller();
  return ok(await removeMandate(dealerCode));
});
