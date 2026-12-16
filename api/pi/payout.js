// A2U: release an approved stage to the maker from the app wallet.
// Requires PI_API_KEY + PI_WALLET_PRIVATE_SEED (app wallet) from the Developer Console. Until then: 501.
const { json, body, notConfigured } = require("../_pi");
module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "POST only" });
  if (!process.env.PI_API_KEY || !process.env.PI_WALLET_PRIVATE_SEED) return notConfigured(res);
  const { orderId, stage, toUid, amount, proofHash } = await body(req);
  if (!orderId || stage == null || !toUid || !(amount > 0)) return json(res, 400, { error: "orderId, stage, toUid, amount required" });
  // TODO(production DB): load order, confirm caller is the buyer (verified token) and stage is in "proof" state; use stored amount, not client amount.
  try {
    const PiNetwork = require("pi-backend").default;
    const pi = new PiNetwork(process.env.PI_API_KEY, process.env.PI_WALLET_PRIVATE_SEED);
    const paymentId = await pi.createPayment({ amount, memo: "MakerTrail stage payout", metadata: { orderId, stage, proofHash: proofHash || null }, uid: toUid });
    const txid = await pi.submitPayment(paymentId);
    await pi.completePayment(paymentId, txid);
    json(res, 200, { payoutId: paymentId, txid });
  } catch (e) { json(res, 500, { error: e.message }); }
};
