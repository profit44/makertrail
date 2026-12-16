// Serves proof photos stored in the private Blob store.
const S = require("./_store");
module.exports = async (req, res) => {
  const url = new URL(req.url, "http://x");
  const p = url.searchParams.get("p") || "";
  if (!/^photos\/[a-z0-9-]{4,40}\/[a-f0-9]{24}\.jpg$/.test(p) || !S.available()) { res.statusCode = 404; return res.end("Not found"); }
  const r = await S.getPhoto(p);
  if (!r) { res.statusCode = 404; return res.end("Not found"); }
  res.setHeader("Content-Type", "image/jpeg");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.end(r.buf);
};
