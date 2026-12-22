# Photo-scan accuracy test: results (decisions.md D43)

Model `gemini-3.5-flash-lite` (free tier), run on Sidh's laptop with the harness `backend/scripts/photo-scan-eval.js`.
"Truth" means by-eye labels of the visible items, written before any scan. They are one labeller's estimates, not weighed lots.
Bands use the unchanged D15 placeholder cut-offs (clean < 10 %, mixed 10 to 30 %, heavily contaminated ≥ 30 %).
**Tuning-set numbers are for tuning only and must not be quoted.** Only the held-out run (21 photos, run once at the end) may be quoted, with its sample size.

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
