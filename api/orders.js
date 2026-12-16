// Shared order store API. Every write runs the same state machine as the browser (core.js) on the server,
// with the caller's identity and (for real Pi payments) the payment itself verified server-side.
const crypto = require("node:crypto");
const { json, body, configured, piServer, PI_API } = require("./_pi");
const S = require("./_store");
require("../core.js");
const C = globalThis.MTCore;

const USER_RE = /^[a-z0-9_.-]{2,40}$/;
const ID_RE = /^[a-z0-9-]{4,40}$/;
const PHOTO_RE = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/;
const MAX_PHOTO = 1_500_000;

function httpErr(code, msg) { const e = new Error(msg); e.status = code; return e; }
function cleanUser(u) { return String(u || "").replace(/^@/, "").trim().toLowerCase(); }

// Demo identities (no Pi account) are allowed only while the app has no Pi API key, i.e. before registration.
function demoAllowed() { return !configured() || process.env.ALLOW_DEMO_USERS === "true"; }

async function identify(b, headers) {
  const token = b.accessToken || (headers.authorization && headers.authorization.replace(/^Bearer\s+/i, ""));
  if (token) {
    const r = await fetch(PI_API + "/me", { headers: { Authorization: "Bearer " + token } });
    if (!r.ok) throw httpErr(401, "Invalid Pi session. Sign in again.");
    const u = await r.json();
    return { username: cleanUser(u.username), uid: u.uid, pi: true };
  }
  if (b.demoUser) {
    if (!demoAllowed()) throw httpErr(401, "Sign in with Pi to continue.");
    const u = cleanUser(b.demoUser);
    if (!USER_RE.test(u)) throw httpErr(400, "Invalid demo username.");
    return { username: u, uid: null, pi: false, demo: true };
  }
  throw httpErr(401, "Sign in first.");
}

function seedOrder() {
  const d = 864e5, now = Date.now();
  const o = C.createOrder({ title: "Teak dining table, 6 seats (160×90 cm)", details: "Example order (demo data). Solid teak, natural oil finish, tapered legs. Delivered within Purwokerto.",
    maker: "demo_maker", buyer: "demo_buyer", totalPi: 120, dueDate: new Date(now + 20 * d).toISOString().slice(0, 10),
    stages: [{ name: "Deposit: timber purchase", pct: 30, desc: "Maker buys and shows the kiln-dried teak boards." },
             { name: "Frame and top assembled", pct: 40, desc: "Unfinished table assembled, photo with tape measure." },
             { name: "Finish and delivery", pct: 30, desc: "Oiled table delivered; buyer confirms." }] }, now - 9 * d);
  C.act(o, "accept", "demo_buyer", {}, now - 9 * d);
  C.act(o, "fund", "demo_buyer", { paymentId: "demo-pay-1" }, now - 9 * d);
  C.act(o, "proof", "demo_maker", { note: "12 teak boards, 3 cm, moisture 11%. Receipt attached in the photo.", hash: "demo" }, now - 7 * d);
  C.act(o, "release", "demo_buyer", {}, now - 6 * d);
  C.act(o, "fund", "demo_buyer", { paymentId: "demo-pay-2" }, now - 5 * d);
  C.act(o, "proof", "demo_maker", { note: "Frame glued and top joined. 160.2 × 90.1 cm measured.", hash: "demo" }, now - 1 * d);
  o.id = "demo-teak"; o.demo = true;
  return o;
}
async function ensureSeed() {
  if (await S.getOrder("demo-teak")) return;
  try { await S.createOrder(seedOrder()); await S.addToUserIndex("demo_maker", "demo-teak"); await S.addToUserIndex("demo_buyer", "demo-teak"); }
  catch (e) { if (!e.conflict) throw e; }
}

// Load an order with optimistic-concurrency retry around fn(order) -> result.
async function mutate(id, fn) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await S.getOrder(id);
    if (!cur) throw httpErr(404, "Order not found.");
    const order = cur.value;
    const result = await fn(order);
    if (result && result.noop) return order;
    order.updatedAt = Date.now(); order.version = (order.version || 0) + 1;
    try { await S.saveOrder(order, cur.etag); return order; }
    catch (e) { if (!e.conflict) throw e; }
  }
  throw httpErr(409, "The order changed at the same moment. Please try again.");
}

