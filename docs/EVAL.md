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

| Run                                         | How (in `web/`)                                                                                    | Model calls                               | Writes                                    |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------- |
| Basic shield masking and injection warnings | `npm run eval:offline`                                                                             | none                                      | `basicShieldMasking*`, `injectionWarning` |
| Full shield masking, 3 runs of 20 fixtures  | `npm run dev`, then in Chrome `/lab/eval?mode=mask&machine=…&nano=…`, click Run (about 40 minutes) | on the device only                        | `fullShieldMasking`                       |
| Offline run, 2 documents                    | same, `mode=offline`; turn Wi-Fi off when the page asks                                            | on the device only                        | `offlineRun`                              |
| Speed, 2 documents, 2 scenarios             | same, `mode=speed` (cloud switched off for the run)                                                | on the device only                        | `speed`                                   |
| Deep review, each model in `deep_models`    | `npm run eval:cloud` (checks App Check and `cloud_enabled` first; paced under 5 requests a minute) | 14 with two models (at most 3 per review) | `deepReview`                              |
| Harness check with a scripted model         | `npm run eval:cloud:dry`                                                                           | none                                      | `web/.eval/proof.dry-run.json` only       |
| Regenerate the tables below                 | `npm run eval:doc` (every run above also does this)                                                | none                                      | this file                                 |

The on-device runs cannot be scripted: automated Chrome has no Gemini Nano. The page posts its results to the development server, which stamps the time and commit itself. `npm test` fails if the offline sections no longer match a fresh run of the code, or if the tables below no longer match `proof.json`.

## Limits

Small test set: 20 fictional contracts, one machine. Gemini Nano's output varies between runs, which is why the Full shield is run three times and the spread reported. Single-word names cannot be caught by the name safety net, so Airlock asks the person to review the masking before anything is sent. Full shield and Basic shield numbers are never mixed.

<!-- BEGIN GENERATED from docs/proof.json by `npm run eval:doc`; do not edit by hand -->

## Full shield masking (Gemini Nano, on the device)

Not run yet. In Chrome with Gemini Nano: `npm run dev`, then open `/lab/eval?mode=mask&machine=…` and click Run (about 40 minutes, no cloud call).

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

## Offline run (network off after load)

Not run yet. In Chrome: `/lab/eval?mode=offline&machine=…`, Run, then Wi-Fi off when asked.

## Speed

Not run yet. In Chrome: `/lab/eval?mode=speed&machine=…`, Run.

## Deep review (cloud)

Not run yet: `npm run eval:cloud` (14 model calls with the current two-model chain).

## Numbers on the landing page

Each comes from the section named; a section that is absent shows no number.

| Value   | Label                                                    | Detail                                                                     | Section                 |
| ------- | -------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------- |
| 97.7%   | of details masked even without the on-device model       | Basic shield, by pattern: 127 of 130 in 12 fictional contracts.            | basicShieldMaskingClean |
| 0 of 12 | ordinary contracts wrongly warned of hidden instructions | The warning needs code to find the instruction, not a model’s word for it. | injectionWarning        |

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
