// Retired: maker payouts are now executed inside POST /api/orders (op "act", action "release"),
// which verifies the caller is the buyer and uses the stored stage amount. A client-callable
// payout endpoint that trusted client-supplied amounts would let anyone drain the app wallet.
const { json } = require("../_pi");
module.exports = (req, res) => json(res, 410, { error: "Use POST /api/orders with action 'release'." });