async function verifyStagePayment(order, stageIdx, paymentId, who) {
  if (!paymentId || typeof paymentId !== "string") throw httpErr(400, "Missing Pi payment id.");
  const p = await piServer("/payments/" + encodeURIComponent(paymentId));
  const st = order.stages[stageIdx];
  const meta = p.metadata || {};
  if (meta.orderId !== order.id || Number(meta.stage) !== stageIdx) throw httpErr(400, "This payment does not belong to this stage.");
  if (Math.abs(Number(p.amount) - st.amount) > 1e-7) throw httpErr(400, "Payment amount does not match the stage price.");
  if (who.uid && p.user_uid && p.user_uid !== who.uid) throw httpErr(403, "Payment was made by a different Pi account.");
  const s = p.status || {};
  if (s.cancelled || s.user_cancelled) throw httpErr(400, "Payment was cancelled.");
  if (!p.transaction || !p.transaction.txid) throw httpErr(400, "Payment is not completed on the Pi blockchain yet.");
  if (!s.developer_completed) {
    try { await piServer("/payments/" + encodeURIComponent(paymentId) + "/complete", "POST", { txid: p.transaction.txid }); } catch (e) { /* already completed elsewhere */ }
  }
  for (const other of order.stages) if (other.paymentId === paymentId && other !== st) throw httpErr(400, "Payment already used for another stage.");
  return { paymentId, txid: p.transaction.txid };
}

async function payoutMaker(order, st, stageIdx) {
  if (!configured() || !process.env.PI_WALLET_PRIVATE_SEED) throw httpErr(501, "Pi payouts are not configured yet (app not registered in the Developer Console).");
  if (!order.makerUid) throw httpErr(409, "The maker must open this order in Pi Browser once so payouts can reach them.");
  const PiNetwork = require("pi-backend").default;
  const pi = new PiNetwork(process.env.PI_API_KEY, process.env.PI_WALLET_PRIVATE_SEED);
  const amount = C.r7(st.amount * (1 - C.FEE_RATE));
  const paymentId = await pi.createPayment({ amount, memo: "MakerTrail stage payout", metadata: { orderId: order.id, stage: stageIdx, proofHash: (st.proof && st.proof.hash) || null }, uid: order.makerUid });
  const txid = await pi.submitPayment(paymentId);
  await pi.completePayment(paymentId, txid);
  return { payoutId: paymentId, payoutTxid: txid };
}

async function storePhoto(order, dataUrl) {
  const m = PHOTO_RE.exec(dataUrl || "");
  if (!m) throw httpErr(400, "Proof photo must be a JPEG.");
  const bytes = Buffer.from(m[1], "base64");
  if (bytes.length > MAX_PHOTO) throw httpErr(413, "Photo is too large.");
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8)) throw httpErr(400, "Proof photo is not a valid JPEG.");
  const hash = crypto.createHash("sha256").update(bytes).digest("hex");
  const name = await S.putPhoto(order.id, bytes);
  return { photo: "/api/photo?p=" + encodeURIComponent(name), hash };
}

