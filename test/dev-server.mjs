// Local dev server: static files + /api functions, with MT_LOCAL_STORE=<dir> as the store.
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = path.resolve(new URL("..", import.meta.url).pathname);
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain" };
const port = Number(process.env.PORT || 8793);
http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/api/")) {
    const f = path.join(root, u.pathname + ".js");
    if (!fs.existsSync(f)) { res.statusCode = 404; return res.end("{}"); }
    try { await require(f)(req, res); } catch (e) { res.statusCode = 500; res.end(String(e)); }
    return;
  }
  const f = path.join(root, u.pathname === "/" ? "index.html" : u.pathname);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end("nf"); }
  res.setHeader("Content-Type", mime[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(res);
}).listen(port, () => console.log("dev on " + port));
