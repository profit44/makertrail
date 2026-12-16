// U2A step 1: server approval of a buyer's stage payment.
const { json, body, configured, piServer, notConfigured } = require("../_pi");
module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "POST only" });
  if (!configured()) return notConfigured(res);
  const { paymentId } = await body(req);
  if (!paymentId) return json(res, 400, { error: "paymentId required" });
  try {
    const p = await piServer("/payments/" + encodeURIComponent(paymentId));
    if (!p.metadata || !p.metadata.orderId) return json(res, 400, { error: "Not a MakerTrail payment" });
    // TODO(production DB): check amount === order.stages[metadata.stage].amount and payer === order.buyer
    await piServer("/payments/" + encodeURIComponent(paymentId) + "/approve", "POST");
    json(res, 200, { approved: true });
  } catch (e) { json(res, e.status || 500, { error: e.message }); }
};
