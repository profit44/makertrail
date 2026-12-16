const { json, configured } = require("./_pi");
const S = require("./_store");
module.exports = (req, res) => json(res, 200, { piConfigured: configured(), payoutConfigured: !!(process.env.PI_API_KEY && process.env.PI_WALLET_PRIVATE_SEED), sandbox: process.env.PI_SANDBOX !== "false", sharedStore: S.available(), demoUsers: !configured() || process.env.ALLOW_DEMO_USERS === "true" });
