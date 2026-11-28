# Airlock evaluation

The full evaluation (every fixture, repeated runs, totals) is produced in prompt 8 and will replace the provisional numbers below. Until then, this file keeps the detailed lab results and their history. The landing page shows only four user-facing results from `web/src/content/measured.json`.

All runs: MacBook Air M3 (16 GB), Chrome 158, the fictional contracts in `shared/fixtures`. Dates and amounts are not scored, because they are detected but not masked by default.

## How the full evaluation runs

Every number from these runs goes to [`docs/proof.json`](proof.json), one section per run, each with the date, commit, command, model and fixture list (`web/src/lab/proof.ts` refuses a section without them). Nothing in it is estimated or typed in.

| Run                                                                                | Command (in `web/`)      | Model calls                                                                                  | Writes                              |
| ---------------------------------------------------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------- | ----------------------------------- |
| Basic shield masking, the 8 sample and stress fixtures                             | `npm run eval:offline`   | none (Gemini Nano unavailable: detectors, pattern addresses, default-masked possible names)  | `basicShieldMasking`                |
| Basic shield masking, the 12 clean contracts                                       | same                     | none                                                                                         | `basicShieldMaskingClean`           |
| Injection warning false positives: 12 clean contracts and the 2 injection fixtures | same                     | none (detector, plus the pipeline with a scripted model that claims an injection everywhere) | `injectionWarning`                  |
| Deep review, each model in `deep_models`, the 7 fixtures with planted issues       | `npm run eval:cloud`     | about 14                                                                                     | `deepReview`                        |
| Harness check with a scripted model                                                | `npm run eval:cloud:dry` | none                                                                                         | `web/.eval/proof.dry-run.json` only |

- **Full shield and Basic shield are never mixed.** Full shield masking (Gemini Nano) is measured by hand in Chrome with lab panel 5; the numbers below are those runs. The Basic shield sections come from the offline run.
- **Clean contracts** (`shared/fixtures/clean`, made by `generate.py` from one table so the truth files are exact): 12 fictional services, employment, NDA, lease, freelance, supplier, SaaS and data-processing contracts from the UAE, UK, US and India, with no hidden instructions. Two discuss AI openly (AI features, automated screening), to test false positives honestly.
- **Deep review run.** Opens `/lab/eval` in Chrome from its own dev server, checks App Check and `cloud_enabled` before any model call, and reads `deep_models`, `deep_thinking` and `deep_timeout_s` from Remote Config (in-code defaults unless the console overrides them; the source of each value is recorded). Each model runs alone (no fallback model, no on-device lite review) on the fixture text masked with its truth file, so the run measures the review, not the masking. Reviews are paced so no model gets more than 5 requests in any minute, counting room for the gateway's own retries; the first 429 stops the whole run and is recorded. A reload during the run never restarts it.

## Lab results, 24 to 26 Nov 2026

| What we measured                      | Result               | Run                           |
| ------------------------------------- | -------------------- | ----------------------------- |
| Masking recall, 8 fictional contracts | 99.3% (141 of 142)   | Nov 24, mask.v2               |
| Addresses and ID numbers              | 100%                 | Nov 24, mask.v2               |
| Wrongly masked words                  | 1, harmless          | Nov 24, mask.v2               |
| Masking time per section, on device   | 18.8 s               | Nov 24, 2,500 characters max  |
| Quick read, 3 sections on device      | 38.4 s (v1: 122.6 s) | Nov 26, quickRead.v2          |
| Planted risky clauses found           | 3 of 3               | Nov 26, tenancy, cloud review |
| Quotes matched to the document        | 5 of 5               | Nov 26, same review           |

The last two rows come from one tenancy review, so they are not shown on the landing page until prompt 8 produces totals across all fixtures.

## Masking history (lab panel 5, all 8 fixtures, chunk 2,500)

| Date          | Prompt and filters                                                           | Recall          | Wrongly masked | Per chunk | Total |
| ------------- | ---------------------------------------------------------------------------- | --------------- | -------------- | --------- | ----- |
| Nov 23        | mask.v1, before span filters                                                 | 98.6%           | 23             | 22 s      | 443 s |
| Nov 24        | mask.v1 with filters                                                         | 95.8%           | 7 (0 harmful)  | 16.8 s    | 337 s |
| Nov 24        | mask.v2 with filters                                                         | 96.5%           | 4 (0 harmful)  | 15.2 s    | 305 s |
| Nov 24, later | mask.v2, plus licence detector, address joining, label/duration/time filters | 99.3% (141/142) | 1 (harmless)   | 18.8 s    | 377 s |
| Nov 24, later | mask.v3, same code                                                           | 98.6% (140/142) | 0              | 18.0 s    | 361 s |

mask.v2 stayed the default: v3's extra line did not catch the non-party names it targeted. Addresses and IDs were 100% in both of the last two runs.

## What these results mean

- Masking runs entirely on the device. In the Nov 26 tenancy test, the cloud review received the contract with its people, organisations, addresses and numbers replaced by placeholders, apart from the one leak described below.
- Every address and ID number was caught. The details that slip through are names that appear only once in a document. The persistent miss is "Helen Achterberg" (stress/injection-plain), a non-party contact named once, missed in every run of every prompt version. "Sunita Mehra" (employment-fixed-term) is missed in some runs.
- A shorter quick read prompt (v2) cut the on-device quick read from 122.6 to 38.4 seconds on the same contract.

## Limits

Small test set: 8 fictional contracts, single runs, one machine, so run-to-run noise is as large as some differences shown. In one Nov 26 run a bank name the model missed reached the cloud; a bank-name detector added the same day now masks it, checked by replaying that document. Single-word names cannot be caught by the safety net, so Airlock asks you to review the masking before anything is sent.
