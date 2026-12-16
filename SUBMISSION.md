# Pi Next submission pack: MakerTrail

Deadline: Tue 5 Jan 2027 11:59 PM PT = Wed 6 Jan 2027 14:59 WIB. Submit in the Developer Web Console (one team member submits).

## Fields (ready to paste)

- **App name (English):** MakerTrail
- **Tagline:** Custom work, paid in stages, proven in photos.
- **Category:** Commerce / Marketplace tools (pick the closest option in the console)
- **Short description:** MakerTrail lets Pioneers order made-to-order work (furniture, tailoring, cakes, printing, repairs) as staged Pi payments. Each stage is paid up front, held, and released to the maker only after the buyer approves photo proof.
- **Full description:**
  Custom work runs on a 50% deposit and blind trust: buyers fear the maker disappears, makers fear the buyer ghosts after buying materials. MakerTrail splits every custom order into 2–6 stages. The maker writes the plan and the proof they will show for each stage; the buyer accepts, then pays only the current stage in Pi. The app holds that Pi until the maker posts a photo and note, and the buyer either releases it or asks for changes. If the buyer stays silent for 7 days, the stage auto-releases, so makers are protected too. Every released stage builds the maker's public, proof-backed work log instead of star ratings. Order pages are shareable read-only build logs that anyone can view through PiNet; only the buyer and maker, signed in with Pi, can act. Pi is the only login and the only currency.
- **Who it is for:** small makers and service crews who work to order (carpenters, tailors, bakers, printers, repair shops, renovators, illustrators) and the Pioneers who hire them.
- **How Pi is used:** Pi Authentication (verified server-side); U2A Pi payment per stage with server approve/complete; A2U payout to the maker on release, with the proof photo's SHA-256 fingerprint in the payment metadata; PiNet-friendly read-only order pages.
- **App URL:** https://makertrail.vercel.app
- **Source code:** https://github.com/profit44/makertrail
- **Privacy policy:** https://makertrail.vercel.app/privacy.html
- **Terms:** https://makertrail.vercel.app/terms.html
- **Logo:** `logo.svg` (own design, no Pi logo or Pi colours)
- **Preview images:** `docs/preview/home.png`, `order-buyer.png`, `order-maker.png`, `new.png`, `maker.png`, `how.png`
- **Demo video link:** NOT UPLOADED YET. The video is ready at `video/makertrail-demo.mp4` in this repo (2:23, 1280x720, screen recording of the live app on two devices with captions, no AI generation). It still has to be uploaded publicly to YouTube, which needs the user's approval and account.
- **Team members:** Bambang Bayu Aji (solo), Pi username: (fill in)

## Demo video script (≤3 min)

1. 0:00–0:20 Problem: "I'm a custom furniture maker. Every order starts with a 50% deposit and trust. Both sides take a risk."
2. 0:20–0:40 What MakerTrail is: staged Pi payments with photo proof.
3. 0:40–1:30 Maker creates a teak table order with 3 stages and shares the link; buyer opens it, accepts, pays stage 1 with Pi (Pi payment dialog).
4. 1:30–2:10 Maker posts the timber photo; buyer requests a change, then approves and releases; maker sees the payout.
5. 2:10–2:35 Public build log and the maker's proof-backed work log; open the order link via PiNet in a normal browser.
6. 2:35–3:00 Who it's for, the 1% fee model, and why it fits Pi: real identities, Pi-only payments, real-world utility.

## Notes on the current build (16 Dec 2026)

- Orders and proof photos are stored on a shared server (private Vercel Blob store), so buyer and maker on different phones see the same order, updated live every 5 seconds.
- The recording runs in demo mode (outside Pi Browser): sign-in and Pi payments are simulated, and the demo banner says so. Real Pi sign-in and payments need the app registered in the Developer Web Console.
- The proof photos in the video are simple illustrations made for the demo.
