// Verify a Pi access token server-side (never trust the client-side username).
const { PI_API, json, body } = require("../_pi");
module.exports = async (req, res) => {
  if (req.method !== "POST") return json(res, 405, { error: "POST only" });
  const { accessToken } = await body(req);
  if (!accessToken) return json(res, 400, { error: "accessToken required" });
  const r = await fetch(PI_API + "/me", { headers: { Authorization: "Bearer " + accessToken } });
  if (!r.ok) return json(res, 401, { error: "Invalid Pi access token" });
  const u = await r.json();
  json(res, 200, { uid: u.uid, username: u.username });
};
