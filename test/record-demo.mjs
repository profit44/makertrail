// Records the live MakerTrail demo flow in two headless Chrome windows (maker + buyer) as timed frames.
// Usage: node test/record-demo.mjs <baseUrl> <framesDir>
import { launch, sleep } from "./cdp.mjs";
import fs from "node:fs"; import path from "node:path";
const base = process.argv[2] || "https://makertrail.vercel.app";
const dir = process.argv[3] || "/workspace/pi-next-makertrail/video-frames";
const assets = path.resolve("demo-assets");
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const suffix = Date.now().toString(36).slice(-4);
const MAKER = "maker_bayu", BUYER = "buyer_sari";
const M = await launch(9341, "/tmp/mt-rec-maker");
const B = await launch(9342, "/tmp/mt-rec-buyer");
for (const b of [M, B]) { await b.send("Emulation.setDeviceMetricsOverride", { width: 412, height: 860, deviceScaleFactor: 1.5, mobile: true }); }
const timeline = []; let t = 0; let n = 0;
async function frame(caption, hold) {
  const f1 = path.join(dir, String(n).padStart(3, "0") + "-m.png"), f2 = path.join(dir, String(n).padStart(3, "0") + "-b.png");
  await M.shotView(f1); await B.shotView(f2); timeline.push({ n, caption, start: t, hold }); t += hold; n++;
}
for (const b of [M, B]) b.shotView = async (file) => { const r = await b.send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(file, Buffer.from(r.result.data, "base64")); };
async function upload(b, file) {
  await b.send("DOM.enable");
  const doc = await b.send("DOM.getDocument", {});
  const node = await b.send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector: "#pf" });
  await b.send("DOM.setFileInputFiles", { nodeId: node.result.nodeId, files: [file] });
}
const main = (b) => b.eval("document.getElementById('main').innerText");

await M.goto(base + "/?as=" + MAKER); await B.goto(base + "/?as=" + BUYER);
await M.waitFor("/Custom work/.test(document.body.innerText)"); await B.waitFor("/Custom work/.test(document.body.innerText)");
await frame("MakerTrail: custom work, paid in stages, proven in photos. Pi Next Hackathon entry.", 7);

await M.eval("location.hash = '#/how'"); await sleep(1200);
await frame("The problem: custom orders run on a 50% deposit and blind trust. Buyers fear the maker vanishes; makers fear buyers ghost after materials are bought.", 8);
await M.eval("window.scrollTo(0, 500)"); await sleep(800);
await frame("MakerTrail splits the price into 2-6 stages. Each stage is paid in Pi up front, held, and released only after the buyer approves photo proof.", 8);

// Maker writes the plan
await M.eval("location.hash = '#/new'"); await M.waitFor("!!document.getElementById('f-title')"); await sleep(800);
await frame("1. The maker (left) writes the plan: what is made, the price in Pi, and the stages with the proof for each.", 6);
const fill = async (id, text) => { for (let i = 1; i <= text.length; i++) { await M.eval("(() => { const e = document.getElementById('" + id + "'); e.value = " + JSON.stringify(text.slice(0, i)) + "; e.dispatchEvent(new Event('input')); })()"); await sleep(35); } };
await fill("f-title", "Oak bookshelf, 5 shelves");
await fill("f-details", "180 x 80 x 30 cm, solid oak, clear lacquer");
await fill("f-buyer", BUYER);
await fill("f-total", "60");
await M.eval("(() => { const n = document.querySelectorAll('.s-name'); n[0].value = 'Deposit: oak timber'; n[1].value = 'Frame and shelves assembled'; n[2].value = 'Lacquer finish and handover'; const d = document.querySelectorAll('.s-desc'); d[0].value = 'Show the oak boards and the receipt.'; d[1].value = 'Show the assembled frame with a tape measure.'; d[2].value = 'Show the finished bookshelf at handover.'; })()");
await M.eval("document.getElementById('f-total').scrollIntoView({block:'center'})"); await sleep(500);
await frame("Stages: 30% timber deposit, 40% assembly, 30% finish and handover. Total 60 Pi.", 6);
await M.eval("document.getElementById('newForm').requestSubmit()");
await M.waitFor("/Oak bookshelf/.test(document.getElementById('main').innerText) && location.hash.startsWith('#/o/')");
await sleep(4200);
const hash = await M.eval("location.hash");
await M.eval("window.scrollTo(0, document.body.scrollHeight)"); await sleep(600);
await frame("The order is saved on a shared server. The maker sends the order link to the buyer.", 6);

// Buyer opens link
await B.goto(base + "/?as=" + BUYER + hash);
await B.waitFor("/Oak bookshelf/.test(document.getElementById('main').innerText)"); await sleep(500);
await frame("2. The buyer (right) opens the same order on their own phone and reviews the plan. Nothing is paid yet.", 7);
await B.eval("document.querySelector('[data-a=accept]').click()");
await B.waitFor("!!document.querySelector('[data-a=fund]')"); await sleep(500);
await frame("The buyer accepts the plan.", 4);
await B.eval("document.querySelector('[data-a=fund]').scrollIntoView({block:'center'})"); await sleep(400);
await B.eval("document.querySelector('[data-a=fund]').click()");
await B.waitFor("/Funded · Pi held/.test(document.getElementById('main').innerText)");
await M.waitFor("!!document.querySelector('[data-proof]')", 12000); await sleep(500);
await frame("3. The buyer pays only stage 1 (18 Pi). The Pi is held by the app, not sent to the maker. In Pi Browser this is a real Pi payment.", 8);

