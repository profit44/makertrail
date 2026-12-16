// Shared storage on a private Vercel Blob store (orders as JSON, proof photos as JPEG).
// Local development/tests: MT_LOCAL_STORE=<dir> uses the filesystem instead.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const LOCAL = process.env.MT_LOCAL_STORE || null;
function blobReady() { return !!(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID); }
function available() { return !!LOCAL || blobReady(); }

function lpath(p) { return path.join(LOCAL, p); }
function letag(buf) { return '"' + crypto.createHash("md5").update(buf).digest("hex") + '"'; }

async function readRaw(p) {
  if (LOCAL) {
    try { const b = fs.readFileSync(lpath(p)); return { buf: b, etag: letag(b) }; } catch { return null; }
  }
  const { get } = require("@vercel/blob");
  const r = await get(p, { access: "private", useCache: false });
  if (!r || r.statusCode !== 200 || !r.stream) return null;
  const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
  if (false) console.error("blob get", p, JSON.stringify(r.blob.etag), r.headers && r.headers.get("etag"));
  // Blob may return a weak ETag (W/"..."); If-Match needs the strong form or every later write fails with 412.
  return { buf, etag: String(r.blob.etag || "").replace(/^W\//, "") };
}

// opts: { ifMatch } to overwrite only if unchanged, { createOnly: true } to fail if it exists.
async function writeRaw(p, buf, contentType, opts = {}) {
  if (LOCAL) {
    const f = lpath(p); fs.mkdirSync(path.dirname(f), { recursive: true });
    const cur = fs.existsSync(f) ? fs.readFileSync(f) : null;
    if (opts.createOnly && cur) throw conflict();
    if (opts.ifMatch && (!cur || letag(cur) !== opts.ifMatch)) throw conflict();
    fs.writeFileSync(f, buf); return;
  }
  const { put } = require("@vercel/blob");
  const o = { access: "private", contentType, addRandomSuffix: false, cacheControlMaxAge: 60 };
  if (opts.ifMatch) { o.allowOverwrite = true; o.ifMatch = opts.ifMatch; }
  else if (!opts.createOnly) o.allowOverwrite = true;
  try { await put(p, buf, o); }
  catch (e) {
    const msg = String(e && (e.name + " " + e.message));
    console.error("blob put failed", p, msg.slice(0, 300));
    if (/exist|precondition|ifMatch|if-match|412/i.test(msg)) throw conflict();
    throw e;
  }
}
function conflict() { const e = new Error("conflict"); e.conflict = true; return e; }

async function getJSON(p) { const r = await readRaw(p); return r ? { value: JSON.parse(r.buf.toString("utf8")), etag: r.etag } : null; }
async function putJSON(p, v, opts) { return writeRaw(p, Buffer.from(JSON.stringify(v)), "application/json", opts); }

const orderPath = (id) => "orders/" + id + ".json";
const userPath = (u) => "users/" + u + ".json";

async function getOrder(id) { return getJSON(orderPath(id)); }
async function createOrder(order) { await putJSON(orderPath(order.id), order, { createOnly: true }); }
async function saveOrder(order, etag) { await putJSON(orderPath(order.id), order, etag ? { ifMatch: etag } : {}); }

async function addToUserIndex(username, id) {
  for (let i = 0; i < 5; i++) {
    const cur = await getJSON(userPath(username));
    const list = cur ? cur.value : [];
    if (list.includes(id)) return;
    list.push(id);
    try { await putJSON(userPath(username), list, cur ? { ifMatch: cur.etag } : { createOnly: true }); return; }
    catch (e) { if (!e.conflict) throw e; }
  }
}
async function listUserOrders(username) {
  const idx = await getJSON(userPath(username));
  if (!idx) return [];
  const out = [];
  for (const id of idx.value.slice(-100)) { const o = await getOrder(id); if (o) out.push(o.value); }
  return out;
}
async function putPhoto(orderId, bytes) {
  const name = "photos/" + orderId + "/" + crypto.randomBytes(12).toString("hex") + ".jpg";
  await writeRaw(name, bytes, "image/jpeg", { createOnly: true });
  return name;
}
async function getPhoto(name) { return readRaw(name); }

module.exports = { available, getOrder, createOrder, saveOrder, addToUserIndex, listUserOrders, putPhoto, getPhoto, blobReady };
