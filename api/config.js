const { json, configured } = require("./_pi");
module.exports = (req, res) => json(res, 200, { piConfigured: configured(), payoutConfigured: !!(process.env.PI_API_KEY && process.env.PI_WALLET_PRIVATE_SEED), sandbox: process.env.PI_SANDBOX !== "false" });
