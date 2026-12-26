# Demo run sheet — Chhanni (WasteChakra 2026, Round 2)

The fixed target is the two-beat demo in decisions.md D7. Every number said aloud below either comes off the screen (synthetic or placeholder, and labelled there) or traces to a **Verified** row in `docs/data-sources.md`. If you're unsure about a claim, leave it out.

---

## 1. Setup (about 2 minutes, before judges arrive)

**Night before (needs the network once):** `npm install` in `backend/` and `frontend/`, the Python venv in `audit-engine/`, then `cd frontend && npm run build`. After that nothing on stage needs the internet (decisions.md D30). If the venue network is unreliable, or you won't use a live photo upload, put `PHOTO_UPLOAD=off` in `.env`: the upload button greys out and says to use a sample.

**Live photo upload with Gemini (optional, D31).** Put `GEMINI_API_KEY=...` in `.env` (free key from Google AI Studio). The morning of the final, while the network works: run `cd backend && npm run demo:rehearse -- --check-upload` (one request), then open the dashboard on the stage laptop and upload each photo you plan to show, once, in the same browser. Their answers are saved in `backend/.vision-cache/`, so on stage those photos scan instantly with no network or quota; the activity log says "saved answer for this photo". Photos taken live on stage still go to Gemini. Upload only photos of waste (free-tier uploads may be used by Google to improve its products), and check the live free-tier limits under Rate limits in AI Studio. If anything fails, the message comes within 20 s and says to use a sample.

Use three terminals, each from the repo root.

| # | Command | Leave running? |
|---|---|---|
| 1 | `cd backend && npm run db:start` | yes: Postgres 17 on :5432 (decisions.md D11; Docker is not used) |
| 2 | `cd backend && npm start` | yes: API **and** the built dashboard on http://localhost:4000. Use `start`, not `dev`: `dev` restarts on every file save. It prints "dashboard (built copy in frontend/dist)"; if it says no built dashboard, run `cd frontend && npm run build`, or use `npm run dev` there (http://localhost:5173) as before |
| 3 | `cd backend && npm run demo:rehearse` | no: preflight (migrations, Python engine, offline mode), then both beats, the photo samples and the own-history step through an in-process copy of the API on the demo database, asserting every outcome, then a reset. It must print `REHEARSAL PASSED` and then `stage API on :4000 is up; dashboard served at http://localhost:4000` |

Then, in the browser:Then, in the browser:
1. Open http://localhost:4000 (or :5173 if you used the Vite dev server). The site has one page per part: **Photos**, **Audit**, **Credits**, **Cleanup** in the top bar (D41, D42). If `.env` has `DEMO_TOKEN`, click the sliders icon (Operator) at the top right, paste the token once and click **Save token** (this browser remembers it). Without it, Reset, Inject, Run audit, Skip past the hold and flag buttons fail with "operator token required". The clock icon next to it opens the activity list; each action also pops up a short note at the bottom right.
   **Photos** is where the office reviews the photos wards send: drop several at once and each is scanned in turn. The camera is the second tab there and works on `localhost` or https only (docs/deploy.md).
2. In **Operator**, click **Reset demo data**, then click it again to confirm. It takes about a second; the note says "Demo reset in … s".
3. Check the screen:
   - **Audit** says "No audit yet";
   - **Credits** says "No credits yet".

If the rehearsal fails, don't present the live flow; use the fallback in section 5.

---

## 2. The demo (about 3 minutes)

Each line is the action, then what to say. Say the bold sentences word for word: they are the honesty statements the decisions log requires.

### Opening (10 s)
Point at the line under the top bar: "Synthetic ward data, simulated payments".
> "Everything you'll see runs on **synthetic ward data**. We don't have MCD's ward logs. The synthetic city is scaled to one real figure: 11,862 tonnes per day of waste generated, as reported in CRDT/IIT Delhi's 2026 MCD solid-waste proposal. Nothing else is real data."

