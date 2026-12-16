/**
 * POST /api/dealer/other-finance/wallet/recharge → a Razorpay Checkout order for the
 * recharge amount the Sales Head set for this dealer (E-409). The dealer cannot
 * choose: an amount in the body is ignored.
 * The money lands via /wallet/recharge/confirm (signature) or the Razorpay webhook —
 * whichever arrives first; the second is an idempotent no-op (payment id).
 */
import { dealerCaller, fail, ofRoute, ok } from "@/lib/other-finance/api";
import { checkoutConfigured, createPlainOrder } from "@/lib/razorpay";
import { effectivePrices } from "@/lib/other-finance/settings";

export const dynamic = "force-dynamic";

export const POST = ofRoute(async () => {
  const { dealerCode, user } = await dealerCaller();
  const amount = (await effectivePrices(dealerCode)).recharge_amount;
  if (!checkoutConfigured()) return fail("Online recharge is not configured on this server. Ask iTarang to add the amount by hand.", 503, "checkout_unavailable");
  const order = await createPlainOrder({
    amountRupees: amount,
    receipt: `ofw-${dealerCode}-${Date.now()}`.slice(0, 40),
    notes: { itarang_purpose: "dealer_wallet", itarang_dealer_code: dealerCode, itarang_user_id: user.id },
  });
  return ok({ ...order, amount_rupees: amount, dealer_code: dealerCode, name: "iTarang — Other/Self Finance wallet", description: `Wallet recharge ₹${amount.toLocaleString("en-IN")}` });
});
