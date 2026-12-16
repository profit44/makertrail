// API tests against a running dev server (MT_LOCAL_STORE) — usage: node test/api.test.mjs http://localhost:8793
import assert from "node:assert/strict";
const base = process.argv[2] || "http://localhost:8793";
async function call(method, path, body) {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, j: await r.json().catch(() => ({})) };
}
const post = (b) => call("POST", "/api/orders", b);
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("makertrail-test-photo"), Buffer.from([0xff, 0xd9])]).toString("base64");

const trace = []; const _f = globalThis.fetch; globalThis.fetch = async (...a) => { const r = await _f(...a); const c = r.clone(); trace.push(a[0] + " " + r.status + " " + (await c.text()).slice(0, 160)); return r; };
let r = await call("GET", "/api/config"); assert.equal(r.j.sharedStore, true);
r = await call("GET", "/api/orders?id=demo-teak"); assert.equal(r.status, 200);

// create as maker
r = await post({ op: "create", demoUser: "t_maker", order: { title: "Kebaya dress", details: "Silk", maker: "t_maker", buyer: "t_buyer", totalPi: 10,
  stages: [{ name: "Deposit", pct: 30 }, { name: "Sewing", pct: 40 }, { name: "Handover", pct: 30 }] } });
assert.equal(r.status, 200, JSON.stringify(r.j)); const id = r.j.order.id;
// a stranger cannot create an order for other people
r = await post({ op: "create", demoUser: "t_stranger", order: { title: "Fake order", maker: "t_maker", buyer: "t_buyer", totalPi: 1, stages: [{ name: "a", pct: 50 }, { name: "b", pct: 50 }] } });
assert.equal(r.status, 403);
// buyer sees it in their list (other "device")
r = await call("GET", "/api/orders?user=t_buyer"); assert.ok(r.j.orders.some((o) => o.id === id));
// role checks
r = await post({ op: "act", id, action: "accept", demoUser: "t_maker" }); assert.equal(r.status, 400);
r = await post({ op: "act", id, action: "accept", demoUser: "t_stranger" }); assert.equal(r.status, 403);
r = await post({ op: "act", id, action: "accept", demoUser: "t_buyer" }); assert.equal(r.status, 200);
r = await post({ op: "act", id, action: "proof", demoUser: "t_maker", note: "too early" }); assert.equal(r.status, 400);
r = await post({ op: "act", id, action: "fund", demoUser: "t_maker" }); assert.equal(r.status, 403);
r = await post({ op: "act", id, action: "fund", demoUser: "t_buyer" }); assert.equal(r.status, 200); assert.equal(r.j.order.stages[0].status, "held");
r = await post({ op: "act", id, action: "cancel", demoUser: "t_buyer" }); assert.equal(r.status, 400);
// proof with photo -> stored server-side, hash computed by server
r = await post({ op: "act", id, action: "proof", demoUser: "t_buyer", note: "buyer cannot" }); assert.equal(r.status, 400);
r = await post({ op: "act", id, action: "proof", demoUser: "t_maker", note: "fabric bought", photo: "data:image/jpeg;base64," + jpeg });
assert.equal(r.status, 200, JSON.stringify(r.j));
const ph = r.j.order.stages[0].proof; assert.match(ph.photo, /^\/api\/photo\?p=photos%2F/); assert.equal(ph.hash.length, 64);
const img = await fetch(base + ph.photo); assert.equal(img.status, 200); assert.equal(img.headers.get("content-type"), "image/jpeg");
r = await post({ op: "act", id, action: "proof", demoUser: "t_maker", note: "x", photo: "data:image/png;base64,AAAA" }); assert.equal(r.status, 400);
// changes + re-proof + release
r = await post({ op: "act", id, action: "release", demoUser: "t_maker" }); assert.equal(r.status, 403);
r = await post({ op: "act", id, action: "changes", demoUser: "t_buyer", note: "show the receipt" }); if (!r.j.order) console.log(trace.join("\n")); assert.equal(r.j.order.stages[0].status, "changes");
r = await post({ op: "act", id, action: "proof", demoUser: "t_maker", note: "receipt shown" }); assert.equal(r.j.order.stages[0].status, "proof");
r = await post({ op: "act", id, action: "release", demoUser: "t_buyer" }); assert.equal(r.j.order.stages[0].status, "released"); assert.equal(r.j.order.stages[0].payout, 2.97);
// remaining stages
for (let k = 1; k <= 2; k++) {
  r = await post({ op: "act", id, action: "fund", demoUser: "t_buyer" }); assert.equal(r.status, 200);
  r = await post({ op: "act", id, action: "proof", demoUser: "t_maker", note: "stage " + k }); assert.equal(r.status, 200);
  r = await post({ op: "act", id, action: "release", demoUser: "t_buyer" }); assert.equal(r.status, 200);
}
assert.ok(r.j.order.completedAt);
r = await call("GET", "/api/orders?maker=t_maker"); assert.equal(r.j.orders.find((o) => o.id === id).stages.filter((s) => s.status === "released").length, 3);
// concurrent writes: two simultaneous releases/changes must not corrupt
r = await post({ op: "create", demoUser: "t_buyer", order: { title: "Concurrent", maker: "t_maker", buyer: "t_buyer", totalPi: 2, stages: [{ name: "a", pct: 50 }, { name: "b", pct: 50 }] } });
const id2 = r.j.order.id;
const both = await Promise.all([post({ op: "act", id: id2, action: "accept", demoUser: "t_buyer" }), post({ op: "act", id: id2, action: "accept", demoUser: "t_buyer" })]);
assert.deepEqual(both.map((x) => x.status).sort(), [200, 400]);
r = await call("GET", "/api/orders/" + "x"); assert.ok(r.status >= 400);
r = await call("POST", "/api/pi/payout", {}); assert.equal(r.status, 410);
console.log("all MakerTrail API tests passed");