### Beat 1: quality-weighted credits (45 s)
1. Open **Photos** and click **No photo? Set the estimate by hand**. Ward SYN-W27, 250 kg and 5% are preselected; the ticket says **Estimate set by hand · Simulated**.
   > "A lot arrives at a collection point. **The scan is simulated: a rule-based placeholder, not a trained model**, and it only sorts lots into three coarse bands: clean, mixed, heavily contaminated. We deliberately don't claim polymer-level purity."
2. Drag the marker on the coloured bar slowly from 5% to 20%, then to 45%. The credit goes 250 → 125 → 25.
   *Optional (adds ~15 s):* click the **Unsorted bin bag** sample below the drop zone, then click it in the queue, instead of dragging to 45%. Say: "**This sample is an illustration with fixed counts:** 9 of its 20 items aren't plastic, so 45%." Then carry on from step 3, which moves the slider and turns it back into a manual estimate. Use the samples on stage unless the live upload passed `--check-upload` that day; uploads need `GEMINI_API_KEY` and the network (D24, D31).
   > "Same weight, different quality, different credit. The credit is weight times a quality factor. **The factors and the band cut-offs are placeholders we chose, not market prices or a standard.** The screen labels them."
3. Set the marker to **12%** (Mixed; arrow keys move it in 0.5% steps after a click). Leave **MRF receipt** on **Matches** (the default; a short receipt before the audit would take flag #1) and **Spot check, if drawn** on **Agrees** (the default, so a lot drawn for a spot check still follows the script), and click **Issue credit**.
4. Click **Issue another**. Switch the ward to **SYN-W01**, set **80 kg** and **4%**, and click **Issue credit**.
   *Office review (optional, needs `GEMINI_API_KEY` and the network):* drop three or four real ward photos on **Photos**. Each is scanned in turn; click one to see its estimate, shown as "~18%, likely 8–35%". Say: "**A photo only shows the items on top of a pile, so this is an estimate with a range, not a count of every item.** If the range crosses a band, the auditor checks the photo." Then **Issue credit** and **Next photo**.
   > "Each scan issues a credit into escrow. Earn-as-you-Sort fires a payout to the collector. **That payout is a sandbox stub: no money moves, and the rate is a placeholder.** The part above what a heavily contaminated lot would earn is the purity premium, shared 40% picker, 40% generator, 20% platform. That split is our placeholder design, not a statutory rate."

### Beat 2: the audit catches tampered data before the credit can trade (90 s)
1. Open **Audit** and click **Run audit** (takes about 3–7 s).
   > "Every ward's latest 28 days of trip logs go through five statistical checks: Benford's first-digit test, a round-number test, a socio-economic baseline, a single-day spike test, and a comparison with the ward's own previous six 28-day windows. All of it is synthetic data."

   **On screen:** Wards scored 40, Flagged 0.
2. In **Demo tampering** on the right, keep **SYN-W27 · Rounded phantom entries · Spread over the window** and click **Inject into log**.
   > "Now someone pads SYN-W27's log with invented, rounded entries: 144 of them, 1.5% of the ward's entries. The audit is never told which rows were added."
3. Click **Run audit** again.

   **On screen:**
   - Flagged 1, Credits held 1;
   - SYN-W27 ranked first, round-number excess, q ≈ 7 × 10⁻⁴⁶;
   - on **Credits**, SYN-W27's credit shows **Held · #1**.

   > "Only the tampered ward is flagged. The q value is evidence strength after correcting for running 200 tests (40 wards × 5 checks); **it's not a probability**. Its credit is now **held**: it can't mature or trade while the flag is open."
4. Open **Credits** and click **Skip past the hold** (simulated 30 days).

   **On screen:**
   - SYN-W01 is **Tradable**;
   - SYN-W27 still shows **Pending · in escrow** plus a **Held · #1** badge.
   - Photos now shows a light-orange note that time was fast-forwarded past the synthetic logs. That is expected; reset before scanning more.

   > "**This time skip is simulated**, so we can jump past the 28-day escrow hold, which is also a placeholder. The clean ward's credit is released to tradable. The flagged ward's credit is still held."
5. Back on **Audit**, on SYN-W27's flag, click **Start inspection**, then **Confirm · claw back**. Tick SYN-W27's credit and click **Claw back 1 credit**.

   **On screen:**
   - SYN-W27's credit shows **Clawed back** with flag #1 beside it;
   - its **History** shows pending → held → clawed back.

   > "A statistical flag only holds the credit. **An inspector confirms before anything is clawed back**, so one false alarm can't destroy a legitimate credit. The inspector names which credits to claw back; any other collector's credit in that ward is released, not wiped. That's the escrow: hold, then mature, then settle, or claw back."

   The rehearsal also checks this with a second collector's lot in SYN-W27: it is held by flag #1, not ticked, and becomes tradable (D34).

6. *Optional (adds ~30 s): the lot itself is checked.* On **Photos**, set the estimate by hand, ward **SYN-W01**, **200 kg**, **4%**, **MRF receipt: 20% short**, and click **Issue credit**.

   **On screen:** the new credit shows **Held** and, under **Lot checks**, "160 kg · 20% short", with its own flag; SYN-W01's first credit is untouched.

   > "Every lot is also an entry in its ward's log, so lots dated inside the audit window are checked with the rest of the ward's data, though a few lots can't move a ward's statistics on their own. And when the recycling facility weighs it in, a lot that arrives well under the declared weight is held on its own, without touching anyone else's credit. **The facility's received weight is simulated here, and the 5% tolerance is a placeholder.**"

   On **Credits**, click **Claw back** in its **Lot checks** cell to finish, or leave it held.

   *If asked how the band is checked (adds ~20 s):* point at the **Lot checks** column on **Credits**. "Every lot is weighed in. One in five, drawn at random from the lot's random code, also gets a spot check of its contamination band, and its credit can't trade until that check is in. If the inspector finds a worse band than declared, that lot alone is held. **The 1-in-5 rate is a placeholder, and in the demo the inspector's finding is typed in.**" A lot drawn this run shows "Spot check: …" there; one not drawn says "not drawn".

7. *Optional (adds ~30 s): own history.* In **Demo tampering**, pick **SYN-W16 · Phantom trips copied from its own loads (+50%)** and click **Inject into log**, then **Run audit**.

   **On screen:**
   - SYN-W16 flagged by **Jump vs its own past months** only, "Reported 1.63× its own forecast";
   - SYN-W27 is flagged again by the round-number test (its injected rows are still in the log).

   > "This time the extra trips look exactly like the ward's real ones, so the digit tests see nothing. What gives it away is that SYN-W16 suddenly reports far more than its own recent months predict. **In synthetic tests this catches a ward reporting about 1.5× its usual 94% of the time, but only if wards typically vary about 5% month to month. We don't know real wards' variation; at 10% it falls to about 1 in 3.** A genuine local change looks the same, so this too only holds credits for an inspector."

   Don't call 1.63× "the amount of fraud": it's the reported total against the ward's own forecast, which also moves with normal variation. The injection added about 50%.

8. *Optional (adds ~20 s): the lot's QR label (D39).* On **Credits**, click the clawed-back SYN-W27 lot's code (…XXXXXXXX). A new tab shows its printable label (stream **Dry**, picker **SYN-WP-0001**) and its current record: **Clawed back**, flag #1.

   > "Every lot gets a printable QR label that opens this record: the credit, whether an audit is holding it, and its receipt. **It's a pointer to the record, not a custody trail: it doesn't prove where the bag went between pickup and the facility.** The picker ID is a synthetic one we typed in; nothing checks it against a registry."

   The QR holds a 127.0.0.1 address, so a judge's phone can read it but not open it. Say so if anyone scans it.

9. *Optional (adds ~25 s): the buyer view (D49).* Open **Buyers** in the top bar. Once beat 2 has skipped past the hold, it lists the clean SYN-W01 lot and no SYN-W27 lot: only tradable lots are offered. Keep **Bulk generator** and **SYN-BUYER-0001**, click **Reserve** on the SYN-W01 lot, then **Mark bought**, then click its lot code to open the audit evidence summary.

   > "This is what the other side sees: only lots that passed the audit and have a receipt. A bulk generator or a recycler can take one and attach this page, which lists what was checked. **It's not a certificate: only the local body issues EBWGR certificates, and only registered processors issue EPR ones.** There's no price here, because no buyer has agreed one yet; that's what a pilot has to find out."

   Don't say anyone has agreed to buy, that this meets an EBWGR or EPR obligation, or name a real company.

### Close (20 s), both sentences required
> "So the audit layer checks the ward's reported tonnage that each credit sits on, before the credit can trade. A scanner can't do that, because a scanner never sees the ward's log."

> "**At the sizes we tested, it catches rounded entries and large-scale fabrication. In synthetic tests, comparing each ward with its own past caught a ward that starts reporting about 1.5× its usual, if wards typically vary about 5% month to month. It does not reliably catch smaller over-reporting, 1.3× or less, or a ward that has always over-reported.**"

**Reset after the demo:** Operator → **Reset demo data**, click again to confirm, and check **Credits** says "No credits yet".

---

## 3. Numbers you may say, and where they come from

| Claim | Source |
|---|---|
| 11,862 TPD generated (CRDT/IIT Delhi 2026 MCD solid-waste proposal) | data-sources.md row 1 (CRDT/IIT Delhi 2026), **Verified** |
| 250 → 125 → 25 credits; 144 injected rows (1.5%); "1 of 40 flagged"; q ≈ 7 × 10⁻⁴⁶ | On screen; synthetic seed 2026, deterministic (`npm run demo:rehearse`) |
| Own history: ~1.5× caught in 94% of synthetic runs **only if** wards typically vary ~5% month to month; ~1 in 3 at 10%; 1.3× or less not reliable; a ward that always over-reported is invisible to it; the check raised no false flags in 3,900 clean-ward audits | decisions.md D28 (synthetic, held-out seeds 6000–6099). Always say the stability condition |
| Optional step: 2,726 phantom trips into SYN-W16, "1.63× its own forecast" | On screen; synthetic seed 2026 (`npm run demo:rehearse`) |
| Rounded entries caught at ≥ 1.5% of a ward's entries; fabricated at ≥ 30% spread or ≥ 5% on one day; moderate over-reporting not reliably caught | decisions.md D14 (synthetic, held-out seeds) |
| 1 falsely flagged ward in 1,200 clean ward audits | decisions.md D13 (synthetic) |
| CPCB state-wise figures show no Benford red flags | data-sources.md "Own result" row, **Verified**. Only with its caveat: "a weak test at 36 states, and not a test of ward logs" |

**Do not say:**
- any accuracy figure for our banding;
- any per-capita generation figure;
- "tamper-proof" (decisions.md D9: it's an integrity guard, not a security boundary);
- "real-time MCD data";
- the CPCB Delhi composition percentages (e.g. "51.5% inerts, 31.78% compostable"). They're still **Unverified** in data-sources.md, and their cited CPCB source can't be traced;
- the old Thielmann wording ">87% on TrashNet/TACO → 24%". It's wrong (decisions.md D21). Use only the corrected pairs below;
- "Benford's Law is proven to detect fraud". Zahran et al. (2014) validated it only *indirectly*, on US EPA emissions self-reports, not against confirmed fraud;
- that Thomaz et al. (2023) predicts waste *generation*. It predicts composition and specific weight, in one city;
- Alamsyah & Ramdhani's "15–20%" oracle overhead as a measured result. The paper says it "may" add that.

---

## 4. Likely judge questions: honest answers

- **"Is this real data?"** No. The ward data is synthetic and scaled to the verified 11,862 TPD total from the CRDT/IIT Delhi MCD proposal. We also ran the Benford check on CPCB's published state-wise figures, and found no red flags. That test is weak (36 states) and isn't evidence about ward logs.
- **"Why would real trip weights follow Benford's Law?"** That's an assumption we can't test without real trip logs. Our synthetic loads follow it by construction. If real loads only roughly follow it, the plain Benford test would false-alarm, so for real data we'd switch to comparing each ward with its peers (D12).
- **"What doesn't it catch?"** Moderate inflation (10–50%), and fabricated entries spread over the month unless they're roughly 30% of a ward's entries. Rounding is caught from about 1.5% of a ward's entries. All of this is from synthetic tests (D14).
- **"How does a problem in the ward's log affect this lot's credit?"** Each lot is also a trip entry in its ward's log, so the audit checks it with everything else (D35). A ward flag holds every credit in that ward and date range; the inspector then names which ones to claw back and the rest are released (D34). At demo scale a few lots among thousands of trips can't move a ward's statistics on their own, so this is not a per-collector audit.
- **"What stops a collector lying about their own lot's weight?"** Two things, both shown on simulated data. The lot's weight goes into the ward log the audit checks (in a synthetic test, 300 t of lots declared into one small ward on one day was flagged; a single inflated lot would not be), and each credit needs a receipt from the recycling facility before it can trade: a receipt more than 5% under the declared weight holds that lot (D33). **The receipt is simulated (typed in), the 5% is a placeholder, and it can't catch a collector and facility who agree on a false weight.**
- **"What does the scanner actually do?"** Two ways in. The operator can set a contamination estimate with the slider, or use a photo scan: it lists the visible items and takes the share that don't belong to the lot's declared stream, **by item count, not weight**. The four sample lots are illustrations with fixed counts; an uploaded photo is read by a general-purpose vision model whose accuracy on real lots we haven't measured. Either way, a transparent rule maps the estimate to one of three bands (D15, D24). **It's a spot check, not a measurement:** a photo shows only the top of a lot, so for a dense pile or a distant shot a person checks the photo and sets the estimate. The credit still waits in escrow for the MRF receipt, which checks weight, not quality, and for the audit (D33, D45). One lot in five without a photo is also drawn at random for a spot check of its band before it can trade (simulated, placeholder rate, D47).
- **"Why only three bands? Isn't computer vision good at this now?"** On industrial conveyor data it's much weaker than on lab datasets. A 2025 IEEE Access review (Thielmann et al.) reports Mask R-CNN at 87.2% mAP on a lab dataset (ReSORT-IT) versus 24.3% on industrial ZeroWaste data. In segmentation, DeepLabV3 scores 90.9% mIoU on TACO litter photos versus DeepLabV3+ at 52.1% on ZeroWaste. Newer detectors reach about 52 mAP on ZeroWaste (Abid et al., BMVC 2025): better, but still far from lab scores. So we only claim coarse bands (D2, D21).
- **"Has anyone used Benford's Law like this before?"** Yes, to check the accuracy of self-reported US EPA Toxics Release Inventory lead emissions (Zahran et al. 2014). The authors validated it indirectly, by comparing emission categories where firms have more or less reporting discretion, not against confirmed fraud. So it's precedent, not proof that it catches fraud.
- **"Why not blockchain?"** The mechanism (hold, mature, settle or claw back) is the point. It's a Postgres state machine whose rules are enforced in the database (D3, D9). Blockchain settlement stays on the roadmap.
- **"Is this secure?"** It's a demo, not a hardened product. The API only listens on this laptop, a shared token guards the operator actions, and one photo file can back only one lot. There are no user accounts or roles, weights are typed in, and a staged or re-taken photo would pass (D32).
- **"Is the payout real?"** No, it's a sandbox stub, and the database only accepts simulated stub payouts (D4, D20). It also isn't reversed when a credit is clawed back: reversals belong to a real payment rail, which is out of scope for this build.
- **"Is the QR label a custody or tracking system?"** No. It's a printed pointer to the lot's record in our database: scanning it shows the credit, audit holds and the simulated receipt. Who held the bag between pickup and the facility isn't recorded; a custody trail and weighbridge integration are out of scope (SPEC, D39). The SWM stream on the label uses the four stream names from the SWM Rules 2026 (PIB release); it isn't used in pricing.
- **"Who checks the contamination band?"** The band is declared at handover. One lot in five without a photo is drawn at random, from a hash of its random lot code, so nobody can choose which lots get checked. A drawn lot's credit can't trade until an inspector's spot check is recorded, and a worse band than declared holds that lot alone (D47). **The rate is a placeholder and the inspector's finding is typed in for the demo.** If asked how strong that is: by arithmetic, a collector over-declaring 10 lots has about an 89% chance that at least one is drawn (1 − 0.8¹⁰); that's not a measured detection rate.
- **"Do households have to segregate?"** No. We grade the lot as it is handed over by a collector, picker or bulk generator. Mixed waste is accepted and earns only the flat, worst-band part; cleaner lots earn the premium.
- **"What does MCD get out of it?"** Not revenue from us. Cleaner lots mean less to dispose of, and every credit comes with data that has passed an audit. Who funds the premium is not agreed yet; that's a pilot question.
- **"Who actually pays for these credits?"** Not decided, and we don't claim a buyer. The buyer view shows who has a reason to want audited lots: bulk generators, which carry their own duties under the SWM Rules 2026 (EBWGR), recyclers that want cleaner input, and producers with plastic EPR targets. It shows no price and moves no money; reserve and buy are simulated with synthetic buyer IDs. The evidence page is a summary of what the demo checked, not an EBWGR or EPR certificate (D49).
- **"Where does the 40 / 40 / 20 split come from?"** It's our placeholder design (D26), not a statutory, CPCB or EBWGR rate, and the flat part is simply the worst-band value. The real rates and who funds the premium are open questions for a pilot.

---

## 5. If something goes wrong on stage

| Symptom | Do this |
|---|---|
| Red line "Can't reach the server" | Terminal 2 has stopped. Restart it with `npm start`, then reload the page |
| Run audit hangs for more than 15 s | Talk through the five checks; the full audit normally takes 3–7 s. If it errors, check terminal 2 |
| A clean audit flags a ward | It shouldn't: seed 2026 is deterministic and was verified clean. Reset demo data (Operator) and restart from beat 1 |
| Photos warns that time was fast-forwarded | Operator → **Reset demo data** |
| Nothing works | Show the `npm run demo:rehearse` output in a terminal: it runs both beats through the API code on the demo database and asserts each step's outcome |
| Upload says "Gemini rate limit reached" | Free-tier quota used up (per minute or per day; the daily one resets at 13:30 IST). Click a sample, or re-upload a photo you scanned earlier (saved answer, no quota). Uploads pause by themselves for up to 5 min after a rate limit |
| Photo upload spins or errors | Say "the live upload needs the network; here is a sample lot" and click **Unsorted bin bag**. Uploads give up after 20 s and say to use a sample. To switch uploads off, put `PHOTO_UPLOAD=off` in `.env` and restart terminal 2 |
| "operator token required" in the activity log | The token isn't saved in this browser, or differs from `DEMO_TOKEN` in `.env`. Open Operator, click **change** and paste it again (D32) |
| Reset demo data fails or the page is stuck | In a spare terminal: `cd backend && npm run demo:reset` (about 1 s; `-- --full` rebuilds everything in about 15 s), then reload the page |
| Vite / port 5173 won't start | Not needed: `npm start` serves the built dashboard on http://localhost:4000 (run `cd frontend && npm run build` once) |
| No internet at the venue | Nothing in the demo needs it except a live photo upload. Use the samples |
