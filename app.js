/* MakerTrail UI. Orders live in a shared server store, so buyer and maker on different devices see the same order.
   Runs in Pi Browser (real Pi SDK) or any browser (clearly labelled demo mode while the app has no Pi API key). */
(function () {
  var C = window.MTCore, KEY = "makertrail.v2";
  var IN_PI = /PiBrowser/i.test(navigator.userAgent);
  var cfg = { piConfigured: false, sandbox: true, sharedStore: true, demoUsers: true };
  var state = load();
  var cache = {};          // id -> order from the server
  var lists = {};          // "user:x" / "maker:x" -> [orders]
  var loadError = null;
  var $main = document.getElementById("main");
  var asParam = new URLSearchParams(location.search).get("as");
  if (!IN_PI && asParam) { state.demoUser = asParam.toLowerCase(); }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pi(n) { return Number(n).toLocaleString("en-US", { maximumFractionDigits: 7 }) + " π"; }
  function day(t) { return t ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "—"; }
  function toast(m) { var t = document.getElementById("toast"); t.textContent = m; t.classList.add("on"); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("on"); }, 3600); }
  function save() { try { localStorage.setItem(KEY, JSON.stringify({ user: state.user, demoUser: state.demoUser, accessToken: state.accessToken })); } catch (e) {} }
  function load() {
    try { var s = JSON.parse(localStorage.getItem(KEY)); if (s) return { user: s.user || null, demoUser: s.demoUser || null, accessToken: s.accessToken || null }; } catch (e) {}
    return { user: null, demoUser: null, accessToken: null };
  }
  function me() { return state.user ? state.user.username : (!IN_PI && cfg.demoUsers ? state.demoUser : null); }
  function auth() { return state.user && state.accessToken ? { accessToken: state.accessToken } : { demoUser: me() }; }

  // ---------- API ----------
  function api(path, body) {
    return fetch(path, { method: body ? "POST" : "GET", headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) { var e = new Error(j.error || ("HTTP " + r.status)); e.status = r.status; throw e; } return j; }); });
  }
  function remember(o) { if (o && o.id) cache[o.id] = o; return o; }
  function fetchOrder(id) {
    return api("/api/orders?id=" + encodeURIComponent(id)).then(function (j) { loadError = null; return remember(j.order); })
      .catch(function (e) { if (e.status === 404) { delete cache[id]; return null; } loadError = e.message; return cache[id] || null; });
  }
  function fetchList(kind, name) {
    return api("/api/orders?" + kind + "=" + encodeURIComponent(name)).then(function (j) { loadError = null; j.orders.forEach(remember); lists[kind + ":" + name] = j.orders; return j.orders; })
      .catch(function (e) { loadError = e.message; return lists[kind + ":" + name] || []; });
  }
  function post(b) { var a = auth(); for (var k in a) b[k] = a[k]; return api("/api/orders", b).then(function (j) { return remember(j.order); }); }

  // ---------- Pi layer ----------
  function onIncompletePaymentFound(p) {
    var txid = p && p.transaction && p.transaction.txid;
    if (txid) api("/api/pi/complete", { paymentId: p.identifier, txid: txid }).catch(function () {});
  }
  function signIn() {
    if (!IN_PI || !window.Pi) {
      if (!cfg.demoUsers) { toast("Open MakerTrail in Pi Browser and sign in with Pi."); return Promise.resolve(); }
      var u = prompt("Demo mode (outside Pi Browser). Act as which test user?\nType demo_buyer or demo_maker, or any name.", me() || "demo_buyer");
      if (u) { state.demoUser = u.trim().replace(/^@/, "").toLowerCase(); state.user = null; save(); refresh(true); toast("Demo: acting as @" + state.demoUser); }
      return Promise.resolve();
    }
    return window.Pi.authenticate(["username", "payments"], onIncompletePaymentFound).then(function (auth) {
      return api("/api/pi/me", { accessToken: auth.accessToken }).then(function (v) {
        state.user = { username: String(v.username).toLowerCase(), uid: v.uid }; state.accessToken = auth.accessToken; save(); refresh(true); toast("Signed in as @" + v.username);
      });
    }).catch(function (e) { toast("Sign-in failed: " + e.message); });
  }
  function requireUser() { return me() ? Promise.resolve(me()) : signIn().then(function () { if (!me()) throw new Error("Sign in first."); return me(); }); }

  function payStage(order, st) {
    var memo = "MakerTrail: " + order.title.slice(0, 40) + " / " + st.name.slice(0, 30);
    var meta = { orderId: order.id, stage: order.stages.indexOf(st) };
    if (!IN_PI || !cfg.piConfigured) return Promise.resolve({ paymentId: null });
    return new Promise(function (resolve, reject) {
      window.Pi.createPayment({ amount: st.amount, memo: memo, metadata: meta }, {
        onReadyForServerApproval: function (id) { api("/api/pi/approve", { paymentId: id }).catch(reject); },
        onReadyForServerCompletion: function (id, txid) { api("/api/pi/complete", { paymentId: id, txid: txid }).then(function () { resolve({ paymentId: id, txid: txid }); }, reject); },
        onCancel: function () { reject(new Error("Payment cancelled")); },
        onError: function (e) { reject(e instanceof Error ? e : new Error("Payment error")); }
      });
    });
  }

  // ---------- photo proof ----------
  function readPhoto(file) {
    return new Promise(function (res, rej) {
      var img = new Image(), url = URL.createObjectURL(file);
      img.onload = function () {
        var s = Math.min(1, 1000 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
        res(c.toDataURL("image/jpeg", 0.75));
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error("Could not read that image")); };
      img.src = url;
    });
  }

  // ---------- views ----------
  var LABEL = { open: "Waiting for funding", held: "Funded · Pi held", proof: "Proof posted · review", changes: "Changes requested", released: "Released to maker" };
  function pill(s) { return '<span class="pill s-' + s + '">' + LABEL[s] + "</span>"; }
  function bar(o) { var p = C.progress(o); return '<div class="progress" role="progressbar" aria-valuenow="' + p.pct + '" aria-valuemin="0" aria-valuemax="100" aria-label="' + p.pct + '% released"><span style="width:' + p.pct + '%"></span></div>'; }
  function loading() { return '<p class="muted" role="status">Loading…</p>'; }
  function errorBox() { return loadError ? '<div class="card" role="alert">Could not reach the shared order store: ' + esc(loadError) + "</div>" : ""; }

  function orderCard(o) {
    var i = C.currentStageIndex(o), st = o.stages[i], p = C.progress(o);
    return '<a class="card" style="display:block;color:inherit;text-decoration:none" href="#/o/' + esc(o.id) + '"><div class="row spread"><strong>' + esc(o.title) + "</strong>" +
      (o.cancelled ? '<span class="pill s-changes">Cancelled</span>' : o.completedAt ? '<span class="pill s-released">Completed</span>' : pill(st.status)) + "</div>" +
      '<p class="muted small">@' + esc(o.maker) + " for @" + esc(o.buyer) + " · " + pi(o.totalPi) + " · " + p.stagesDone + "/" + p.stagesTotal + " stages released</p>" + bar(o) + "</a>";
  }

  function home() {
    var u = me();
    var h = '<section class="hero"><h1>Custom work, paid in stages, proven in photos.</h1>' +
      '<p class="muted">Order a table, a kebaya, a wedding cake or a roof repair from a fellow Pioneer, both signed in with Pi. The price is split into stages. Each stage is paid in Pi up front, held, and released to the maker only when you approve the photo proof.</p>' +
      '<div class="row"><a class="btn" href="#/new">Start a custom order</a><a class="btn ghost" href="#/how">How it works</a></div></section>' + errorBox();
    if (u) {
      var mine = lists["user:" + u];
      h += "<h2>Your orders</h2>";
      if (!mine) return h + loading();
      if (!mine.length) h += '<p class="muted">No orders yet. A maker or a buyer can start one.</p>';
      mine.slice().reverse().forEach(function (o) { h += orderCard(o); });
    }
    var ex = cache["demo-teak"];
    if (!u || !ex || (ex.maker !== u && ex.buyer !== u)) {
      h += "<h2>Example order</h2>" + (ex ? orderCard(ex) : loading());
    }
    return h;
  }

  function newOrder() {
    var u = me() || "";
    return '<h1>New custom order</h1><p class="muted">Usually the maker writes the plan and sends the link to the buyer, who accepts it before paying anything.</p>' +
      '<form id="newForm" class="card"><label for="f-title">What is being made?</label><input id="f-title" required minlength="3" maxlength="120" placeholder="e.g. Teak wardrobe, 2 doors">' +
      '<label for="f-details">Specs (size, material, colour)</label><textarea id="f-details" maxlength="1000" placeholder="200×60×180 cm, mahogany, dark walnut stain"></textarea>' +
      '<div class="grid"><div><label for="f-maker">Maker Pi username</label><input id="f-maker" required value="' + esc(u) + '"></div>' +
      '<div><label for="f-buyer">Buyer Pi username</label><input id="f-buyer" required></div>' +
      '<div><label for="f-total">Total price (π)</label><input id="f-total" type="number" min="0.1" step="0.0000001" required></div>' +
      '<div><label for="f-due">Target date</label><input id="f-due" type="date"></div></div>' +
      '<h2>Stages</h2><p class="muted small">Percentages must add up to 100. Each stage is paid before work on it starts and released after photo proof.</p><div id="stages"></div>' +
      '<div class="row"><button type="button" class="btn ghost small" id="addStage">+ Add stage</button><span id="pctSum" class="muted small" aria-live="polite"></span></div>' +
      '<p class="muted small">Proposed platform fee: ' + (C.FEE_RATE * 100) + "% of each released stage. If the buyer does not respond to proof for " + C.AUTO_RELEASE_DAYS + ' days, the stage auto-releases.</p>' +
      '<button class="btn" type="submit">Create order link</button></form>';
  }
  var TEMPLATE = [["Deposit: materials", 30, "Show the purchased materials."], ["Main work done", 40, "Show the assembled piece with measurements."], ["Finish and handover", 30, "Final photo at delivery or pickup."]];
  function stageRow(s) {
    return '<div class="card stage-row"><div class="grid"><div><label>Stage name</label><input class="s-name" maxlength="80" required value="' + esc(s[0]) + '"></div>' +
      '<div><label>Percent</label><input class="s-pct" type="number" min="1" max="100" required value="' + s[1] + '"></div></div>' +
      '<label>Proof the maker will show</label><input class="s-desc" maxlength="200" value="' + esc(s[2]) + '"><button type="button" class="btn ghost small s-del" style="margin-top:8px">Remove</button></div>';
  }
  function bindNew() {
    var box = document.getElementById("stages");
    box.innerHTML = TEMPLATE.map(stageRow).join("");
    function sum() { var t = 0; box.querySelectorAll(".s-pct").forEach(function (i) { t += Number(i.value) || 0; }); document.getElementById("pctSum").textContent = "Total: " + t + "%"; }
    box.addEventListener("input", sum); sum();
    box.addEventListener("click", function (e) { if (e.target.classList.contains("s-del")) { e.target.closest(".stage-row").remove(); sum(); } });
    document.getElementById("addStage").onclick = function () { if (box.children.length >= 6) return toast("At most 6 stages."); box.insertAdjacentHTML("beforeend", stageRow(["", 10, ""])); sum(); };
    document.getElementById("newForm").onsubmit = function (e) {
      e.preventDefault();
      var btn = e.target.querySelector('button[type="submit"]');
      requireUser().then(function () {
        var stages = Array.from(box.querySelectorAll(".stage-row")).map(function (r) { return { name: r.querySelector(".s-name").value, pct: r.querySelector(".s-pct").value, desc: r.querySelector(".s-desc").value }; });
        var draft = { title: val("f-title"), details: val("f-details"), maker: val("f-maker").replace(/^@/, "").trim().toLowerCase(), buyer: val("f-buyer").replace(/^@/, "").trim().toLowerCase(), totalPi: val("f-total"), dueDate: val("f-due"), stages: stages };
        try { C.createOrder(draft); } catch (x) { throw x; }
        btn.disabled = true;
        return post({ op: "create", order: draft }).then(function (o) { location.hash = "#/o/" + o.id; toast("Order created. Share the link with the other side."); },
          function (x) { btn.disabled = false; throw x; });
      }).catch(function (x) { toast(x.message); });
    };
  }
  function val(id) { return document.getElementById(id).value; }

  function orderView(id) {
    var o = cache[id];
    if (!o) return loadError ? "<h1>Order unavailable</h1>" + errorBox() : (fetched[id] ? "<h1>Order not found</h1><p class=\"muted\">Check the link, or ask the maker or buyer to send it again.</p>" : loading());
    var u = me(), role = u === o.maker ? "maker" : u === o.buyer ? "buyer" : "viewer", i = C.currentStageIndex(o), p = C.progress(o);
    var h = '<p class="small"><a href="#/">← Orders</a></p><h1>' + esc(o.title) + "</h1>" +
      '<p class="muted">' + esc(o.details) + "</p>" + errorBox() +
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
      if (s.proof) h += '<div class="proof">' + (s.proof.photo ? '<img src="' + esc(s.proof.photo) + '" alt="Proof photo for stage ' + (k + 1) + ": " + esc(s.name) + '" loading="lazy">' : "") +
        "<p>" + esc(s.proof.note) + '</p><p class="muted small">Posted ' + day(s.proof.at) + (s.proof.hash && s.proof.hash !== "demo" ? " · photo SHA-256 " + esc(s.proof.hash.slice(0, 12)) + "…" : "") + "</p></div>";
      s.log.filter(function (e) { return e.type === "changes"; }).forEach(function (e) { h += '<p class="small">Buyer asked: “' + esc(e.note) + "” <span class=\"muted\">(" + day(e.at) + ")</span></p>"; });
      if (s.status === "released") h += '<p class="small muted">Released ' + day(s.releasedAt) + " · maker received " + pi(s.payout) + " (fee " + pi(s.fee) + ")" + (s.payoutTxid ? " · payout tx " + esc(String(s.payoutTxid).slice(0, 10)) + "…" : "") + "</p>";
      if (s.paymentId && s.status !== "open" && s.txid) h += '<p class="small muted">Stage payment tx ' + esc(String(s.txid).slice(0, 10)) + "…</p>";
      if (cur) {
        if (role === "buyer" && s.status === "open") h += '<button class="btn" data-a="fund">Pay stage ' + (k + 1) + " · " + pi(s.amount) + "</button>";
        if (role === "maker" && (s.status === "held" || s.status === "changes")) h += '<form class="card" data-proof><label for="pf">Proof photo</label><input id="pf" type="file" accept="image/*"><label for="pn">Note to buyer</label><textarea id="pn" maxlength="500" placeholder="What was done, measurements, materials"></textarea><button class="btn" type="submit">Post proof</button></form>';
        if (role === "buyer" && s.status === "proof") h += '<div class="row"><button class="btn" data-a="release">Approve and release ' + pi(s.amount) + '</button><button class="btn ghost" data-a="changes">Request changes</button></div><p class="muted small">Auto-releases ' + C.AUTO_RELEASE_DAYS + " days after proof if you do not respond.</p>";
        if (role === "maker" && s.status === "open") h += '<p class="muted small">Waiting for the buyer to pay this stage. Do not start until it shows “Funded”.</p>';
        if (role === "maker" && s.status === "proof") h += '<p class="muted small">Waiting for the buyer to review your proof.</p>';
        if (role === "buyer" && (s.status === "held" || s.status === "changes")) h += '<p class="muted small">Your Pi is held. The maker posts proof next.</p>';
      }
      h += "</section>";
    });
    if (!o.cancelled && !o.completedAt && role !== "viewer") h += '<button class="btn danger small" data-a="cancel">Cancel order</button>';
    var link = location.origin + location.pathname + "#/o/" + o.id;
    h += '<div class="card"><strong>Share</strong><p class="muted small">Anyone can view this build log without signing in. Only the buyer and maker can act. Updates from the other side appear automatically.</p><input readonly value="' + esc(link) + '" onclick="this.select()" aria-label="Order link"></div>';
    return h;
  }
  function bindOrder(id) {
    var o = cache[id]; if (!o) return;
    $main.querySelectorAll("[data-a]").forEach(function (b) {
      b.onclick = function () {
        var a = b.getAttribute("data-a"), i = C.currentStageIndex(o), st = o.stages[i];
        requireUser().then(function () {
          if (a === "fund") { b.disabled = true; return payStage(o, st).then(function (r) { return post({ op: "act", id: id, action: "fund", paymentId: r.paymentId }); }).then(function () { finish("Stage funded. Pi is held until you approve proof."); }, function (e) { b.disabled = false; throw e; }); }
          if (a === "release") { if (!confirm("Release " + pi(st.amount) + " to @" + o.maker + "? This cannot be undone.")) return; b.disabled = true;
            return post({ op: "act", id: id, action: "release" }).then(function () { finish("Released to @" + o.maker + "."); }, function (e) { b.disabled = false; throw e; }); }
          if (a === "changes") { var n = prompt("What should the maker change or show?"); if (n) return post({ op: "act", id: id, action: "changes", note: n }).then(function () { finish("Change request sent."); }); return; }
          if (a === "cancel") { if (confirm("Cancel this order?")) return post({ op: "act", id: id, action: "cancel" }).then(function () { finish("Order cancelled."); }); return; }
          return post({ op: "act", id: id, action: a }).then(function () { finish(a === "accept" ? "Plan accepted. Pay stage 1 when you are ready." : "Done."); });
        }).catch(function (e) { toast(e.message); refresh(true); });
      };
    });
    var f = $main.querySelector("[data-proof]");
    if (f) f.onsubmit = function (e) {
      e.preventDefault();
      var file = document.getElementById("pf").files[0], note = document.getElementById("pn").value, btn = f.querySelector("button");
      if (!file && !note.trim()) return toast("Add a photo or a note.");
      btn.disabled = true; btn.textContent = "Uploading…";
      requireUser().then(function () { return file ? readPhoto(file) : null; })
        .then(function (photo) { return post({ op: "act", id: id, action: "proof", photo: photo, note: note }); })
        .then(function () { finish("Proof posted. The buyer has been asked to review."); })
        .catch(function (x) { btn.disabled = false; btn.textContent = "Post proof"; toast(x.message); });
    };
  }
  function finish(m) { refresh(true); toast(m); }

  function makerView(name) {
    var list = lists["maker:" + name];
    if (!list) return loading();
    var r = C.reputation(name, list);
    var h = '<p class="small"><a href="#/">← Orders</a></p><h1>@' + esc(name) + "</h1><p class=\"muted\">Proof-backed track record. Every number below comes from stages a buyer paid for and approved, not from star ratings.</p>" + errorBox() +
      '<div class="grid"><div class="card"><div class="stat">' + r.provenStages + '</div><div class="muted small">stages proven and released</div></div>' +
      '<div class="card"><div class="stat">' + r.completedOrders + "/" + r.orders + '</div><div class="muted small">orders completed</div></div>' +
      '<div class="card"><div class="stat">' + pi(r.releasedPi) + '</div><div class="muted small">paid out after approval</div></div>' +
      '<div class="card"><div class="stat">' + (r.firstTimeApproval == null ? "—" : r.firstTimeApproval + "%") + '</div><div class="muted small">approved without changes</div></div></div><h2>Work log</h2>';
    var any = false;
    list.forEach(function (o) {
      o.stages.forEach(function (s) {
        if (s.status === "released" && s.proof) { any = true;
          h += '<div class="card"><a href="#/o/' + esc(o.id) + '"><strong>' + esc(o.title) + "</strong></a> · " + esc(s.name) + '<p class="small">' + esc(s.proof.note) + "</p>" + (s.proof.photo ? '<img src="' + esc(s.proof.photo) + '" alt="Proof photo" loading="lazy" style="max-width:100%;border-radius:10px">' : "") + "</div>";
        }
      });
    });
    if (!any) h += '<p class="muted">No released stages yet.</p>';
    return h;
  }

  function how() {
    return "<h1>How MakerTrail works</h1><ol class=\"steps\">" +
      "<li><strong>Plan.</strong> The maker writes what will be made, the total price in Pi, and 2–6 stages, each with the proof they will show.</li>" +
      "<li><strong>Accept.</strong> The buyer reviews and accepts. Nothing is paid yet.</li>" +
      "<li><strong>Fund one stage.</strong> The buyer pays only the current stage with Pi. The Pi is held by the app, not sent to the maker yet.</li>" +
      "<li><strong>Prove.</strong> The maker does the work and posts a photo and a note. The photo is stored on the server and gets a SHA-256 fingerprint.</li>" +
      "<li><strong>Release.</strong> The buyer approves and the stage is paid out to the maker (minus a " + (C.FEE_RATE * 100) + "% fee), or asks for changes. If the buyer is silent for " + C.AUTO_RELEASE_DAYS + " days, it auto-releases, so makers are never held hostage.</li>" +
      "<li><strong>Reputation.</strong> Each released stage adds to the maker's public, proof-backed work log.</li></ol>" +
      '<div class="card"><strong>Why stages?</strong><p class="muted">Custom work usually means a 50% deposit and blind trust. Buyers fear the maker disappears; makers fear the buyer ghosts after materials are bought. Smaller, proven steps cut both risks, and both sides sign in with their Pi accounts, so every order is tied to a real Pioneer identity.</p></div>' +
      '<div class="card"><strong>Who is it for?</strong><p class="muted">Carpenters and furniture makers, tailors, bakers, printers, phone and motorbike repair shops, renovation crews, illustrators: anyone who makes to order.</p></div>';
  }

  // ---------- rendering + live sync ----------
  var fetched = {}, lastSig = "", route = "";
  function busy() { var a = document.activeElement; return a && $main.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }
  function signature() { var p = route.split("/"); var o = p[1] === "o" ? cache[p[2]] : null; return JSON.stringify([route, me(), o ? [o.version, o.updatedAt, o.stages.map(function (s) { return s.status; })] : null, lists, Object.keys(cache).length, loadError]); }

  function paint() {
    var parts = route.split("/");
    var u = me(); document.getElementById("authBtn").textContent = u ? "@" + u : "Sign in";
    var b = document.getElementById("modeBanner");
    if (!IN_PI) { b.hidden = false; b.textContent = cfg.demoUsers ? "Demo mode: you are outside Pi Browser, so sign-in and payments are simulated. Orders are saved on the shared server, so the other side sees them on their own device. Use \"Sign in\" to switch between demo_buyer and demo_maker." : "Viewing outside Pi Browser. You can browse public build logs; open MakerTrail in Pi Browser to sign in and act."; }
    else if (!cfg.piConfigured) { b.hidden = false; b.textContent = "Pi Browser detected, but this deployment has no Pi API key yet. Payments will fail until the app is registered in the Developer Console."; }
    else b.hidden = true;
    if (parts[1] === "new") { if (route !== paint.route) { $main.innerHTML = newOrder(); bindNew(); } }
    else if (parts[1] === "o") { $main.innerHTML = orderView(parts[2]); bindOrder(parts[2]); }
    else if (parts[1] === "m") { $main.innerHTML = makerView(decodeURIComponent(parts[2] || "").toLowerCase()); }
    else if (parts[1] === "how") { if (route !== paint.route) $main.innerHTML = how(); }
    else $main.innerHTML = home();
    paint.route = route;
    lastSig = signature();
  }

  function refresh(force) {
    route = location.hash.replace(/^#/, "") || "/";
    var parts = route.split("/"), u = me(), jobs = [];
    if (parts[1] === "o" && parts[2]) { var id = parts[2]; jobs.push(fetchOrder(id).then(function (o) { fetched[id] = true; if (o && state.user && o.maker === state.user.username && o.makerUid !== state.user.uid) return post({ op: "seen", id: id }).catch(function () {}); })); }
    else if (parts[1] === "m" && parts[2]) jobs.push(fetchList("maker", decodeURIComponent(parts[2]).toLowerCase()));
    else if (!parts[1]) { jobs.push(fetchOrder("demo-teak")); if (u) jobs.push(fetchList("user", u)); }
    return Promise.all(jobs).then(function () {
      if (!force && busy()) return;            // don't wipe a half-filled form
      if (force || signature() !== lastSig) paint();
    });
  }

  document.getElementById("authBtn").onclick = signIn;
  window.addEventListener("hashchange", function () { paint.route = null; refresh(true); window.scrollTo(0, 0); });
  setInterval(function () { if (!document.hidden) refresh(false); }, 5000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(false); });
  function loadSdk() {
    // The Pi SDK is only loaded inside Pi Browser, so normal browsers and PiNet visitors get a clean read-only app.
    if (!IN_PI) return Promise.resolve();
    return new Promise(function (ok) { var s = document.createElement("script"); s.src = "https://sdk.minepi.com/pi-sdk.js"; s.onload = ok; s.onerror = ok; document.head.appendChild(s); });
  }
  Promise.all([api("/api/config").then(function (c) { cfg = c; }).catch(function () {}), loadSdk()]).then(function () {
    if (window.Pi) { try { window.Pi.init({ version: "2.0", sandbox: !!cfg.sandbox }); } catch (e) {} }
    refresh(true);
  });
  refresh(true); // PiNet-friendly: content renders without calling Pi.authenticate on load
})();
