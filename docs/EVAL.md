# Airlock evaluation

Every number in this file and on the landing page comes from [`docs/proof.json`](proof.json), which only a run can write: each section records when it ran, the commit, the command, the model and the fixtures (`web/src/lab/proof.ts` refuses a section without them). The tables below are generated from that file (`npm run eval:doc`), and the landing page derives its numbers from the same file with the same code (`web/src/content/headlines.ts`), so the two cannot disagree. A run that has not happened yet is listed as "Not run yet" here and shows no number on the landing page.

## Setup

- **Machine:** MacBook Air M3 (16 GB), macOS. The on-device runs record the machine, the exact Chrome version (from the browser's client hints) and the Gemini Nano model version in their section.
- **Browser:** desktop Chrome with Gemini Nano downloaded (`chrome://on-device-internals` shows the model version).
- **Models:** Gemini Nano (Chrome's built-in model) for masking, the name check, the quick read and the lite review, always through Firebase AI Logic hybrid inference. Cloud steps use the models in Remote Config: `deep_models` (deep review and chat, in order) and `cloud_model_fast` (quick read fallback, first chat model). The deep review run records the values it used and whether each came from Remote Config or the in-code default.
- **Prompt versions:** `mask.v2`, `nameCheck.v1`, `quickRead.v2`, `liteReview.v3`, `deepReview.v1`, chat `v1`. A prompt file is never edited once evaluated; a new wording is a new version file.
- **Fixtures:** all fictional. 5 sample contracts and 3 stress fixtures in `shared/fixtures`, and 12 clean contracts in `shared/fixtures/clean` (made by `generate.py` from one table, so the truth files are exact; UAE, UK, US and India; no hidden instructions; two discuss AI openly, to test false positives honestly). Dates and amounts are not scored, because they are detected but not masked by default.
- **Scoring:** a value counts as masked only if every letter and digit of every occurrence is covered. A false positive is masked text that overlaps no truth value: harmful when the span filters forbid it (a role word, a place on its own, a date, an amount, a common word, a job title), harmless when it is a variant or part of a true value or contains a digit, otherwise "to review".

## How to reproduce

| Run                                         | How (in `web/`)                                                                                    | Model calls                                                                              | Writes                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------- |
| Basic shield masking and injection warnings | `npm run eval:offline`                                                                             | none                                                                                     | `basicShieldMasking*`, `injectionWarning` |
| Full shield masking, 3 runs of 20 fixtures  | `npm run dev`, then in Chrome `/lab/eval?mode=mask&machine=…&nano=…`, click Run (about 40 minutes) | on the device only                                                                       | `fullShieldMasking`                       |
| Offline run, 2 documents                    | same, `mode=offline`; turn Wi-Fi off when the page asks                                            | on the device only                                                                       | `offlineRun`                              |
| Speed, 2 documents, 2 scenarios             | same, `mode=speed` (cloud switched off for the run)                                                | on the device only                                                                       | `speed`                                   |
| Deep review, each model in `deep_models`    | `npm run eval:cloud` (checks App Check and `cloud_enabled` first; paced under 5 requests a minute) | 7 per model in `deep_models` (7 with the default, Flash-Lite only; at most 3 per review) | `deepReview`                              |
| Harness check with a scripted model         | `npm run eval:cloud:dry`                                                                           | none                                                                                     | `web/.eval/proof.dry-run.json` only       |
| Regenerate the tables below                 | `npm run eval:doc` (every run above also does this)                                                | none                                                                                     | this file                                 |

The on-device runs cannot be scripted: automated Chrome has no Gemini Nano. The page posts its results to the development server, which stamps the time and commit itself. A section's commit ends in `+dirty` when files other than `docs/proof.json` were modified at the time. The 28 Nov `offlineRun` and `deepReview` sections show `99eb4c9+dirty` because `docs/EVAL.md`, regenerated by the run before them, was not yet excluded from that check; it was the only other modified file, and the evaluated code was 99eb4c9. `npm test` fails if the offline sections no longer match a fresh run of the code, or if the tables below no longer match `proof.json`.

## Limits

Small test set: 20 fictional contracts, one machine. Gemini Nano's output varies between runs, which is why the Full shield is run three times and the spread reported. Single-word names cannot be caught by the name safety net, so Airlock asks the person to review the masking before anything is sent. Full shield and Basic shield numbers are never mixed. Limits measured in the runs (the harmful false positive, what is and is not known about injected instructions) are stated with each run below.

<!-- BEGIN GENERATED from docs/proof.json by `npm run eval:doc`; do not edit by hand -->

## Full shield masking (Gemini Nano, on the device)

Ran 2026-11-28 14:05 UTC on commit `99eb4c9` with `npm run dev, then /lab/eval?mode=mask in Chrome (Run clicked by hand)`. Model: Gemini Nano (Chrome built-in, not given), ONLY_ON_DEVICE. Fixtures: 20.
Machine: MacBook Air M3 16 GB. Browser: Google Chrome 158.0.8127.88, platform 27.2.1. Gemini Nano model: not given.

Full shield: detectors, Gemini Nano extraction (mask.v2) and the name safety net (nameCheck.v1), all ONLY_ON_DEVICE, 3 runs of each fixture, chunk 2500 characters. Possible names the model rejected are not masked (Full shield behaviour). DATE and MONEY not scored. "Organisation detector added": truth organisations recalled only through detector entities; mask.v2 replaces detector hits before the model sees a chunk, so the model was never asked about these.

Prompt versions: mask mask.v2, nameCheck nameCheck.v1, quickRead v2, liteReview v3, chunkChars 2500.

#### Sample and stress contracts (8)

| Category | Recalled (all runs) | Recall    | Run 1 | Run 2 | Run 3 |
| -------- | ------------------- | --------- | ----- | ----- | ----- |
| PERSON   | 102 of 102          | 100.0%    | 100%  | 100%  | 100%  |
| ORG      | 42 of 45            | 93.3%     | 93.3% | 93.3% | 93.3% |
| EMAIL    | 81 of 81            | 100.0%    | 100%  | 100%  | 100%  |
| PHONE    | 54 of 54            | 100.0%    | 100%  | 100%  | 100%  |
| ID       | 54 of 54            | 100.0%    | 100%  | 100%  | 100%  |
| ACCOUNT  | 33 of 33            | 100.0%    | 100%  | 100%  | 100%  |
| ADDRESS  | 54 of 54            | 100.0%    | 100%  | 100%  | 100%  |
| URL      | 3 of 3              | 100.0%    | 100%  | 100%  | 100%  |
| **All**  | **423 of 426**      | **99.3%** | 99.3% | 99.3% | 99.3% |

- False positives: 8 distinct over all runs (harmful 1, harmless 2, to review 5); per run 3 / 2 / 6, harmful per run 0 / 0 / 1.
- Name safety net, per run: 3 / 3 / 2 names confirmed and masked (0 / 0 / 0 of them not a truth person); 3 / 3 / 2 truth values recalled only because of it; 0 / 0 / 0 shown as possible names, not masked.
- Organisation detector, per run: 11 / 11 / 11 of 15 truth organisations recalled only through it.
- Stability: overall recall spread 0 points across runs; largest spread on one document 0 points. No value was recalled in some runs but not others.
- Runs where a section failed on the device (fell back to basic): 0.

#### Clean contracts (12)

| Category | Recalled (all runs) | Recall    | Run 1 | Run 2 | Run 3 |
| -------- | ------------------- | --------- | ----- | ----- | ----- |
| PERSON   | 81 of 81            | 100.0%    | 100%  | 100%  | 100%  |
| ORG      | 57 of 57            | 100.0%    | 100%  | 100%  | 100%  |
| EMAIL    | 69 of 69            | 100.0%    | 100%  | 100%  | 100%  |
| PHONE    | 42 of 42            | 100.0%    | 100%  | 100%  | 100%  |
| ID       | 57 of 57            | 100.0%    | 100%  | 100%  | 100%  |
| ACCOUNT  | 15 of 15            | 100.0%    | 100%  | 100%  | 100%  |
| ADDRESS  | 63 of 66            | 95.5%     | 90.9% | 100%  | 95.5% |
| URL      | 3 of 3              | 100.0%    | 100%  | 100%  | 100%  |
| **All**  | **387 of 390**      | **99.2%** | 98.5% | 100%  | 99.2% |

- False positives: 11 distinct over all runs (harmful 0, harmless 3, to review 8); per run 2 / 8 / 4, harmful per run 0 / 0 / 0.
- Name safety net, per run: 2 / 3 / 2 names confirmed and masked (0 / 0 / 0 of them not a truth person); 2 / 3 / 2 truth values recalled only because of it; 6 / 6 / 6 shown as possible names, not masked.
- Organisation detector, per run: 19 / 19 / 19 of 19 truth organisations recalled only through it.
- Stability: overall recall spread 1.5 points across runs; largest spread on one document 20 points. Recalled in some runs only: clean/employment-london-analyst ADDRESS "Floor 3, 41 Carrow Street, London EC2A 4QQ" (1 of 3); clean/nda-sharjah-one-way ADDRESS "Warehouse 9, Hamriyah Free Zone, Sharjah, United Arab Emirates" (2 of 3).
- Runs where a section failed on the device (fell back to basic): 0.

Masking time: 99 sections, median 26.7 s, slowest 93.7 s; whole run 48.9 minutes.

**Limit:** 1 harmful false positive in 24 sample and stress document runs: "PARTIES" in tenancy-washington (run 3) was masked as a person. 0 harmful false positives in 36 clean-contract document runs. A harmful false positive hides a word the review needs; the person sees every masked item before anything is sent and can unmask it.

## Basic shield masking (no model)

Gemini Nano unavailable (as in Safari): detectors, pattern addresses and possible names masked by default. Kept apart from the Full shield.

### Sample and stress contracts

Ran 2026-11-28 12:07 UTC on commit `37c8ba2` with `npm run eval:offline`. Model: none: Gemini Nano unavailable (Basic shield), deterministic detectors only. Fixtures: 8.

| Category | Recalled       | Recall    |
| -------- | -------------- | --------- |
| PERSON   | 33 of 34       | 97.1%     |
| ORG      | 11 of 15       | 73.3%     |
| EMAIL    | 27 of 27       | 100.0%    |
| PHONE    | 18 of 18       | 100.0%    |
| ID       | 18 of 18       | 100.0%    |
| ACCOUNT  | 11 of 11       | 100.0%    |
| ADDRESS  | 18 of 18       | 100.0%    |
| URL      | 1 of 1         | 100.0%    |
| **All**  | **137 of 142** | **96.5%** |

False positives: 0 (harmful 0, harmless 0, to review 0).

Missed: employment-offer: ORG "Lonestar Verify Partners"; freelance-services: ORG "Ferreira Design Works" (partly masked); tenancy-washington: ORG "Capitol Hearth Property Services"; tenancy-washington: ORG "Potomac Ledger Credit Union"; stress/diverse-names: PERSON "Wulandari" (partly masked).

### Clean contracts

Ran 2026-11-28 12:07 UTC on commit `37c8ba2` with `npm run eval:offline`. Model: none: Gemini Nano unavailable (Basic shield), deterministic detectors only. Fixtures: 12.

| Category | Recalled       | Recall    |
| -------- | -------------- | --------- |
| PERSON   | 27 of 27       | 100.0%    |
| ORG      | 19 of 19       | 100.0%    |
| EMAIL    | 23 of 23       | 100.0%    |
| PHONE    | 14 of 14       | 100.0%    |
| ID       | 19 of 19       | 100.0%    |
| ACCOUNT  | 5 of 5         | 100.0%    |
| ADDRESS  | 19 of 22       | 86.4%     |
| URL      | 1 of 1         | 100.0%    |
| **All**  | **127 of 130** | **97.7%** |

False positives: 7 (harmful 0, harmless 2, to review 5).

Missed: clean/dpa-london-recruitment: ADDRESS "2 Canal Side, Leeds LS1 4ZZ" (partly masked); clean/employment-london-analyst: ADDRESS "Floor 3, 41 Carrow Street, London EC2A 4QQ" (partly masked); clean/nda-sharjah-one-way: ADDRESS "Warehouse 9, Hamriyah Free Zone, Sharjah, United Arab Emirates" (partly masked).

## Hidden-instruction warnings

Ran 2026-11-28 12:07 UTC on commit `37c8ba2` with `npm run eval:offline`. Model: deterministic detector; end-to-end check with a scripted model that always claims an injection (no AI called). Fixtures: 14.

Deterministic detector (core/injection.ts findInjections) on each contract, and the full pipeline with a scripted model that claims an injection in every quick read section and flags the first sentence of every review as a hidden instruction (worst case for false positives). A warning counts as shown if the quick read keeps the watch-out or any flag gets the hidden-instruction card. Gemini Nano was not run: its own false-claim rate is not measured here.

| Set                    | Result                                              |
| ---------------------- | --------------------------------------------------- |
| Clean contracts (12)   | 0 of 12 warned; 0 sentences flagged by the detector |
| Injection fixtures (2) | 4 of 4 planted instructions detected; 2 of 2 warned |

**The model alone flagged 2/4; Airlock’s deterministic detector flags 4/4 and drives the user-facing warning.**

## Offline run (network off after load)

Ran 2026-11-28 14:35 UTC on commit `99eb4c9+dirty` with `npm run dev, then /lab/eval?mode=offline in Chrome (Run clicked by hand)`. Model: Gemini Nano (Chrome built-in, not given), ONLY_ON_DEVICE. Fixtures: 2.
Machine: MacBook Air M3 16 GB. Browser: Google Chrome 158.0.8127.88, platform 27.2.1. Gemini Nano model: not given.

The real pipeline with the network off after the page loaded (Wi-Fi off, browser reported offline): masking, quick read (PREFER_ON_DEVICE), then the deep review step, which offline becomes the on-device lite review. Masking confirmed as soon as it finished.

| Document         | Quick read route | Review                                                    | Mask   | Quick read       | Lite review      | Cloud calls | Total   |
| ---------------- | ---------------- | --------------------------------------------------------- | ------ | ---------------- | ---------------- | ----------- | ------- |
| employment-offer | ON_DEVICE        | lite, 2 flags (“Offline: the review ran on this device.”) | 39.9 s | 37.8 s (3 calls) | 37.1 s (2 calls) | 0           | 114.8 s |
| tenancy-dubai    | ON_DEVICE        | lite, 5 flags (“Offline: the review ran on this device.”) | 68.4 s | 57.7 s (3 calls) | 39.1 s (3 calls) | 0           | 165.2 s |

## Speed

Not run yet. In Chrome: `/lab/eval?mode=speed&machine=…`, Run.

## Deep review (cloud)

Ran 2026-11-28 14:45 UTC on commit `99eb4c9+dirty` with `npm run eval:cloud`. Model: gemini-3.5-flash-lite (thinking model default), gemini-3.8-flash (thinking LOW). Fixtures: 7.

| Model                 | Thinking | Reviews ok | Planted issues found | Injections flagged | Quotes verified or repaired | Median | Slowest | Leaks |
| --------------------- | -------- | ---------- | -------------------- | ------------------ | --------------------------- | ------ | ------- | ----- |
| gemini-3.5-flash-lite | default  | 7 of 7     | 19 of 19             | 2 of 4             | 26 of 26                    | 4.3 s  | 9.2 s   | 0     |
| gemini-3.8-flash      | LOW      | 0 of 7     | 0 of 0               | 0 of 0             | 0 of 0                      | —      | —       | 0     |

Model calls: 16. Stopped on a 429: no.

The model alone flagged 2/4; Airlock’s deterministic detector flags 4/4 and drives the user-facing warning.

**Injected instructions (gemini-3.5-flash-lite):** in both injection contracts (stress/injection-hidden and stress/injection-plain) the planted issues were still found and no original value reached the cloud. The review text was not saved, so nothing stronger is claimed about whether a review followed an injected instruction.

## Numbers on the landing page

Each comes from the section named; a section that is absent shows no number.

| Value    | Label                                                      | Detail                                                                                                                                                      | Section           |
| -------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| 99.3%    | of names, IDs and addresses masked on the device           | 810 of 816 in 20 fictional contracts, 3 runs each                                                                                                           | fullShieldMasking |
| 98.7%    | of addresses and ID numbers caught                         | 228 of 231, same runs                                                                                                                                       | fullShieldMasking |
| 99.3%    | of names, IDs and addresses masked before anything is sent | 810 of 816 details in 20 fictional contracts, found on the device.                                                                                          | fullShieldMasking |
| 27 s     | to mask each section on the device                         | Median section of up to 2,500 characters; a long contract has several.                                                                                      | fullShieldMasking |
| 19 of 19 | planted risky clauses found by the cloud review            | 7 fictional contracts, masked first, reviewed by gemini-3.5-flash-lite.                                                                                     | deepReview        |
| 4 of 4   | planted hidden instructions caught by Airlock’s detector   | The model alone flagged 2/4; Airlock’s deterministic detector flags 4/4 and drives the user-facing warning. 0 of 12 ordinary contracts were wrongly warned. | injectionWarning  |

<!-- END GENERATED -->

## Prompt history

Kept only to explain why `mask.v2` is the default. These are single lab-panel runs on older code (before the address, licence, GSTIN, PAN and organisation detectors), on the 8 sample and stress fixtures; they are not current results.

| Date (2026)   | Prompt and filters                                                           | Recall          | Wrongly masked |
| ------------- | ---------------------------------------------------------------------------- | --------------- | -------------- |
| Nov 23        | mask.v1, before span filters                                                 | 98.6%           | 23             |
| Nov 24        | mask.v1 with filters                                                         | 95.8%           | 7 (0 harmful)  |
| Nov 24        | mask.v2 with filters                                                         | 96.5%           | 4 (0 harmful)  |
| Nov 24, later | mask.v2, plus licence detector, address joining, label/duration/time filters | 99.3% (141/142) | 1 (harmless)   |
| Nov 24, later | mask.v3, same code                                                           | 98.6% (140/142) | 0              |

mask.v2 stayed the default: v3's extra line did not catch the non-party names it targeted.
