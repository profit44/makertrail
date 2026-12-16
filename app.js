/* MakerTrail UI. Runs in Pi Browser (real Pi SDK) or any browser (clearly labelled demo mode). */
(function () {
  var C = window.MTCore, KEY = "makertrail.v1";
  var IN_PI = /PiBrowser/i.test(navigator.userAgent);
  var cfg = { piConfigured: false, sandbox: true };
  var state = load();
  var $main = document.getElementById("main");
  var asParam = new URLSearchParams(location.search).get("as");
  if (!IN_PI && asParam) { state.demoUser = asParam.toLowerCase(); }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pi(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 7 }) + " π"; }
  function day(t) { return t ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"; }
  function toast(m) { var t = document.getElementById("toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("on"); }, 3200); }
  function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY)); if (s && s.orders) return s; } catch (e) {}
    return { user: null, demoUser: null, orders: seed() };
  }
  function seed() {
    var d = 864e5, now = Date.now();
    var o = C.createOrder({ title: "Teak dining table, 6 seats (160×90 cm)", details: "Solid teak, natural oil finish, tapered legs. Delivered within Purwokerto.",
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
    o.id = "demo-teak";
    return [o];
  }
  function me() { return state.user ? state.user.username : state.demoUser; }

  // ---------- Pi layer ----------
  function api(path, body) {
    return fetch(path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || ("HTTP " + r.status)); return j; }); });
  }
  function onIncompletePaymentFound(p) {
    var txid = p && p.transaction && p.transaction.txid;
    if (txid) api("/api/pi/complete", { paymentId: p.identifier, txid: txid }).catch(function () {});
  }
  function signIn() {
    if (!IN_PI) {
      var u = prompt("Demo mode (outside Pi Browser). Act as which test user?\nType demo_buyer or demo_maker, or any name.", me() || "demo_buyer");
      if (u) { state.demoUser = u.trim().toLowerCase(); save(); render(); toast("Demo: acting as @" + state.demoUser); }
      return Promise.resolve();
    }
    return window.Pi.authenticate(["username", "payments"], onIncompletePaymentFound).then(function (auth) {
      return api("/api/pi/me", { accessToken: auth.accessToken }).then(function (v) {
        state.user = { username: v.username, uid: v.uid }; save(); render(); toast("Signed in as @" + v.username);
      });
    }).catch(function (e) { toast("Sign-in failed: " + e.message); });
  }
  function requireUser() { return me() ? Promise.resolve(me()) : signIn().then(me); }

  function payStage(order, st) {
    var memo = "MakerTrail: " + order.title.slice(0, 40) + " / " + st.name.slice(0, 30);
    var meta = { orderId: order.id, stage: order.stages.indexOf(st) };
    if (!IN_PI) return Promise.resolve({ paymentId: "demo-" + Date.now().toString(36), txid: null, demo: true });
    return new Promise(function (resolve, reject) {
      window.Pi.createPayment({ amount: st.amount, memo: memo, metadata: meta }, {
        onReadyForServerApproval: function (id) { api("/api/pi/approve", { paymentId: id }).catch(reject); },
        onReadyForServerCompletion: function (id, txid) { api("/api/pi/complete", { paymentId: id, txid: txid }).then(function () { resolve({ paymentId: id, txid: txid }); }, reject); },
        onCancel: function () { reject(new Error("Payment cancelled")); },
        onError: function (e) { reject(e instanceof Error ? e : new Error("Payment error")); }
      });
    });
  }
  function payout(order, st) {
    if (!IN_PI) return Promise.resolve({ payoutId: null, demo: true });
    return api("/api/pi/payout", { orderId: order.id, stage: order.stages.indexOf(st), to: order.maker, toUid: order.makerUid || null, amount: C.r7(st.amount * (1 - C.FEE_RATE)), proofHash: st.proof && st.proof.hash });
  }

  // ---------- photo proof ----------
  function readPhoto(file) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var s = Math.min(1, 900 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        var data = c.toDataURL("image/jpeg", 0.72);
        sha256(data).then(function (h) { res({ photo: data, hash: h }); });
      };
      img.onerror = function () { rej(new Error("Could not read that image")); };
      img.src = url;
    });
  }
  function sha256(str) {
    if (!(window.crypto && crypto.subtle)) return Promise.resolve(null);
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(str)).then(function (b) {
      return Array.from(new Uint8Array(b)).map(function (x) { return x.toString(16).padStart(2, "0"); }).join("");
    });
  }

  // ---------- views ----------
  var LABEL = { open: "Waiting for funding", held: "Funded · Pi held", proof: "Proof posted · review", changes: "Changes requested", released: "Released to maker" };
  function pill(s) { return '<span class="pill s-' + s + '">' + LABEL[s] + "</span>"; }
  function bar(o) { var p = C.progress(o); return '<div class="progress" aria-label="' + p.pct + '% released"><span style="width:' + p.pct + '%"></span></div>'; }

  function home() {
    var u = me(), mine = state.orders.filter(function (o) { return !u || o.maker === u || o.buyer === u; });
    var h = '<section class="hero"><h1>Custom work, paid in stages, proven in photos.</h1>' +
      '<p class="muted">Order a table, a kebaya, a wedding cake or a roof repair from a fellow Pioneer, both signed in with Pi. The price is split into stages. Each stage is paid in Pi up front, held, and released to the maker only when you approve the photo proof.</p>' +
      '<div class="row"><a class="btn" href="#/new">Start a custom order</a><a class="btn ghost" href="#/how">How it works</a></div></section>';
    h += "<h2>" + (u ? "Your orders" : "Example order") + "</h2>";
    if (!mine.length) h += '<p class="muted">No orders yet. A maker or a buyer can start one.</p>';
    mine.slice().reverse().forEach(function (o) {
      var i = C.currentStageIndex(o), st = o.stages[i], p = C.progress(o);
      h += '<a class="card" style="display:block;color:inherit;text-decoration:none" href="#/o/' + o.id + '"><div class="row spread"><strong>' + esc(o.title) + "</strong>" +
        (o.cancelled ? '<span class="pill s-changes">Cancelled</span>' : o.completedAt ? '<span class="pill s-released">Completed</span>' : pill(st.status)) + "</div>" +
        '<p class="muted small">@' + esc(o.maker) + " for @" + esc(o.buyer) + " · " + pi(o.totalPi) + " · " + p.stagesDone + "/" + p.stagesTotal + " stages released</p>" + bar(o) + "</a>";
    });
    return h;
  }

  function newOrder() {
    var u = me() || "";
    return '<h1>New custom order</h1><p class="muted">Usually the maker writes the plan and sends the link to the buyer, who accepts it before paying anything.</p>' +
      '<form id="newForm" class="card"><label for="f-title">What is being made?</label><input id="f-title" required minlength="3" placeholder="e.g. Teak wardrobe, 2 doors">' +
      '<label for="f-details">Specs (size, material, colour)</label><textarea id="f-details" placeholder="200×60×180 cm, mahogany, dark walnut stain"></textarea>' +
      '<div class="grid"><div><label for="f-maker">Maker Pi username</label><input id="f-maker" required value="' + esc(u) + '"></div>' +
      '<div><label for="f-buyer">Buyer Pi username</label><input id="f-buyer" required></div>' +
      '<div><label for="f-total">Total price (π)</label><input id="f-total" type="number" min="0.1" step="0.0000001" required></div>' +
      '<div><label for="f-due">Target date</label><input id="f-due" type="date"></div></div>' +
      '<h2>Stages</h2><p class="muted small">Percentages must add up to 100. Each stage is paid before work on it starts and released after photo proof.</p><div id="stages"></div>' +
      '<div class="row"><button type="button" class="btn ghost small" id="addStage">+ Add stage</button><span id="pctSum" class="muted small"></span></div>' +
      '<p class="muted small">Proposed platform fee: ' + (C.FEE_RATE * 100) + "% of each released stage. If the buyer does not respond to proof for " + C.AUTO_RELEASE_DAYS + ' days, the stage auto-releases.</p>' +
      '<button class="btn" type="submit">Create order link</button></form>';
  }
  var TEMPLATE = [["Deposit: materials", 30, "Show the purchased materials."], ["Main work done", 40, "Show the assembled piece with measurements."], ["Finish and handover", 30, "Final photo at delivery or pickup."]];
  function stageRow(s) {
    return '<div class="card stage-row"><div class="grid"><div><label>Stage name</label><input class="s-name" required value="' + esc(s[0]) + '"></div>' +
      '<div><label>Percent</label><input class="s-pct" type="number" min="1" max="100" required value="' + s[1] + '"></div></div>' +
      '<label>Proof the maker will show</label><input class="s-desc" value="' + esc(s[2]) + '"><button type="button" class="btn ghost small s-del" style="margin-top:8px">Remove</button></div>';
  }
  function bindNew() {
    var box = document.getElementById("stages");
    box.innerHTML = TEMPLATE.map(stageRow).join("");
    function sum() { var t = 0; box.querySelectorAll(".s-pct").forEach(function (i) { t += Number(i.value) || 0; }); document.getElementById("pctSum").textContent = "Total: " + t + "%"; }
    box.addEventListener("input", sum); sum();
    box.addEventListener("click", function (e) { if (e.target.classList.contains("s-del")) { e.target.closest(".stage-row").remove(); sum(); } });
    document.getElementById("addStage").onclick = function () { box.insertAdjacentHTML("beforeend", stageRow(["", 10, ""])); sum(); };
    document.getElementById("newForm").onsubmit = function (e) {
      e.preventDefault();
      requireUser().then(function () {
        try {
          var stages = Array.from(box.querySelectorAll(".stage-row")).map(function (r) { return { name: r.querySelector(".s-name").value, pct: r.querySelector(".s-pct").value, desc: r.querySelector(".s-desc").value }; });
          var o = C.createOrder({ title: val("f-title"), details: val("f-details"), maker: val("f-maker").replace(/^@/, "").toLowerCase(), buyer: val("f-buyer").replace(/^@/, "").toLowerCase(), totalPi: val("f-total"), dueDate: val("f-due"), stages: stages });
          if (state.user && o.maker === state.user.username) o.makerUid = state.user.uid;
          state.orders.push(o); save(); location.hash = "#/o/" + o.id; toast("Order created. Share the link with the buyer.");
        } catch (x) { toast(x.message); }
      });
    };
  }
  function val(id) { return document.getElementById(id).value; }

  function orderView(id) {
    var o = state.orders.find(function (x) { return x.id === id; });
    if (!o) return "<h1>Order not found</h1><p class=\"muted\">It may live on another device in demo mode.</p>";
    if (C.autoReleaseDue(o, Date.now())) { C.act(o, "release", "system", { auto: true }); save(); }
    var u = me(), role = u === o.maker ? "maker" : u === o.buyer ? "buyer" : "viewer", i = C.currentStageIndex(o), p = C.progress(o);
    var h = '<p class="small"><a href="#/">← Orders</a></p><h1>' + esc(o.title) + "</h1>" +
      '<p class="muted">' + esc(o.details) + "</p>" +
      '<div class="card"><div class="grid"><div><div class="muted small">Maker</div><a href="#/m/' + esc(o.maker) + '"><strong>@' + esc(o.maker) + "</strong></a></div>" +
      '<div><div class="muted small">Buyer</div><strong>@' + esc(o.buyer) + "</strong></div>" +
      '<div><div class="muted small">Total</div><strong>' + pi(o.totalPi) + "</strong></div>" +
      '<div><div class="muted small">Released</div><strong>' + pi(p.releasedPi) + "</strong> (" + p.pct + "%)</div></div>" + bar(o) +
      '<p class="muted small">Target date ' + day(o.dueDate) + " · You are viewing as <strong>" + role + "</strong>" + (role === "viewer" ? " (public build log)" : "") + "</p></div>";
    if (o.cancelled) h += '<div class="card"><strong>Cancelled</strong> by @' + esc(o.cancelledBy) + " on " + day(o.cancelledAt) + "</div>";
    else if (!o.accepted) h += '<div class="card"><strong>Waiting for @' + esc(o.buyer) + ' to accept this plan.</strong> Nothing is paid until then.' +
      (role === "buyer" ? '<div class="row" style="margin-top:10px"><button class="btn" data-a="accept">Accept plan</button></div>' : "") + "</div>";
    else if (o.completedAt) h += '<div class="card"><strong>Completed on ' + day(o.completedAt) + ".</strong> Every stage was proven and released.</div>";
    h += "<h2>Stages</h2>";
    o.stages.forEach(function (s, k) {
      var cur = k === i && o.accepted && !o.cancelled;
      h += '<section class="stage ' + s.status + '" aria-label="Stage ' + (k + 1) + '"><div class="row spread"><strong>' + (k + 1) + ". " + esc(s.name) + "</strong>" + pill(s.status) + "</div>" +
        '<div class="muted small">' + pi(s.amount) + " · " + s.pct + "% · proof: " + esc(s.desc || "photo") + "</div>";
      if (s.proof) h += '<div class="proof">' + (s.proof.photo ? '<img src="' + s.proof.photo + '" alt="Proof photo for ' + esc(s.name) + '" loading="lazy">' : "") +
        "<p>" + esc(s.proof.note) + '</p><p class="muted small">Posted ' + day(s.proof.at) + (s.proof.hash && s.proof.hash !== "demo" ? " · fingerprint " + s.proof.hash.slice(0, 12) + "…" : "") + "</p></div>";
      s.log.filter(function (e) { return e.type === "changes"; }).forEach(function (e) { h += '<p class="small">Buyer asked: “' + esc(e.note) + "”</p>"; });
      if (s.status === "released") h += '<p class="small muted">Released ' + day(s.releasedAt) + " · maker received " + pi(s.payout) + " (fee " + pi(s.fee) + ")</p>";
      if (cur) {
        if (role === "buyer" && s.status === "open") h += '<button class="btn" data-a="fund">Pay stage ' + (k + 1) + " · " + pi(s.amount) + "</button>";
        if (role === "maker" && (s.status === "held" || s.status === "changes")) h += '<form class="card" data-proof><label for="pf">Proof photo</label><input id="pf" type="file" accept="image/*" capture="environment"><label for="pn">Note to buyer</label><textarea id="pn" placeholder="What was done, measurements, materials"></textarea><button class="btn" type="submit">Post proof</button></form>';
        if (role === "buyer" && s.status === "proof") h += '<div class="row"><button class="btn" data-a="release">Approve and release ' + pi(s.amount) + '</button><button class="btn ghost" data-a="changes">Request changes</button></div><p class="muted small">Auto-releases ' + C.AUTO_RELEASE_DAYS + " days after proof if you do not respond.</p>";
        if (role === "maker" && s.status === "open") h += '<p class="muted small">Waiting for the buyer to pay this stage. Do not start until it shows “Funded”.</p>';
        if (role === "buyer" && (s.status === "held" || s.status === "changes")) h += '<p class="muted small">Your Pi is held. The maker posts proof next.</p>';
      }
      h += "</section>";
    });
    if (!o.cancelled && !o.completedAt && role !== "viewer") h += '<button class="btn danger small" data-a="cancel">Cancel order</button>';
    h += '<div class="card"><strong>Share</strong><p class="muted small">Anyone can view this build log without signing in. Only the buyer and maker can act.</p><input readonly value="' + esc(location.href) + '" onclick="this.select()" aria-label="Order link"></div>';
    return h;
  }
  function bindOrder(id) {
    var o = state.orders.find(function (x) { return x.id === id; }); if (!o) return;
    $main.querySelectorAll("[data-a]").forEach(function (b) {
      b.onclick = function () {
        var a = b.getAttribute("data-a"), i = C.currentStageIndex(o), st = o.stages[i];
        requireUser().then(function (u) {
          if (a === "fund") { b.disabled = true; return payStage(o, st).then(function (r) { C.act(o, "fund", u, r); finish("Stage funded. Pi is held until you approve proof."); }); }
          if (a === "release") { if (!confirm("Release " + pi(st.amount) + " to @" + o.maker + "? This cannot be undone.")) return; b.disabled = true;
            return payout(o, st).then(function (r) { C.act(o, "release", u, { payoutId: r.payoutId }); finish("Released to @" + o.maker + "."); }); }
          if (a === "changes") { var n = prompt("What should the maker change or show?"); if (n) { C.act(o, "changes", u, { note: n }); finish("Change request sent."); } return; }
          if (a === "cancel") { if (confirm("Cancel this order?")) { C.act(o, "cancel", u); finish("Order cancelled."); } return; }
          C.act(o, a, u); finish("Done.");
        }).catch(function (e) { b.disabled = false; toast(e.message); });
      };
    });
    var f = $main.querySelector("[data-proof]");
    if (f) f.onsubmit = function (e) {
      e.preventDefault();
      var file = document.getElementById("pf").files[0], note = document.getElementById("pn").value;
      (file ? readPhoto(file) : Promise.resolve({})).then(function (ph) {
        C.act(o, "proof", me(), { photo: ph.photo, hash: ph.hash, note: note }); finish("Proof posted. The buyer has been asked to review.");
      }).catch(function (x) { toast(x.message); });
    };
  }
  function finish(m) { save(); render(); toast(m); }

  function makerView(name) {
    var r = C.reputation(name, state.orders);
    var h = '<p class="small"><a href="#/">← Orders</a></p><h1>@' + esc(name) + "</h1><p class=\"muted\">Proof-backed track record. Every number below comes from stages a buyer paid for and approved, not from star ratings.</p>" +
      '<div class="grid"><div class="card"><div class="stat">' + r.provenStages + '</div><div class="muted small">stages proven and released</div></div>' +
      '<div class="card"><div class="stat">' + r.completedOrders + "/" + r.orders + '</div><div class="muted small">orders completed</div></div>' +
      '<div class="card"><div class="stat">' + pi(r.releasedPi) + '</div><div class="muted small">paid out after approval</div></div>' +
      '<div class="card"><div class="stat">' + (r.firstTimeApproval == null ? "—" : r.firstTimeApproval + "%") + '</div><div class="muted small">approved without changes</div></div></div><h2>Work log</h2>';
    state.orders.filter(function (o) { return o.maker === name; }).forEach(function (o) {
      o.stages.filter(function (s) { return s.status === "released" && s.proof; }).forEach(function (s) {
        h += '<div class="card"><strong>' + esc(o.title) + "</strong> · " + esc(s.name) + '<p class="small">' + esc(s.proof.note) + "</p>" + (s.proof.photo ? '<img src="' + s.proof.photo + '" alt="" style="max-width:100%;border-radius:10px">' : "") + "</div>";
      });
    });
    return h;
  }

  function how() {
    return "<h1>How MakerTrail works</h1><ol class=\"steps\">" +
      "<li><strong>Plan.</strong> The maker writes what will be made, the total price in Pi, and 2–6 stages, each with the proof they will show.</li>" +
      "<li><strong>Accept.</strong> The buyer reviews and accepts. Nothing is paid yet.</li>" +
      "<li><strong>Fund one stage.</strong> The buyer pays only the current stage with Pi. The Pi is held by the app, not sent to the maker yet.</li>" +
      "<li><strong>Prove.</strong> The maker does the work and posts a photo and a note. The photo gets a SHA-256 fingerprint.</li>" +
      "<li><strong>Release.</strong> The buyer approves and the stage is paid out to the maker (minus a " + (C.FEE_RATE * 100) + "% fee), or asks for changes. If the buyer is silent for " + C.AUTO_RELEASE_DAYS + " days, it auto-releases, so makers are never held hostage.</li>" +
      "<li><strong>Reputation.</strong> Each released stage adds to the maker's public, proof-backed work log.</li></ol>" +
      '<div class="card"><strong>Why stages?</strong><p class="muted">Custom work usually means a 50% deposit and blind trust. Buyers fear the maker disappears; makers fear the buyer ghosts after materials are bought. Smaller, proven steps cut both risks, and both sides sign in with their Pi accounts, so every order is tied to a real Pioneer identity.</p></div>' +
      '<div class="card"><strong>Who is it for?</strong><p class="muted">Carpenters and furniture makers, tailors, bakers, printers, phone and motorbike repair shops, renovation crews, illustrators: anyone who makes to order.</p></div>';
  }

  function render() {
    var hash = location.hash.replace(/^#/, "") || "/", parts = hash.split("/");
    var u = me(); document.getElementById("authBtn").textContent = u ? "@" + u : "Sign in";
    var b = document.getElementById("modeBanner");
    if (!IN_PI) { b.hidden = false; b.textContent = "Demo mode: you are outside Pi Browser, so sign-in and payments are simulated and data stays on this device. Use \"Sign in\" to switch between demo_buyer and demo_maker."; }
    else if (!cfg.piConfigured) { b.hidden = false; b.textContent = "Pi Browser detected, but this deployment has no Pi API key yet. Payments will fail until the app is registered in the Developer Console."; }
    else b.hidden = true;
    if (parts[1] === "new") { $main.innerHTML = newOrder(); bindNew(); }
    else if (parts[1] === "o") { $main.innerHTML = orderView(parts[2]); bindOrder(parts[2]); }
    else if (parts[1] === "m") { $main.innerHTML = makerView(decodeURIComponent(parts[2] || "")); }
    else if (parts[1] === "how") { $main.innerHTML = how(); }
    else $main.innerHTML = home();
    $main.focus({ preventScroll: true });
  }

  document.getElementById("authBtn").onclick = signIn;
  window.addEventListener("hashchange", function () { render(); window.scrollTo(0, 0); });
  function loadSdk() {
    // The Pi SDK is only loaded inside Pi Browser, so normal browsers and PiNet visitors get a clean read-only app.
    if (!IN_PI) return Promise.resolve();
    return new Promise(function (ok) { var s = document.createElement("script"); s.src = "https://sdk.minepi.com/pi-sdk.js"; s.onload = ok; s.onerror = ok; document.head.appendChild(s); });
  }
  Promise.all([api("/api/config").then(function (c) { cfg = c; }).catch(function () {}), loadSdk()]).then(function () {
    if (window.Pi) { try { window.Pi.init({ version: "2.0", sandbox: !!cfg.sandbox }); } catch (e) {} }
    render();
  });
  render(); // PiNet-friendly: content renders without calling Pi.authenticate on load
})();