module.exports = async (req, res) => {
  try {
    if (!S.available()) return json(res, 503, { error: "Shared storage is not configured." });
    const url = new URL(req.url, "http://x");
    if (req.method === "GET") {
      await ensureSeed();
      const id = url.searchParams.get("id"), user = cleanUser(url.searchParams.get("user")), maker = cleanUser(url.searchParams.get("maker"));
      if (id) {
        if (!ID_RE.test(id)) return json(res, 400, { error: "Bad order id" });
        let cur = await S.getOrder(id);
        if (!cur) return json(res, 404, { error: "Order not found" });
        if (C.autoReleaseDue(cur.value, Date.now()) && (!configured() || (process.env.PI_WALLET_PRIVATE_SEED && cur.value.makerUid))) {
          cur = { value: await mutate(id, async (o) => {
            if (!C.autoReleaseDue(o, Date.now())) return { noop: true };
            const i = C.currentStageIndex(o), st = o.stages[i];
            const pay = configured() ? await payoutMaker(o, st, i) : {};
            C.act(o, "release", "system", { auto: true, payoutId: pay.payoutId });
            if (pay.payoutTxid) st.payoutTxid = pay.payoutTxid;
          }) };
        }
        // Bind maker uid lazily is done via POST "seen"; GET stays read-only.
        return json(res, 200, { order: cur.value });
      }
      if (user || maker) {
        const who = user || maker;
        if (!USER_RE.test(who)) return json(res, 400, { error: "Bad username" });
        let list = await S.listUserOrders(who);
        if (maker) list = list.filter((o) => o.maker === maker);
        return json(res, 200, { orders: list });
      }
      return json(res, 400, { error: "id, user or maker required" });
    }
    if (req.method !== "POST") return json(res, 405, { error: "GET or POST only" });
    const b = await body(req);
    const who = await identify(b, req.headers);

    if (b.op === "create") {
      const d = b.order || {};
      const maker = cleanUser(d.maker), buyer = cleanUser(d.buyer);
      if (!USER_RE.test(maker) || !USER_RE.test(buyer)) throw httpErr(400, "Maker and buyer must be valid Pi usernames.");
      if (who.username !== maker && who.username !== buyer) throw httpErr(403, "You must be the maker or the buyer of the order you create.");
      let order;
      try {
        order = C.createOrder({ title: String(d.title || "").slice(0, 120), details: String(d.details || "").slice(0, 1000), maker, buyer,
          totalPi: d.totalPi, dueDate: d.dueDate ? String(d.dueDate).slice(0, 10) : null,
          stages: (Array.isArray(d.stages) ? d.stages : []).slice(0, 6).map((s) => ({ name: String(s.name || "").slice(0, 80), pct: s.pct, desc: String(s.desc || "").slice(0, 200) })) });
      } catch (e) { throw httpErr(400, e.message); }
      order.id = crypto.randomBytes(6).toString("hex");
      order.createdBy = who.username; order.demo = !!who.demo; order.version = 1; order.updatedAt = Date.now();
      if (who.uid && maker === who.username) order.makerUid = who.uid;
      await ensureSeed();
      await S.createOrder(order);
      await S.addToUserIndex(maker, order.id); await S.addToUserIndex(buyer, order.id);
      return json(res, 200, { order });
    }

    const id = String(b.id || "");
    if (!ID_RE.test(id)) throw httpErr(400, "Bad order id");

    if (b.op === "seen") {
      // Maker opened the order while signed in with Pi: remember their uid for payouts.
      const cur = await S.getOrder(id);
      if (!cur) throw httpErr(404, "Order not found.");
      if (who.uid && cur.value.maker === who.username && cur.value.makerUid !== who.uid) {
        const o = await mutate(id, async (x) => { x.makerUid = who.uid; });
        return json(res, 200, { order: o });
      }
      return json(res, 200, { order: cur.value });
    }

    if (b.op === "act") {
      const action = String(b.action || "");
      const order = await mutate(id, async (o) => {
        if (who.username !== o.maker && who.username !== o.buyer && action !== "release") throw httpErr(403, "Only the buyer and maker of this order can act on it.");
        const i = C.currentStageIndex(o), st = o.stages[i];
        const p = {};
        if (action === "proof") {
          p.note = String(b.note || "").slice(0, 500);
          if (b.photo) { const ph = await storePhoto(o, b.photo); p.photo = ph.photo; p.hash = ph.hash; }
        } else if (action === "changes") p.note = String(b.note || "").slice(0, 500);
        else if (action === "fund") {
          if (st && st.paymentId && b.paymentId && st.paymentId === b.paymentId) return { noop: true };
          if (configured()) Object.assign(p, await verifyStagePayment(o, i, b.paymentId, who));
          else { if (o.buyer !== who.username) throw httpErr(403, "Only the buyer funds stages."); p.paymentId = "demo-" + crypto.randomBytes(5).toString("hex"); }
        } else if (action === "release") {
          if (o.buyer !== who.username) throw httpErr(403, "Only the buyer releases a stage.");
          if (configured()) { const pay = await payoutMaker(o, st, i); p.payoutId = pay.payoutId; o._payoutTxid = pay.payoutTxid; }
        }
        try { C.act(o, action, who.username, p); } catch (e) { throw httpErr(e.userFacing ? 400 : 500, e.message); }
        if (action === "release" && st) { if (o._payoutTxid) st.payoutTxid = o._payoutTxid; delete o._payoutTxid; }
        if (action === "fund" && st && who.demo) st.demoPayment = true;
      });
      return json(res, 200, { order });
    }
    throw httpErr(400, "Unknown op");
  } catch (e) {
    return json(res, e.status || 500, { error: e.message || "Server error" });
  }
};
