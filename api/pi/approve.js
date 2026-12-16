// U2A step 1: server approval of a buyer's stage payment, checked against the stored order.
const { json, body, configured, piServer, notConfigured } = require("../_pi");
const S = require("../_store");
module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "POST only" });
  if (!configured()) return notConfigured(res);
  const { paymentId } = await body(req);
  if (!paymentId) return json(res, 400, { error: "paymentId required" });
  try {
    const p = await piServer("/payments/" + encodeURIComponent(paymentId));
    const meta = p.metadata || {};
    if (!meta.orderId || meta.stage == null || !S.available()) return json(res, 400, { error: "Not a MakerTrail payment" });
    const cur = await S.getOrder(String(meta.orderId));
    if (!cur) return json(res, 404, { error: "Order not found" });
    const o = cur.value, i = Number(meta.stage), st = o.stages[i];
    let current = -1; for (let k = 0; k < o.stages.length; k++) if (o.stages[k].status !== "released") { current = k; break; }
    if (!st || i !== current || st.status !== "open" || !o.accepted || o.cancelled) return json(res, 400, { error: "This stage is not waiting for payment" });
    if (Math.abs(Number(p.amount) - st.amount) > 1e-7) return json(res, 400, { error: "Payment amount does not match the stage price" });
    await piServer("/payments/" + encodeURIComponent(paymentId) + "/approve", "POST");
    json(res, 200, { approved: true });
  } catch (e) { json(res, e.status || 500, { error: e.message }); }
};