// Maker proof 1
await M.eval("document.querySelector('[data-proof]').scrollIntoView({block:'center'})"); await sleep(300);
await upload(M, assets + "/proof1-timber.jpg");
await M.eval("document.getElementById('pn').value = 'Oak boards delivered: 22 mm, kiln dried. Receipt in the photo.'"); await sleep(400);
await frame("4. The maker buys the oak and posts a photo plus a note as proof.", 6);
await M.eval("document.querySelector('[data-proof]').requestSubmit()");
await M.waitFor("/Proof posted · review/.test(document.getElementById('main').innerText)");
await B.waitFor("!!document.querySelector('[data-a=release]')", 12000);
await B.eval("document.querySelector('.proof img').scrollIntoView({block:'center'})"); await sleep(800);
await frame("The buyer sees the proof on their phone within seconds. The photo is stored on the server with a SHA-256 fingerprint.", 8);
await B.eval("window.prompt = () => 'Please also show the receipt next to the boards.'; document.querySelector('[data-a=changes]').click()");
await B.waitFor("/Changes requested/.test(document.getElementById('main').innerText)"); await sleep(500);
await frame("Not happy yet? The buyer can request changes instead of releasing.", 6);
await M.waitFor("!!document.querySelector('[data-proof]')", 12000);
await M.eval("document.querySelector('[data-proof]').scrollIntoView({block:'center'})");
await upload(M, assets + "/proof1-timber.jpg");
await M.eval("document.getElementById('pn').value = 'Receipt shown next to the oak boards, dated today.'");
await M.eval("document.querySelector('[data-proof]').requestSubmit()");
await B.waitFor("!!document.querySelector('[data-a=release]')", 12000); await sleep(500);
await frame("The maker posts updated proof.", 5);
await B.eval("window.confirm = () => true; document.querySelector('[data-a=release]').scrollIntoView({block:'center'})");
await B.eval("document.querySelector('[data-a=release]').click()");
await B.waitFor("/Released to maker/.test(document.getElementById('main').innerText)");
await M.waitFor("/Released to maker/.test(document.getElementById('main').innerText)", 12000); await sleep(500);
await frame("5. The buyer approves: stage 1 is released to the maker (minus a proposed 1% fee). Then stage 2 begins.", 8);

// stage 2
await B.eval("document.querySelector('[data-a=fund]').click()");
await M.waitFor("!!document.querySelector('[data-proof]')", 12000);
await M.eval("document.querySelector('[data-proof]').scrollIntoView({block:'center'})");
await upload(M, assets + "/proof2-frame.jpg");
await M.eval("document.getElementById('pn').value = 'Frame and 5 shelves assembled. Height 180 cm measured.'");
await M.eval("document.querySelector('[data-proof]').requestSubmit()");
await B.waitFor("!!document.querySelector('[data-a=release]')", 12000);
await B.eval("document.querySelector('.proof img').scrollIntoView({block:'center'})"); await sleep(800);
await frame("Stage 2: buyer funds 24 Pi, maker builds the frame and shows it with a tape measure.", 7);
await B.eval("document.querySelector('[data-a=release]').click()");
await B.waitFor("document.querySelectorAll('.stage.released').length === 2"); await sleep(500);

// stage 3
await B.eval("document.querySelector('[data-a=fund]').click()");
await M.waitFor("!!document.querySelector('[data-proof]')", 12000);
await M.eval("document.querySelector('[data-proof]').scrollIntoView({block:'center'})");
await upload(M, assets + "/proof3-finished.jpg");
await M.eval("document.getElementById('pn').value = 'Lacquer finished, delivered and placed. Thank you!'");
await M.eval("document.querySelector('[data-proof]').requestSubmit()");
await B.waitFor("!!document.querySelector('[data-a=release]')", 12000);
await B.eval("document.querySelector('.proof img').scrollIntoView({block:'center'})"); await sleep(800);
await frame("Stage 3: finish and handover, proven with a final photo.", 6);
await B.eval("document.querySelector('[data-a=release]').click()");
await B.waitFor("/Completed on/.test(document.getElementById('main').innerText)");
await B.eval("window.scrollTo(0, 0)"); await M.eval("window.scrollTo(0, 0)"); await sleep(800);
await frame("Every stage is proven and released. The order is complete, and both sides carry less risk.", 7);

// maker profile + public log
await M.goto(base + "/#/m/" + MAKER); await M.waitFor("/stages proven/.test(document.getElementById('main').innerText)"); await sleep(500);
const link = base + "/" + hash;
await B.goto(link); await B.waitFor("/Oak bookshelf/.test(document.getElementById('main').innerText)"); await sleep(500);
await frame("6. Each released stage builds the maker's public, proof-backed work log instead of star ratings.", 7);
await B.eval("window.scrollTo(0, 600)"); await sleep(500);
await frame("Order pages are public read-only build logs: anyone can view them, also outside Pi Browser through PiNet. Only buyer and maker can act.", 7);
await M.goto(base + "/"); await sleep(1500);
await frame("Built with Pi Authentication, Pi payments and PiNet in mind. Demo: makertrail.vercel.app  |  Code: github.com/profit44/makertrail", 8);

fs.writeFileSync(path.join(dir, "timeline.json"), JSON.stringify({ total: t, maker: MAKER, buyer: BUYER, timeline }, null, 2));
console.log("frames", n, "seconds", t);
await M.close(); await B.close();
