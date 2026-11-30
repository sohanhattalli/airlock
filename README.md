# Airlock

**Airlock: understand a contract before you sign it, without it leaving your device.**

[Live demo](https://airlock-54a73.web.app) · [Demo video](https://youtu.be/Oek5wS42AFw) · [![Licence: Apache-2.0](https://img.shields.io/badge/licence-Apache--2.0-blue.svg)](LICENSE)

> Airlock helps you understand a document. It is not legal advice.

![The Airlock landing page: a fictional tenancy agreement with the names, passport number, address and bank account replaced by placeholder chips, and a ticket showing that only placeholders are sent to the cloud.](docs/screenshots/landing-1440-dark-reduced-fold.jpg)

## Try it in 20 seconds

1. Open <https://airlock-54a73.web.app> in Chrome on a desktop.
2. Click **Try a sample contract** and pick the Dubai tenancy.
3. Watch the names, IDs and addresses turn into placeholders on the Shield screen. Check them, then click **Looks right, continue**.
4. Read the quick read, then ask for the full review. The airlock dialog shows the exact masked text before anything is sent.
5. Open **Privacy receipt** to see every model call, where it ran and the exact payload.

Masking on the device takes tens of seconds, not milliseconds (see [Measured results](#measured-results)). Without Gemini Nano (for example in Safari or Firefox), Airlock runs in **Basic shield**: pattern detectors only, with possible names masked by default.

## The problem and who it is for

Renters, new hires and freelancers are handed a tenancy contract, job offer or services agreement and asked to sign it soon. Asking an AI model to explain it is the obvious move, but it means pasting their name, passport or ID number, home address and bank details into a cloud service. Airlock is for that moment: it lets them read the contract with a strong cloud model while their identifying details stay in the browser. It explains clauses and suggests questions to ask; it does not judge whether a contract is lawful.

## How it works

```mermaid
flowchart LR
  subgraph device["On this device (Chrome)"]
    A["Contract text<br/>(paste, .txt or .pdf)"] --> B["Detectors + Gemini Nano<br/>mask names, IDs, addresses"]
    B --> C["Entity map<br/>real value to placeholder"]
    B --> D["Masked text<br/>[PERSON_1], [ID_1] ..."]
    D --> E["Shield review<br/>person checks the masking"]
    E --> Q["Quick read<br/>Gemini Nano"]
    E --> G["Gateway<br/>leak check + ledger"]
    Q -. "cloud fallback,<br/>after approval" .-> G
    R["Review with placeholders"] --> U["Unmask in the browser"]
    C --> U
    U --> V["Results + privacy receipt"]
  end
  subgraph cloud["Cloud (Firebase AI Logic)"]
    M["gemini-3.5-flash-lite<br/>deep review, chat,<br/>quick read fallback"]
  end
  G -- "masked text only" --> M
  M -- "answer with placeholders" --> R
```

The raw contract and the entity map never cross the line. The gateway checks every outgoing prompt for original values from the entity map and refuses to send it if it finds one. Dates and money amounts are detected but left visible by default, because the review needs them; the person can mask them on the Shield screen.

## How Airlock uses Firebase AI Logic hybrid inference

Every model call goes through one module, [`web/src/core/gateway.ts`](web/src/core/gateway.ts), which creates one model instance per step with `getGenerativeModel` from `firebase/ai` and reads the route actually used from `response.inferenceSource` on every response ([`gateway.ts:815`](web/src/core/gateway.ts#L815), compared against the `InferenceSource` constants in [`route.ts:5-9`](web/src/core/route.ts#L5-L9)). The route is written to the ledger and shown in the receipt.

| Step                                                                   | Inference mode                                                                     | Why                                                                                                                                                                                                                                                                                                 | Source                                                                                                                                                                                         |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mask (and the name safety net)                                         | `ONLY_ON_DEVICE`                                                                   | It reads the raw contract, so it must never reach the cloud. If a response reports any route other than on-device, it is discarded and the step fails.                                                                                                                                              | [`gateway.ts:261-270`](web/src/core/gateway.ts#L261-L270), route check [`gateway.ts:913-917`](web/src/core/gateway.ts#L913-L917)                                                               |
| Quick read, sections that start before the person approves the masking | `ONLY_ON_DEVICE`                                                                   | It starts while the person is still checking the masking. Until they approve, nothing may reach the cloud, so the gateway runs it on the device only.                                                                                                                                               | [`pipeline.ts:477-483`](web/src/core/pipeline.ts#L477-L483), [`gateway.ts:978-981`](web/src/core/gateway.ts#L978-L981)                                                                         |
| Quick read, after approval                                             | `PREFER_ON_DEVICE` (`ONLY_ON_DEVICE` when `cloud_enabled` is false)                | Free and offline where Gemini Nano exists; the cloud fallback (`cloud_model_fast`) reaches other browsers. Input is masked text only.                                                                                                                                                               | [`gateway.ts:271-281`](web/src/core/gateway.ts#L271-L281), kill switch [`gateway.ts:383-387`](web/src/core/gateway.ts#L383-L387)                                                               |
| Deep review                                                            | `ONLY_IN_CLOUD`, with Airlock's own on-device lite review as the explicit fallback | Needs whole-document reasoning. Offline or after a network failure, Airlock runs a labelled lite review on the device itself. If every model is busy, too slow or out of quota for the day, Airlock stops with that message and offers the lite review as a choice. The SDK's fallback is not used. | [`gateway.ts:282-295`](web/src/core/gateway.ts#L282-L295), fallback [`deepReview.ts:112`](web/src/core/deepReview.ts#L112) and [`deepReview.ts:130-148`](web/src/core/deepReview.ts#L130-L148) |
| Lite review                                                            | `ONLY_ON_DEVICE`                                                                   | The fallback review: per section, on Gemini Nano, labelled "Lite review" with its reason.                                                                                                                                                                                                           | [`gateway.ts:296-305`](web/src/core/gateway.ts#L296-L305)                                                                                                                                      |
| Follow-up chat                                                         | `ONLY_IN_CLOUD`, with a per-model inactivity timeout                               | Multi-turn chat is not supported on the device. Each model gets `deep_timeout_s` for the first text and for every gap between streamed pieces, then the request is aborted and the next model is tried.                                                                                             | [`gateway.ts:306-316`](web/src/core/gateway.ts#L306-L316), timeout [`gateway.ts:1225-1232`](web/src/core/gateway.ts#L1225-L1232)                                                               |

The early quick read is decided per section when the section starts: [`pipeline.ts:477`](web/src/core/pipeline.ts#L477) captures whether the masking has been approved yet, and a section that started before approval stays on-device even if it finishes afterwards. Approval sets that flag to false in [`pipeline.ts:629-635`](web/src/core/pipeline.ts#L629-L635).

**Why not `PREFER_IN_CLOUD` for the deep review.** Airlock first used `PREFER_IN_CLOUD`. The SDK falls back to the device on any fetch error, including quota errors (HTTP 429). In testing, that hid cloud failures and silently ran the heavy whole-document review prompt on Gemini Nano. The deep review now asks for `ONLY_IN_CLOUD` ([`gateway.ts:283-285`](web/src/core/gateway.ts#L283-L285)), and Airlock decides the fallback itself: a lite review with a smaller prompt, a banner that says why it ran, and a ledger entry. If the SDK ever reports an on-device route for the deep review anyway, Airlock relabels it as a lite review ([`deepReview.ts:150-155`](web/src/core/deepReview.ts#L150-L155)).

**Model chain.** Cloud models come from Remote Config. In production `deep_models` is `gemini-3.5-flash-lite`. `gemini-3.8-flash` at LOW thinking was tested on 28 Nov 2026 on the free tier and did not complete within 35 s in any of 7 attempts ([EVAL.md](docs/EVAL.md#deep-review-cloud)). The chain code is kept, so Remote Config can list more models:

- HTTP 500 or 503: retried once on the same model after about 2 s ([`gateway.ts:846-857`](web/src/core/gateway.ts#L846-L857)).
- HTTP 429: never retried on the same model; the next model in the chain is tried. A per-day quota also puts that model on a skip list until the quota resets ([`gateway.ts:858-860`](web/src/core/gateway.ts#L858-L860), [`modelSkips.ts`](web/src/core/modelSkips.ts)).
- No answer within `deep_timeout_s`: the call is abandoned and the next model is tried ([`gateway.ts:798-806`](web/src/core/gateway.ts#L798-L806)).
- Remote Config is re-fetched at most every 5 minutes in production ([`config.ts:24-26`](web/src/firebase/config.ts#L24-L26)), and the gateway reads `cloud_enabled` before every cloud attempt, including retries ([`gateway.ts:793-795`](web/src/core/gateway.ts#L793-L795)), so the kill switch takes effect within minutes.

## Why hybrid is essential here

The cloud model writes a much better whole-contract review than the on-device model, and the on-device model is the only one Airlock can let see the raw contract. Neither works alone: on-device only would give a weaker review, and cloud only would send the person's identity with every request. Hybrid inference lets each model do the part it can be trusted with, and lets the app keep working offline with the lite review.

## Other Firebase products and why

- **App Check** (reCAPTCHA Enterprise, limited-use tokens): initialised before any other Firebase module ([`appCheck.ts`](web/src/firebase/appCheck.ts), [`ai.ts:10`](web/src/firebase/ai.ts#L10)). Enforced in the Firebase console for Firebase AI Logic and Cloud Firestore, so only the real app can spend the model quota or read and write reviews.
- **Remote Config**: model names, limits and the kill switch, without a redeploy. Production values (template version 5, the same as the in-code defaults in [`configDefaults.ts:4-27`](web/src/core/configDefaults.ts#L4-L27)):

  | Key                         | Production value        | Purpose                                                          |
  | --------------------------- | ----------------------- | ---------------------------------------------------------------- |
  | `cloud_model_fast`          | `gemini-3.5-flash-lite` | Quick read cloud fallback; first chat model                      |
  | `deep_models`               | `gemini-3.5-flash-lite` | Deep review and chat models, in order                            |
  | `deep_thinking`             | `gemini-3.8-flash:LOW`  | Thinking level per deep model, used only if that model is listed |
  | `deep_timeout_s`            | `35`                    | Seconds before a deep or chat model is abandoned                 |
  | `cloud_enabled`             | `true`                  | Kill switch for every cloud route                                |
  | `chunk_chars`               | `2500`                  | Largest section sent to Gemini Nano, in characters               |
  | `max_doc_chars`             | `60000`                 | Largest document accepted                                        |
  | `ondevice_max_input_tokens` | `6000`                  | Safety budget below the on-device input limit                    |
  | `max_chat_turns`            | `10`                    | Follow-up questions per review                                   |
  | `prompt_version`            | `v1`                    | Deep review and chat prompt set                                  |

- **Anonymous Authentication**: each browser gets an anonymous user, so saved reviews belong to someone without asking for an account ([`auth.ts`](web/src/firebase/auth.ts)).
- **Cloud Firestore**: History. Each review is stored at `users/{uid}/reviews/{reviewId}` with exactly these fields: `title`, `createdAt`, `updatedAt`, `shieldLevel`, `maskedText`, `quickRead`, `deepReview`, `receiptSummary`, `promptVersion`. That includes the masked contract text (with placeholders, not real values). The raw contract, the entity map (real names and their placeholders) and the full ledger stay in IndexedDB on the device ([`localStore.ts`](web/src/core/localStore.ts)) and are never written to Firestore.
- **Hosting**: serves the built app with a Content-Security-Policy that allows connections only to the Firebase and reCAPTCHA endpoints the app uses ([`firebase.json`](firebase.json)).

## Privacy protections and how they are enforced

These are enforced in code and covered by tests. They reduce what leaves the device; they do not make masking perfect (see [Limits](#limits-designed-around)).

- **One gateway.** Only [`gateway.ts`](web/src/core/gateway.ts) may import `getGenerativeModel`; ESLint fails any other file that does ([`eslint.config.js:33-47`](web/eslint.config.js#L33-L47)). Only [`deviceStatus.ts`](web/src/core/deviceStatus.ts) may read Chrome's `LanguageModel` API, and only `availability()` ([`eslint.config.js:49-81`](web/eslint.config.js#L49-L81)).
- **Leak check.** Before any call, the gateway refuses a prompt that still contains an original value from the current entity map (`LeakError`), and records the refusal ([`gateway.ts:768-771`](web/src/core/gateway.ts#L768-L771); chat checks the whole payload each turn, [`gateway.ts:1283-1284`](web/src/core/gateway.ts#L1283-L1284)).
- **Raw input only on the device.** Masking is the only step allowed to see raw text (`allowRaw`, refused for any other step at [`gateway.ts:1016-1023`](web/src/core/gateway.ts#L1016-L1023)). Its response is discarded unless it reports an on-device route ([`gateway.ts:913-917`](web/src/core/gateway.ts#L913-L917)). In a browser without the on-device API, every `ONLY_ON_DEVICE` call is refused before any model is called and recorded as "blocked, nothing sent" ([`gateway.ts:1030-1034`](web/src/core/gateway.ts#L1030-L1034)).
- **Name safety net.** After masking, capitalised sequences of 2 to 4 words that are still visible are listed ([`nameCandidates.ts:105`](web/src/core/nameCandidates.ts#L105)). In Full shield, Gemini Nano answers yes or no for each; confirmed names are masked and the rest are shown as "possible name". In Basic shield, every candidate is masked by default with a one-click Unmask ([`shield.ts:81-101`](web/src/core/shield.ts#L81-L101)). Before anything is sent in Basic shield, any name-like text still visible must be masked or sent with an explicit **Send anyway**, which the ledger and receipt record as a count, never the names ([`ShieldScreen.tsx:109-121`](web/src/ui/screens/ShieldScreen.tsx#L109-L121), [`NamesGate.tsx`](web/src/ui/screens/NamesGate.tsx)).
- **Organisation and address detectors.** Deterministic, no model: organisations with a legal suffix or "Bank" ([`detectors.ts:338`](web/src/core/detectors.ts#L338)) and street addresses from units, PO boxes, numbered streets and named towers ([`detectors.ts:445`](web/src/core/detectors.ts#L445)), alongside emails, phones, IBANs, cards, national IDs, passports, licence numbers and URLs.
- **Hidden-instruction detector.** [`injection.ts:48`](web/src/core/injection.ts#L48) finds sentences in the contract that name an AI or review software and tell it what to do. Only this detector can raise the "Hidden instruction found" warning; a model flag that claims a hidden instruction the detector did not find is dropped and logged ([`deepReview.ts:171-197`](web/src/core/deepReview.ts#L171-L197)).
- **Firestore write guard and rules.** Every review is leak-scanned with the gateway's own check before it is written ([`cloudStore.ts:102-126`](web/src/core/cloudStore.ts#L102-L126)), and [`firestore.rules`](firestore.rules) accepts only the owner and exactly the nine listed fields.
- **Tests.** [`gateway.test.ts`](web/src/core/gateway.test.ts) and [`deviceGuard.test.ts`](web/src/core/deviceGuard.test.ts) cover the leak check, raw-route check and the block without the on-device API. [`privacy.test.ts`](web/src/ui/session/privacy.test.ts) runs all 20 fixtures through the pipeline and fails if any truth value appears in a cloud payload or in what is saved to Firestore. [`tests/rules`](web/tests/rules) tests the Firestore rules in the emulator. `npm run build` fails if the production bundle contains the test model, the `/lab` pages or an App Check debug token ([`check-build.mjs`](web/scripts/check-build.mjs)).

### Two findings

1. In Firebase AI Logic JS SDK 13.4.0 we observed that `ONLY_ON_DEVICE` requests were sent to the cloud in browsers without the on-device API, including raw text for masking. Airlock blocks these calls in its own gateway before anything is sent. This is behaviour we observed, not documented SDK behaviour. Verified live on Safari: the on-device steps show "blocked, nothing sent" in the receipt.
2. Passing `import.meta.env` whole into the config made Vite ship the App Check debug token in production builds. We now read keys one at a time ([`viteEnv.ts`](web/src/firebase/viteEnv.ts)), and the build fails if the token ever appears. Nothing was deployed with it.

## Measured results

All numbers come from [`docs/EVAL.md`](docs/EVAL.md), which is generated from [`docs/proof.json`](docs/proof.json). Every run was on 28 Nov 2026, on 20 fictional contracts (8 sample and stress contracts, 12 clean contracts). On-device runs used a MacBook Air M3 (16 GB) with Google Chrome 158.0.8127.88 and Gemini Nano. Dates and amounts are not scored, because they are not masked by default.

### Full shield (Chrome with Gemini Nano)

Detectors, Gemini Nano extraction (`mask.v2`) and the name safety net, all `ONLY_ON_DEVICE`, 3 runs of each contract.

| Contracts             | Recalled (all runs) | Recall | Run 1 / 2 / 3         | Harmful false positives | Spread across runs                            |
| --------------------- | ------------------- | ------ | --------------------- | ----------------------- | --------------------------------------------- |
| Sample and stress (8) | 423 of 426          | 99.3%  | 99.3% / 99.3% / 99.3% | 1 (in run 3)            | 0 points                                      |
| Clean (12)            | 387 of 390          | 99.2%  | 98.5% / 100% / 99.2%  | 0                       | 1.5 points overall, 20 points on one document |

The harmful false positive: the heading "PARTIES" in one tenancy contract was masked as a person in one run. Masking time: 99 sections, median 26.7 s per section, slowest 93.7 s.

### Basic shield (detectors only, no model)

As in Safari or any browser without Gemini Nano. One deterministic run.

| Contracts             | Recalled   | Recall | False positives (harmful) |
| --------------------- | ---------- | ------ | ------------------------- |
| Sample and stress (8) | 137 of 142 | 96.5%  | 0 (0)                     |
| Clean (12)            | 127 of 130 | 97.7%  | 7 (0)                     |

Missed in Basic shield: four organisations without a legal suffix, one single-word name, and parts of three addresses.

### Cloud deep review

7 fictional contracts with planted risky clauses, masked first. Thinking level: model default for Flash-Lite, LOW for 3.8 Flash. Timeout 35 s.

| Model                  | Reviews completed | Planted issues found | Quotes verified | Median | Slowest | Leaks |
| ---------------------- | ----------------- | -------------------- | --------------- | ------ | ------- | ----- |
| gemini-3.5-flash-lite  | 7 of 7            | 19 of 19             | 26 of 26        | 4.3 s  | 9.2 s   | 0     |
| gemini-3.8-flash (LOW) | 0 of 7            | none                 | none            | none   | none    | 0     |

### Offline run

Wi-Fi off after the page loaded. The deep review step became the on-device lite review. 0 cloud calls.

| Document         | Masking | Quick read | Lite review | Total   |
| ---------------- | ------- | ---------- | ----------- | ------- |
| employment-offer | 39.9 s  | 37.8 s     | 37.1 s      | 114.8 s |
| tenancy-dubai    | 68.4 s  | 57.7 s     | 39.1 s      | 165.2 s |

These are the honest waits on this machine: masking and the on-device quick read each take tens of seconds, while the cloud review takes a few seconds once sent. The speed run that times the online wait after **Looks right, continue** has not been run yet.

### Hidden instructions

| Set                     | Result                                              |
| ----------------------- | --------------------------------------------------- |
| Clean contracts (12)    | 0 of 12 warned; 0 sentences flagged by the detector |
| Injection contracts (2) | 4 of 4 planted instructions detected; 2 of 2 warned |

The model alone flagged 2/4; Airlock's deterministic detector flags 4/4 and drives the user-facing warning. The clean-contract check used a scripted model that claims an injection everywhere, to test the worst case; Gemini Nano's own false-claim rate was not measured.

**Limitations, in one sentence:** recall is below 100 percent in both shields on a small set of fictional contracts from one machine, so Airlock always shows the masked document on the Shield screen, where the person can unmask a wrong item or select missed text and mask it, before anything is sent.

## Design

The concept is a lit document in a dark, quiet room: the contract is the brightest object on screen, and everything else stays calm so two moments stand out. **The decrypt**: each detected detail is swept, then scrambles into its placeholder chip in under 500 ms. **The airlock crossing**: when the person sends the masked text, a packet leaves the device zone, passes a leak-check scan in the chamber, reaches the cloud, and comes back with placeholders turning into the real names on the device.

![The airlock dialog during the deep review: the device zone keeps 19 details, the chamber shows "0 original values found", and the cloud zone sees placeholders only. Captured in the end-to-end test run with the scripted test model.](docs/screenshots/app/6-airlock-crossing-1440-dark.jpg)

**The 3D airlock story.** Under the landing hero, a pinned, scroll-driven three.js scene ([`web/src/ui/landing/airlock3d/`](web/src/ui/landing/airlock3d/)) tells the same story in four beats: "Your contract.", "Your identity stays on this device.", "Only placeholders cross the line.", "The answer comes home." It is a lazy chunk that loads on the visitor's first scroll, only on screens at least 768 px wide with a hardware GPU and motion allowed. Phones and reduced motion get still images rendered from the same scene, with the same captions. Measured on a MacBook Air M3 with the production build: Lighthouse desktop performance 99, mobile 81, and 60 fps while scrolling the story ([DESIGN.md, section 10](docs/DESIGN.md#10-the-3d-airlock-story)).

Gemini Nano shares the GPU with the page, so heavy effects pause while it runs: every gateway call that may use the device model raises a busy signal ([`inferenceBusy.ts`](web/src/ui/motion/inferenceBusy.ts), [`busyGateway.ts`](web/src/ui/motion/busyGateway.ts)), and both landing page WebGL effects (the hero light rays and the 3D story) stop drawing while it is up. Details in [`docs/DESIGN.md`](docs/DESIGN.md).

## Limits designed around

| Limit                                                                               | How the design responds                                                                                                                                                                              |
| ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Masking recall is below 100 percent                                                 | The Shield screen shows every masked item before anything is sent; one click unmasks, a selection can be masked with "Mask as". The airlock dialog shows the exact text that will be sent.           |
| Single-word names in Basic shield are not caught by the name safety net             | The Shield review step, and the Basic shield check before sending.                                                                                                                                   |
| Basic shield masks some job titles and place names as possible names                | They are listed as "Possible names: masked, check these" with one-click Unmask.                                                                                                                      |
| Basic shield misses organisations without a legal suffix and some partial addresses | Same review step; the receipt states when anything was sent unmasked by the person's choice.                                                                                                         |
| Free-tier cloud quotas                                                              | Per-day quotas skip the model until reset. When every model is out for the day, busy or too slow, the person is told and offered the on-device lite review. Masking and the quick read keep working. |
| Gemini Nano availability and download size                                          | A first-visit panel downloads the model with progress, or continues in Basic shield. On-device-only steps are blocked, not sent, where the model is missing.                                         |
| On-device input limit                                                               | Documents are split on paragraph boundaries into sections of at most 2,500 characters; nothing is truncated.                                                                                         |
| Masking takes tens of seconds                                                       | A progress rail with a seconds counter, sections shown as they finish, and the quick read starting on the device while the person checks the masking.                                                |
| Receipt counts are not refreshed after a chat turn                                  | Known gap. Every chat call is still written to the ledger with its exact payload.                                                                                                                    |
| History needs a connection                                                          | Saved reviews live in Firestore. The review in progress and its receipt work offline.                                                                                                                |

## Run it locally

Requirements: Node.js 26 (the version CI uses), desktop Chrome with Gemini Nano available (check `chrome://on-device-internals`), and the Firebase CLI. Java is needed only for the Firestore rules tests.

1. **Firebase project.** Create a project and a web app. Enable Firebase AI Logic with the Gemini Developer API, App Check with a reCAPTCHA Enterprise key, Anonymous sign-in in Authentication, Cloud Firestore, Remote Config and Hosting.
2. **Environment.** `cp web/.env.example web/.env.local` and fill in the web app config and `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY`. Never commit `.env.local`.
3. **App Check debug token.** Run the dev server once; the browser console prints a debug token. Register it in the Firebase console under App Check, Apps, Manage debug tokens. To reuse a registered token (for example in automated browsers), add `VITE_FIREBASE_APPCHECK_DEBUG_TOKEN=<token>` to `web/.env.local`. It is read only in development builds, and the production build fails if it appears.
4. **Remote Config.** Optional: the app runs on the in-code defaults. To control the app remotely, add the keys from the table above with the same values.
5. **Run.**

   ```sh
   cd web
   npm install
   npm run dev
   ```

6. **Checks.**

   ```sh
   npm run typecheck
   npm run lint
   npm test
   npm run test:rules   # Firestore rules in the emulator (Java + Firebase CLI)
   npm run e2e:app      # with npm run dev running: the screens end to end, scripted test model
   ```

7. **Deploy** (from the repository root, Firebase CLI signed in, with `web/.env.local` filled in): `npm run deploy` runs the type check, tests, rules tests and build, checks that the build carries the Firebase settings ([`check-deploy-config.mjs`](web/scripts/check-deploy-config.mjs); Vite inlines them at build time, so a build without `web/.env.local` would deploy a site whose screens cannot start Firebase), then deploys Hosting and Firestore rules.
8. **Evaluation** (in `web/`):

   | Run                                                  | Command                                                                                                  |
   | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
   | Basic shield masking and hidden-instruction warnings | `npm run eval:offline`                                                                                   |
   | Full shield masking, offline run, speed              | `npm run dev`, then in Chrome open `/lab/eval?mode=mask` (or `mode=offline`, `mode=speed`) and click Run |
   | Cloud deep review                                    | `npm run eval:cloud` (`npm run eval:cloud:dry` checks the harness without calling a model)               |
   | Regenerate `docs/EVAL.md` from `docs/proof.json`     | `npm run eval:doc`                                                                                       |

## Project structure

| Path                                | Contents                                                                                                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `web/src/core`                      | The pipeline, gateway, detectors, ledger and storage, in plain TypeScript with no React                                   |
| `web/src/firebase`                  | Firebase, App Check, AI Logic, Remote Config, Auth and Firestore setup                                                    |
| `web/src/ui`                        | Screens, components, motion and theme                                                                                     |
| `web/src/lab`                       | Diagnostics and the evaluation harness (development builds only)                                                          |
| `shared/prompts`                    | Versioned prompt files (`mask.v2.txt`, `deepReview.v1.txt`, ...)                                                          |
| `shared/schemas`, `shared/fixtures` | Response schemas; fictional contracts with truth files                                                                    |
| `docs/`                             | [Specification](docs/SPEC.md), [architecture](docs/ARCHITECTURE.md), [design](docs/DESIGN.md), [evaluation](docs/EVAL.md) |

## Built during the hackathon

Airlock was built for the #BuildHybridAI 2026 hackathon. The first commit is dated 22 Nov 2026; the full history is in this repository.

Built by Sohan Hattalli, with Claude Code as a coding assistant. All design decisions, testing and evaluation runs were directed and verified by the author.

## Credits

Third-party components, fonts and libraries are listed in [CREDITS.md](CREDITS.md).

## What is next

- Photo input: one photo of a page, transcribed `ONLY_ON_DEVICE` (the step is already defined in the gateway; the screen is not built).
- A wider evaluation: the speed run, more machines and more contracts, and Gemini Nano's own rate of false hidden-instruction claims.
- Close the known gaps: refresh the receipt counts after chat, and show saved History offline.

## Disclaimer and licence

Airlock helps you understand a document. It is not legal advice. It does not say whether a clause is lawful or what you should do. Every contract, name, ID and account number in this repository is fictional.

Licensed under the [Apache License 2.0](LICENSE), except the adapted React Bits components in `web/src/ui/vendor/reactbits/`, which stay under their own MIT + Commons Clause licence ([`LICENSE.md`](web/src/ui/vendor/reactbits/LICENSE.md)). See [CREDITS.md](CREDITS.md).
