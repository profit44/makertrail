// Shared helpers for Pi Platform server API (https://github.com/pi-apps/pi-platform-docs)
const PI_API = "https://api.minepi.com/v2";
function json(res, code, body) { res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); }
async function body(req) {
  if (req.body && typeof req.body === "object") return req.body;
  let raw = ""; for await (const c of req) raw += c; try { return JSON.parse(raw || "{}"); } catch { return {}; }
}
function configured() { return !!process.env.PI_API_KEY; }
async function piServer(path, method = "GET", payload) {
  const r = await fetch(PI_API + path, { method, headers: { Authorization: "Key " + process.env.PI_API_KEY, "Content-Type": "application/json" }, body: payload ? JSON.stringify(payload) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error_message || j.error || ("Pi API " + r.status)); e.status = r.status; throw e; }
  return j;
}
const notConfigured = (res) => json(res, 501, { error: "Pi API key not configured. Register the app in the Pi Developer Web Console and set PI_API_KEY." });
module.exports = { PI_API, json, body, configured, piServer, notConfigured };
