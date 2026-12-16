# MakerTrail

**Custom work, paid in stages, proven in photos.** A Pi app for made-to-order jobs (furniture, tailoring, cakes, printing, repairs, renovation) where the buyer pays each stage in Pi up front, the app holds it, and it is released to the maker only after the buyer approves photo proof.

Built for the **Pi Next Hackathon** (Pi Network, final deadline 5 Jan 2027 11:59 PM PT).

- Live demo (demo mode in any browser): https://makertrail.vercel.app
- Try it as the buyer: https://makertrail.vercel.app/?as=demo_buyer#/o/demo-teak
- Try it as the maker: https://makertrail.vercel.app/?as=demo_maker#/o/demo-teak

## The problem

Custom work runs on a 50% deposit and blind trust. Buyers fear the maker disappears with the deposit; makers fear the buyer ghosts after materials are bought. Pi already has many merchants selling ready goods, but no flow built for the long, multi-step reality of *made-to-order* work. The founder is a custom furniture maker in Central Java who lives this problem every week.

## How it works

1. **Plan** – the maker writes the job, the total price in Pi, and 2–6 stages, each with the proof they will show.
2. **Accept** – the buyer accepts the plan. Nothing is paid yet.
3. **Fund one stage** – the buyer pays only the current stage (Pi U2A payment). The Pi is held by the app.
4. **Prove** – the maker posts a photo and a note; the photo gets a SHA-256 fingerprint.
5. **Release** – the buyer approves (Pi A2U payout to the maker, minus a proposed 1% fee, with the proof fingerprint in the payment metadata) or asks for changes. If the buyer is silent for 7 days the stage auto-releases, so makers are never held hostage.
6. **Reputation** – every released stage becomes part of the maker's public, proof-backed work log (stages proven, orders completed, approval without changes), instead of star ratings.

Order pages are a public, read-only **build log**: anyone can open the link without signing in (PiNet-friendly), and only the buyer and maker can act.

## Pi integration

| Feature | Where | Status |
|---|---|---|
| Pi Authentication (`Pi.authenticate(['username','payments'])`), verified server-side via `GET /v2/me` | `app.js`, `api/pi/me.js` | Code complete; needs a registered app |
| U2A stage payment (`Pi.createPayment` → server approve → server complete) | `app.js`, `api/pi/approve.js`, `api/pi/complete.js` | Code complete; needs `PI_API_KEY` |
| Incomplete-payment recovery (`onIncompletePaymentFound`) | `app.js` | Code complete |
| A2U payout to maker on release (`pi-backend` SDK) | `api/pi/payout.js` | Code complete; needs `PI_API_KEY` + app wallet seed |
| PiNet: no `Pi.authenticate` on load; SDK loaded only inside Pi Browser | `app.js` | Done |
| Pi-only pricing, Pi-only login, no external redirects, minimal data | whole app | Done |

Outside Pi Browser the app runs in a clearly labelled **demo mode**: sign-in and payments are simulated and data is kept in localStorage.

### Not done yet (honest list)

- **App registration** in the Pi Developer Web Console (needs the owner's Pi account), then setting `PI_API_KEY`, `PI_WALLET_PRIVATE_SEED`, `PI_SANDBOX` in Vercel and replacing `validation-key.txt`.
- ~~Shared database~~ Done: orders live in a private Vercel Blob store (`api/_store.js`, `api/orders.js`); all writes run the state machine on the server with role checks and optimistic concurrency.
- ~~Photo storage~~ Done: proof photos are stored as JPEGs in the private Blob store and served via `/api/photo`; the server computes the SHA-256 fingerprint.
- **Disputes** beyond "request changes" and mutual cancel (e.g. community arbitrators) are future work.
- No real Pi transaction has been made with this app yet.

## Run locally

```bash
npm test                                          # core state-machine tests
MT_LOCAL_STORE=/tmp/mtstore node test/dev-server.mjs   # local server with API, http://localhost:8793
node test/api.test.mjs http://localhost:8793           # API + role checks
node test/e2e.mjs http://localhost:8793 /tmp/mt-e2e     # two-device browser flow (headless Chrome)
```

Environment variables (Vercel): `PI_API_KEY`, `PI_WALLET_PRIVATE_SEED`, `PI_SANDBOX` (`true` for Testnet, default).

## Files

- `core.js` – order/stage state machine, fees, auto-release, reputation (pure, tested in `test/flow.test.mjs`)
- `app.js` – UI and Pi SDK layer
- `api/` – Vercel serverless functions: shared order store (`orders.js`), photos (`photo.js`), Blob helper (`_store.js`), Pi Platform API (`pi/`)
- `test/` – core, API and two-device browser tests
- `privacy.html`, `terms.html`

## License

MIT
