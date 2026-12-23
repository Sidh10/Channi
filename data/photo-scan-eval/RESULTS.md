# Photo-scan accuracy test: results (decisions.md D43)

Model `gemini-3.5-flash-lite` (free tier), run on Sidh's laptop with the harness `backend/scripts/photo-scan-eval.js`.
"Truth" means by-eye labels of the visible items, written before any scan. They are one labeller's estimates, not weighed lots.
Bands use the unchanged D15 placeholder cut-offs (clean < 10 %, mixed 10 to 30 %, heavily contaminated ≥ 30 %).
**Tuning-set numbers are for tuning only and must not be quoted.** Only the held-out run (21 photos, run once at the end) may be quoted, with its sample size.

## Final: held-out set (21 photos), original prompt, run once, 22 Dec 2026

These are the only numbers from this test that may be quoted. The 21 photos were never used for tuning. Prompt and request were exactly as on `main` (commit edbca8c). All 21 were answered in one run, with no Gemini errors. File: `results/final-heldout.json` (SHA-256 b515c6eb…).

Band right: **14 of 21**. Contaminated lot called clean: **2** (both mixed lots; no heavily contaminated lot was called clean). Clean lot called contaminated: 1.
Estimate vs label: mean absolute error 10.2 points, median 11.3, mean signed error −0.8.

| truth \ scan | clean | mixed | heavily contaminated | no answer |
|---|---|---|---|---|
| clean | 9 | 1 | 0 | 0 |
| mixed | 2 | 0 | 0 | 0 |
| heavily contaminated | 0 | 4 | 5 | 0 |

| clutter class | photos | band right | contaminated called clean | clean called contaminated | MAE (points) |
|---|---|---|---|---|---|
| single item | 3 | 3 / 3 | 0 | 0 | 0.0 |
| sorted lot | 5 | 4 / 5 | 1 | 0 | 2.9 |
| dense pile | 10 | 7 / 10 | 1 | 0 | 15.6 |
| distant shot | 2 | 0 / 2 | 0 | 1 | 15.3 |
| sparse litter | 1 | 0 / 1 | 0 | 0 | 12.1 |

**Misses.** dmedhi-1379 (metal pile, 15 % → 0 %, the whole pile listed as "1 scrap metal") and dmedhi-64 (cardboard lot, 20 % → 7.4 %) were mixed lots called clean. dmedhi-278 (distant beach, 5 % → 16.7 %) was called mixed because of "100 driftwood". Four of the nine heavily contaminated lots came out one band low, as mixed (dmedhi-16, 430, 456, 619). dmedhi-1731 was in the right band, but at 96 % against 40 %, because "50 scattered waste" went to "other", which counts as contamination.

**Where the scan stops being reliable.** On single items and sorted lots, 7 of 8 bands were right and the estimates were within a few points. On dense piles, 7 of 10 bands were right, but the estimate was off by about 16 points on average. On distant shots and sparse litter, 0 of 3 were right. A photo of a dense or distant pile shows only its surface, and the model gives the main material a rough round total, so the share by count is not a measurement of the lot. For MCD office review, the scan can triage photos of single items and sorted lots. For dense piles and distant shots, it should flag the photo for a person to check rather than set the band.

**What the deck may say** (if it mentions this at all): "On 21 web photos, labelled by eye, the scan put 14 in the right contamination band. For single items and sorted lots it was 7 of 8; for dense piles and distant shots it was much less reliable." Always say that the photos come from the web, that the labels are by eye, and that this is not a validated classifier (D24): it is a small test, not a validation. Don't quote a percentage without "21 web photos, labelled by eye".

## Round 0: original prompt, tuning set (30 photos), 22 Dec 2026

29 of 30 photos answered. dmedhi-793 got a Gemini 503 on three tries, 70 s apart.
Band right: 21 of 29. Contaminated lot called clean: 5. Clean lot called contaminated: 0.
Estimate vs label: mean absolute error 11.4 points, median 4.4, mean signed error −2.0.

| truth \ scan | clean | mixed | heavily contaminated | no answer |
|---|---|---|---|---|
| clean | 12 | 0 | 0 | 0 |
| mixed | 2 | 2 | 2 | 0 |
| heavily contaminated | 3 | 1 | 7 | 1 |

By clutter class (band right / scored, mean absolute error):

| clutter class | photos | band right | contaminated called clean | MAE (points) |
|---|---|---|---|---|
| single item | 4 | 4 / 4 | 0 | 0.0 |
| sorted lot | 7 | 6 / 7 | 1 | 1.9 |
| sparse litter | 1 | 1 / 1 | 0 | 7.5 |
| dense pile | 15 | 9 / 14 | 2 | 16.8 |
| distant shot | 3 | 1 / 3 | 2 | 25.4 |

