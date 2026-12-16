module.exports = (req, res) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ ok: true, app: "makertrail", time: new Date().toISOString() })); };
