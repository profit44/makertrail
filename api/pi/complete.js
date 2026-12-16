// U2A step 2: server completion once the blockchain txid exists.
const { json, body, configured, piServer, notConfigured } = require("../_pi");
module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "POST only" });
  if (!configured()) return notConfigured(res);
  const { paymentId, txid } = await body(req);
  if (!paymentId || !txid) return json(res, 400, { error: "paymentId and txid required" });
  try { await piServer("/payments/" + encodeURIComponent(paymentId) + "/complete", "POST", { txid }); json(res, 200, { completed: true }); }
  catch (e) { json(res, e.status || 500, { error: e.message }); }
};