Per photo (truth % → scan %, with the model's item list where it explains the miss):

| photo | stream | clutter | truth | scan | note |
|---|---|---|---|---|---|
| dmedhi-105 | paper | sorted lot | 3 clean | 0 clean | |
| dmedhi-1102 | plastic | sorted lot | 1 clean | 1.1 clean | |
| dmedhi-1143 | plastic | dense pile | 25 mixed | 14.3 mixed | |
| dmedhi-124 | plastic | distant | 25 mixed | 13.8 mixed | |
| dmedhi-1265 | plastic | distant | 40 heavy | 0 clean | "25 plastic bag, 30 plastic debris": everything lumped as plastic |
| dmedhi-1273 | plastic | dense pile | 15 mixed | 42.9 heavy | saw 3 glass bottles where the label has about 1 |
| dmedhi-1383 | plastic | dense pile | 2 clean | 0 clean | |
| dmedhi-1413 | plastic | dense pile | 30 heavy | 0 clean | "220 plastic bottle": glass bottles not told apart |
| dmedhi-1437 | plastic | dense pile | 100 heavy | 100 heavy | |
| dmedhi-1697 | plastic | dense pile | 55 heavy | 63.2 heavy | |
| dmedhi-177 | plastic | sorted lot | 1 clean | 0 clean | |
| dmedhi-18 | metal | dense pile | 5 clean | 0 clean | |
| dmedhi-1810 | plastic | dense pile | 15 mixed | 100 heavy | "22 garbage bag [other]": bin bags put in "other" |
| dmedhi-1843 | plastic | dense pile | 40 heavy | 20 mixed | cans counted, but fewer than in the label |
| dmedhi-263 | plastic | dense pile | 55 heavy | 66.7 heavy | |
| dmedhi-33 | glass | single item | 0 clean | 0 clean | |
| dmedhi-40 | glass | single item | 0 clean | 0 clean | |
| dmedhi-401 | metal | dense pile | 40 heavy | 44.4 heavy | |
| dmedhi-63 | metal | single item | 0 clean | 0 clean | |
| dmedhi-659 | glass | sorted lot | 12 mixed | 4.1 clean | cartons and cans mostly missed |
| dmedhi-758 | plastic | dense pile | 100 heavy | 100 heavy | |
| dmedhi-793 | plastic | dense pile | 55 heavy | no answer | Gemini 503 three times |
| dmedhi-794 | paper | sorted lot | 0 clean | 0 clean | |
| dmedhi-86 | metal | single item | 0 clean | 0 clean | |
| dmedhi-916 | plastic | dense pile | 100 heavy | 100 heavy | |
| dmedhi-960 | plastic | distant | 25 mixed | 0 clean | "500 plastic debris, 100 plastic bags, 15 fishing nets" |
| dmedhi-962 | plastic | dense pile | 30 heavy | 0 clean | "220 plastic bottle": same failure as dmedhi-1413 |
| wm-…-damvillers-… | plastic | sorted lot | 0 clean | 0 clean | |
| wm-bales-of-pet-bottles-closeup | plastic | sorted lot | 1 clean | 0 clean | |
| wm-bonifacio-global-city-trash-01 | plastic | sparse | 45 heavy | 37.5 heavy | |

**What failed.** Single items and sorted lots were nearly right. The misses are dense piles and distant shots, and they come in three kinds:
(1) mixed glass and plastic bottles counted as one "plastic bottle" entry;
(2) catch-all labels ("plastic debris") that hide what is mixed in;
(3) closed bin bags put in "other".
Every miss that called a dirty lot clean is kind 1 or 2. That is the costly direction, because a contaminated lot gets paid as clean.

**Round 1 change (prompt only; cut-offs and bands unchanged):** sort by material rather than shape; list minority items even when they are few; count a closed bin bag as its bag; no catch-all labels (unknown material goes to "other"). See `VISION_PROMPT` in `backend/src/photoScan.js`.

## Round 1: material-first prompt, tuning set (30 photos), 22 Dec 2026

All 30 photos answered (two runs, the second for four Gemini 503s).
Band right: 22 of 30. Contaminated lot called clean: **6** (round 0: 5). Clean lot called contaminated: 0.
Estimate vs label: mean absolute error 8.1 points (round 0: 11.4), median 2.9, mean signed error −5.1 (reads cleaner than the labels).

| truth \ scan | clean | mixed | heavily contaminated | no answer |
|---|---|---|---|---|
| clean | 12 | 0 | 0 | 0 |
| mixed | 4 | 2 | 0 | 0 |
| heavily contaminated | 2 | 2 | 8 | 0 |

| clutter class | photos | band right | contaminated called clean | MAE (points) |
|---|---|---|---|---|
| single item | 4 | 4 / 4 | 0 | 0.0 |
| sorted lot | 7 | 6 / 7 | 1 | 1.9 |
| sparse litter | 1 | 0 / 1 | 0 | 28.3 |
| dense pile | 15 | 10 / 15 | 4 | 10.6 |
| distant shot | 3 | 2 / 3 | 1 | 13.7 |

Fixed: dmedhi-1265 (distant, now 35.7 %, right band), dmedhi-1810 (bin bags now plastic: 7.4 % vs 100 %), dmedhi-1273, dmedhi-962 (glass now seen: 17.6 %, one band short).
Worse: dmedhi-1143 (4 cans seen in round 0, none now: 0 %), dmedhi-1843 (450 bottles against 30 cans: 6.1 %), wm-bonifacio (fewer paper scraps: 16.7 %).
Still wrong: dmedhi-1413 ("210 plastic bottle", same scene as 962, which now shows glass) and dmedhi-960 ("500 plastic debris").

**Reading.** The error shrank, but the costly miss did not. Two causes remain:
(a) the model gives the main material a big round total (450, 500, 210) while it counts minority items one by one, so a share by count is pulled towards 0 % in dense piles;
(b) answers drift between runs (dmedhi-1143 lost its cans, and 962 and 1413 are crops of the same scene with different answers).

**Rule for picking the prompt that goes to the held-out set** (fixed before round 2 ran): fewest contaminated lots called clean; on a tie, most bands right; then lowest mean absolute error.

**Round 2 change:** temperature 0 in the Gemini request (same photo, same answer), and one prompt line: in a big pile, count only the items you can make out one by one in the clearly visible front part, the same way for every material.

## Round 2: temperature 0 and "count front items only", tuning set (30 photos), 22 Dec 2026

All 30 photos answered (three runs, for 8 and then 2 Gemini 503s).
Band right: 19 of 30. Contaminated lot called clean: **8** (round 1: 6). Clean lot called contaminated: 0.
Estimate vs label: mean absolute error 13.0 points (round 1: 8.1), median 5.6, mean signed error −9.3.

| truth \ scan | clean | mixed | heavily contaminated | no answer |
|---|---|---|---|---|
| clean | 12 | 0 | 0 | 0 |
| mixed | 4 | 1 | 1 | 0 |
| heavily contaminated | 4 | 2 | 6 | 0 |

| clutter class | photos | band right | contaminated called clean | MAE (points) |
|---|---|---|---|---|
| single item | 4 | 4 / 4 | 0 | 0.0 |
| sorted lot | 7 | 6 / 7 | 1 | 1.8 |
| sparse litter | 1 | 0 / 1 | 0 | 28.3 |
| dense pile | 15 | 9 / 15 | 4 | 17.8 |
| distant shot | 3 | 0 / 3 | 3 | 27.8 |

New misses: dmedhi-916 (tyres and burnt wood declared as plastic) went from 100 % to 0 % because the model filed "5 rubber tire" as plastic; dmedhi-1265 back to 0 %; dmedhi-124 (distant) down to 6.7 %, clean.

**Repeat check (temperature 0 is not repeatable).** Five tuning photos were asked again with an empty answer cache and the round 2 settings. None of the five got the same item list twice, and two changed band: dmedhi-1413 0 % clean → 12.2 % mixed, dmedhi-1843 7.1 % clean → 17.2 % mixed. dmedhi-1143 (15.8 → 12.5 %), dmedhi-962 (15.9 → 20.0 %) and dmedhi-960 (0 → 0 %) kept their band. So a difference of one or two photos between rounds is within the run-to-run noise of the model on this set.

## Prompt chosen for the held-out set

By the rule above, round 0 wins: contaminated called clean 5 (round 1: 6, round 2: 8). Round 0 left one photo unanswered (dmedhi-793, a 55 % lot that rounds 1 and 2 both put in the right band), and the repeat check shows these gaps are about the size of the noise, so the honest reading is that **none of the three prompt changes measurably reduced the costly miss**. The held-out set therefore runs with the original prompt and request, unchanged from `main` (`backend/src/photoScan.js` is reverted in this PR). Tuning stops here: three rounds were the limit, and the gains did not hold.

What the rounds did show, for the write-up: on single items and sorted lots the scan is close (round 0: 10 of 11 bands right); on dense piles and distant shots the share-by-count is pulled towards 0 % because the main material gets a large round total while minority items are counted one by one, and the answer for the same photo changes between asks.
