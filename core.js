/* MakerTrail core: pure order/stage logic (shared by browser + tests). */
(function (root) {
  var FEE_RATE = 0.01;          // proposed platform fee per released stage
  var AUTO_RELEASE_DAYS = 7;    // buyer silence after proof => auto release
  var DAY = 86400000;
  function r7(n) { return Math.round(n * 1e7) / 1e7; } // Pi has 7 decimals
  function uid() { return Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4); }
  function err(m) { var e = new Error(m); e.userFacing = true; throw e; }

  function createOrder(o, now) {
    now = now || Date.now();
    if (!o.title || o.title.trim().length < 3) err("Give the order a title.");
    if (!o.maker || !o.buyer) err("Maker and buyer Pi usernames are required.");
    if (o.maker === o.buyer) err("Maker and buyer must be different people.");
    var total = Number(o.totalPi);
    if (!(total >= 0.1)) err("Total must be at least 0.1 Pi.");
    var stages = (o.stages || []).filter(function (s) { return s && s.name; });
    if (stages.length < 2 || stages.length > 6) err("Use 2 to 6 stages.");
    var pctSum = stages.reduce(function (a, s) { return a + Number(s.pct); }, 0);
    if (Math.abs(pctSum - 100) > 0.001) err("Stage percentages must add up to 100 (now " + pctSum + ").");
    var acc = 0;
    var out = stages.map(function (s, i) {
      var amt = i === stages.length - 1 ? r7(total - acc) : r7(total * Number(s.pct) / 100);
      acc = r7(acc + amt);
      if (amt < 0.01) err("Each stage must be at least 0.01 Pi.");
      return { name: s.name.trim(), desc: (s.desc || "").trim(), pct: Number(s.pct), amount: amt, status: "open", log: [] };
    });
    return { id: uid(), title: o.title.trim(), details: (o.details || "").trim(), maker: o.maker, buyer: o.buyer,
      totalPi: r7(total), dueDate: o.dueDate || null, createdAt: now, accepted: false, cancelled: false, stages: out };
  }

  function currentStageIndex(order) {
    for (var i = 0; i < order.stages.length; i++) if (order.stages[i].status !== "released") return i;
    return -1;
  }
  function log(stage, type, by, now, extra) { var e = { type: type, by: by, at: now }; for (var k in extra || {}) e[k] = extra[k]; stage.log.push(e); }
  function need(cond, m) { if (!cond) err(m); }

  function act(order, action, who, p, now) {
    now = now || Date.now(); p = p || {};
    need(!order.cancelled, "This order was cancelled.");
    var isMaker = who === order.maker, isBuyer = who === order.buyer;
    var i = currentStageIndex(order), st = order.stages[i];
    switch (action) {
      case "accept":
        need(isBuyer, "Only the buyer can accept the plan."); need(!order.accepted, "Already accepted.");
        order.accepted = true; order.acceptedAt = now; break;
      case "fund":
        need(isBuyer, "Only the buyer funds stages."); need(order.accepted, "Accept the plan first.");
        need(st && st.status === "open", "The current stage is not waiting for funding.");
        need(p.paymentId, "Missing Pi payment id.");
        st.status = "held"; st.paymentId = p.paymentId; st.txid = p.txid || null; st.fundedAt = now;
        log(st, "funded", who, now, { paymentId: p.paymentId, txid: p.txid || null }); break;
      case "proof":
        need(isMaker, "Only the maker posts proof.");
        need(st && (st.status === "held" || st.status === "changes"), "Proof can be posted after the stage is funded.");
        need(p.photo || p.note, "Add a photo or a note.");
        st.status = "proof"; st.proof = { photo: p.photo || null, note: p.note || "", hash: p.hash || null, at: now };
        log(st, "proof", who, now, { hash: p.hash || null }); break;
      case "changes":
        need(isBuyer, "Only the buyer can request changes."); need(st && st.status === "proof", "Nothing to review.");
        need(p.note && p.note.trim(), "Say what should change.");
        st.status = "changes"; log(st, "changes", who, now, { note: p.note.trim() }); break;
      case "release":
        need(isBuyer || p.auto, "Only the buyer releases a stage.");
        need(st && st.status === "proof", "Stage has no proof to approve.");
        var fee = r7(st.amount * FEE_RATE);
        st.status = "released"; st.releasedAt = now; st.fee = fee; st.payout = r7(st.amount - fee); st.payoutId = p.payoutId || null;
        log(st, p.auto ? "auto-released" : "released", p.auto ? "system" : who, now, { payout: st.payout, proofHash: st.proof && st.proof.hash });
        if (currentStageIndex(order) === -1) order.completedAt = now; break;
      case "cancel":
        need(isBuyer || isMaker, "Not your order.");
        need(!order.stages.some(function (s) { return s.status === "held" || s.status === "proof" || s.status === "changes"; }),
          "A funded stage is in progress. Finish it or agree a refund first.");
        order.cancelled = true; order.cancelledAt = now; order.cancelledBy = who; break;
      default: err("Unknown action " + action);
    }
    return order;
  }

  function autoReleaseDue(order, now) {
    var i = currentStageIndex(order), st = order.stages[i];
    return !!(st && st.status === "proof" && now - st.proof.at >= AUTO_RELEASE_DAYS * DAY);
  }

  function progress(order) {
    var rel = order.stages.filter(function (s) { return s.status === "released"; });
    return { releasedPi: r7(rel.reduce(function (a, s) { return a + s.amount; }, 0)), stagesDone: rel.length, stagesTotal: order.stages.length,
      pct: Math.round(rel.reduce(function (a, s) { return a + s.pct; }, 0)) };
  }

  function reputation(maker, orders) {
    var mine = orders.filter(function (o) { return o.maker === maker; });
    var stages = [], changes = 0, approvals = [];
    mine.forEach(function (o) { o.stages.forEach(function (s) {
      if (s.status === "released") { stages.push(s); if (s.proof) approvals.push((s.releasedAt - s.proof.at) / DAY); }
      s.log.forEach(function (e) { if (e.type === "changes") changes++; });
    }); });
    var completed = mine.filter(function (o) { return o.completedAt; }).length;
    return { maker: maker, orders: mine.length, completedOrders: completed, provenStages: stages.length,
      releasedPi: r7(stages.reduce(function (a, s) { return a + s.amount; }, 0)), changeRequests: changes,
      firstTimeApproval: stages.length ? Math.round(100 * Math.max(0, stages.length - changes) / stages.length) : null,
      avgApprovalDays: approvals.length ? Math.round(10 * approvals.reduce(function (a, b) { return a + b; }, 0) / approvals.length) / 10 : null };
  }

  root.MTCore = { createOrder: createOrder, act: act, currentStageIndex: currentStageIndex, autoReleaseDue: autoReleaseDue,
    progress: progress, reputation: reputation, FEE_RATE: FEE_RATE, AUTO_RELEASE_DAYS: AUTO_RELEASE_DAYS, r7: r7 };
})(typeof window !== "undefined" ? window : globalThis);
