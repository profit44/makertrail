// Two-device browser test: maker and buyer in separate Chrome profiles. Usage: node test/e2e.mjs <baseUrl> <outDir>
import { launch, sleep } from "./cdp.mjs";
import fs from "node:fs";
const base = process.argv[2] || "http://localhost:8793";
const out = process.argv[3] || "/tmp/mt-e2e";
fs.mkdirSync(out, { recursive: true });
const log = []; const ok = (c, m) => { log.push((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const maker = await launch(9331, "/tmp/mt-prof-maker");
const buyer = await launch(9332, "/tmp/mt-prof-buyer");
const text = (b) => b.eval("document.getElementById('main').innerText");
try {
  await maker.goto(base + "/?as=e2e_maker#/new");
  await maker.waitFor("!!document.getElementById('f-title')");
  await maker.eval("(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); };" +
    "set('f-title', 'Oak bookshelf, 5 shelves'); set('f-details', '180x80x30 cm, oak, clear lacquer'); set('f-buyer', 'e2e_buyer'); set('f-total', '60');" +
    "document.getElementById('newForm').requestSubmit(); })()");
  await maker.waitFor("location.hash.startsWith('#/o/') && /Oak bookshelf/.test(document.getElementById('main').innerText)");
  const link = await maker.eval("location.origin + location.pathname + location.hash");
  ok(true, "maker created order " + link);
  await maker.shot(out + "/1-maker-created.png");

  await buyer.goto(base + "/?as=e2e_buyer" + link.slice(link.indexOf("#")));
  await buyer.waitFor("/Oak bookshelf/.test(document.getElementById('main').innerText)");
  ok(/viewing as buyer/.test(await text(buyer)), "buyer sees the order as buyer");
  await buyer.eval("document.querySelector('[data-a=accept]').click()");
  await buyer.waitFor("!!document.querySelector('[data-a=fund]')");
  ok(true, "buyer accepted plan");
  await maker.waitFor("/Waiting for the buyer to pay this stage/.test(document.getElementById('main').innerText)", 12000);
  ok(true, "maker sees acceptance live (no reload)");

  await buyer.eval("document.querySelector('[data-a=fund]').click()");
  await buyer.waitFor("/Funded · Pi held/.test(document.getElementById('main').innerText)");
  ok(true, "buyer funded stage 1 (demo payment)");
  await maker.waitFor("!!document.querySelector('[data-proof]')", 12000);
  ok(true, "maker sees stage funded live and gets the proof form");

  const photo = out + "/proof.jpg";
  { const { execSync } = await import("node:child_process"); execSync("ffmpeg -loglevel error -y -f lavfi -i testsrc=size=800x600 -frames:v 1 " + photo); }
  await maker.send("DOM.enable");
  const doc = await maker.send("DOM.getDocument", {});
  const node = await maker.send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector: "#pf" });
  await maker.send("DOM.setFileInputFiles", { nodeId: node.result.nodeId, files: [photo] });
  await maker.eval("document.getElementById('pn').value = 'Oak boards cut and sanded. Side panels 180 cm.'");
  await maker.eval("document.querySelector('[data-proof]').requestSubmit()");
  await maker.waitFor("/Proof posted · review/.test(document.getElementById('main').innerText)");
  const src = await maker.eval("(document.querySelector('.proof img')||{}).src || ''");
  ok(/\/api\/photo\?p=/.test(src), "proof photo stored server-side: " + src.replace(base, ""));
  await maker.shot(out + "/2-maker-proof.png");

  await buyer.waitFor("!!document.querySelector('[data-a=release]')", 12000);
  ok(true, "buyer sees proof live");
  await buyer.waitFor("(() => { const i = document.querySelector('.proof img'); return i && i.complete && i.naturalWidth > 0; })()");
  ok(true, "buyer can load the proof photo");
  await buyer.shot(out + "/3-buyer-review.png");
  await buyer.eval("window.confirm = () => true; document.querySelector('[data-a=release]').click()");
  await buyer.waitFor("/Released to maker/.test(document.getElementById('main').innerText)");
  ok(/18 π/.test(await text(buyer)), "buyer released stage 1 (18 of 60)");
  await maker.waitFor("/Released to maker/.test(document.getElementById('main').innerText)", 12000);
  ok(true, "maker sees release live");
  await maker.shot(out + "/4-maker-after-release.png");

  const viewer = await launch(9333, "/tmp/mt-prof-viewer");
  await viewer.goto(link);
  await viewer.waitFor("/Oak bookshelf/.test(document.getElementById('main').innerText)");
  ok(/public build log/.test(await text(viewer)) && !(await viewer.eval("!!document.querySelector('[data-a]')")), "unsigned viewer sees read-only build log");
  await viewer.close();

  await maker.goto(base + "/#/m/e2e_maker");
  await maker.waitFor("/stages proven and released/.test(document.getElementById('main').innerText)");
  ok(/Oak bookshelf/.test(await text(maker)), "maker profile shows the released stage");
  await maker.shot(out + "/5-maker-profile.png");
  const errs = [...maker.events, ...buyer.events].filter((e) => e.method === "Runtime.exceptionThrown");
  ok(errs.length === 0, "no JS exceptions (" + errs.length + ")");
} catch (e) { ok(false, "exception: " + e.message); await maker.shot(out + "/err-maker.png").catch(() => {}); await buyer.shot(out + "/err-buyer.png").catch(() => {}); }
finally { console.log(log.join("\n")); await maker.close(); await buyer.close(); }
