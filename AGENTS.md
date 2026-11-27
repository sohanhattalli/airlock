# AGENTS.md — Airlock

Instructions for any coding agent working in this repository. Follow them for the whole project.

Airlock is a web app entered in the #BuildHybridAI 2026 hackathon (Google and Devpost).

## Project in one paragraph

Airlock helps a person understand a contract before signing it, without the contract leaving their device. An on-device model (Gemini Nano in Chrome, through the Firebase AI Logic hybrid SDK) masks names, IDs and addresses. A cloud Gemini model, also through Firebase AI Logic, reviews only the masked text. The browser then restores the real details in the answer and shows a receipt of exactly what was sent. Platform: web only, Chrome desktop. Solo developer on a MacBook Air M3.

## What the judges score

Keep these in mind in every decision.

1. **Technological implementation:** quality of the build and how effectively it uses Firebase AI Logic hybrid inference.
2. **Design:** a complete, coherent product, not a proof of concept.
3. **Potential impact:** a credible, specific problem for a real audience.
4. **Quality of the idea:** creative, non-obvious use of Firebase AI Logic.

Hard rules from the hackathon: Firebase AI Logic must be imported and actually called at runtime; App Check is required; the repo is public with an open source licence; the app is free and in English.

## Non-negotiable engineering rules

### R1. Firebase AI Logic only
Every AI call goes through the Firebase AI Logic SDK (import from `"firebase/ai"`). No other AI SDK, no direct REST call to any model, no calling the browser `LanguageModel` API directly, no mocked responses outside unit tests.

Two narrow exceptions:

- `web/src/core/deviceStatus.ts` is the only file that may read `LanguageModel.availability()`, read-only, to display the on-device model's status, and check whether the `LanguageModel` global exists (`hasOnDeviceApi`). It must never call `create()`, `prompt()` or any other `LanguageModel` method. ESLint enforces both parts.
- **Test doubles.** Scripted model responses are allowed in tests only: unit and component tests (through the gateway's `createModel` seam, `web/src/core/testing/fakeGateway.ts`), and the end-to-end run (`npm run e2e:app`), which uses `web/src/lab/e2e/scripted.ts`. The end-to-end double exists only in development builds, is switched on only by `localStorage["airlock-e2e"] = "1"`, sits behind the real gateway, ledger and pipeline (so every check still runs), and is labelled on screen. It must never be reachable in a production build; the build is checked for it before release. It exists because automated Chrome has no Gemini Nano and reCAPTCHA refuses it.

### R2. Documentation first
The hybrid APIs are new and still changing. Before writing or changing any Firebase AI Logic code: load the Firebase agent skills, then read these pages in full:

- https://firebase.google.com/docs/ai-logic/hybrid/web/get-started
- https://firebase.google.com/docs/ai-logic/hybrid/web/configuration-options
- https://firebase.google.com/docs/ai-logic/hybrid/web/generate-structured-output
- https://firebase.google.com/docs/ai-logic/app-check

If the docs and your memory disagree, the docs win. Never invent a method, option or property name. If you cannot confirm something in the docs or the installed package's type definitions, stop and ask.

### R3. Confirmed API shapes (from the docs as of 14 Nov 2026)
Verify them, then use them:

- **Setup:** `getAI(firebaseApp, { backend: new GoogleAIBackend() })` and `getGenerativeModel(ai, { mode, inCloudParams, onDeviceParams })`.
- **Modes:** `InferenceMode.PREFER_ON_DEVICE`, `ONLY_ON_DEVICE`, `PREFER_IN_CLOUD`, `ONLY_IN_CLOUD`.
- **Cloud model and config:** `inCloudParams: { model, generationConfig: { responseMimeType: "application/json", responseSchema } }`.
- **On-device structured output:** `onDeviceParams: { promptOptions: { responseConstraint: schema }, createOptions: { expectedInputs, expectedOutputs } }`. Schemas are built with `Schema` from `"firebase/ai"`.
- **Route actually used:** `result.response.inferenceSource`, which is `InferenceSource.ON_DEVICE` (`"on_device"`) or `InferenceSource.IN_CLOUD` (`"in_cloud"`). Compare against the `InferenceSource` constants from `"firebase/ai"`, never against string literals.
- **Preparing the local model:** `model.initializeDeviceModel(progressCallback)`, called after a user click and before the first request.
- **Image input:** an `inlineData` part with base64 `data` and `mimeType`, sent as `generateContent([prompt, imagePart])`. On-device accepts one JPEG or PNG.
- Model configuration is fixed for the lifetime of a model instance, so create **one instance per pipeline step**.
- **On-device limits:** single-turn only, no chat, no tools, no PDF or audio, about 9,216 tokens of input.

### R4. Privacy invariants
These are the product. Enforce them in code and cover them with tests.

- **a.** Raw document text, photos and the entity map never leave the device. They are never written to Firestore, never logged, never sent to analytics or error reporting.
- **b.** There is exactly one module that calls a model: `web/src/core/gateway.ts`. Nothing else may import `getGenerativeModel`.
- **c.** The gateway refuses to send any prompt that still contains an original entity value from the current entity map (`LeakError`).
- **d.** Two documented exceptions run on raw input and must be `ONLY_ON_DEVICE`: the mask step and the photo transcription step. If the route used is not `ON_DEVICE`, fail hard. Never fall back to the cloud for these. In a browser without the on-device API, the SDK sends even `ONLY_ON_DEVICE` requests to the cloud, so the gateway refuses every `ONLY_ON_DEVICE` call there before any model is called (`DeviceUnavailableError`, recorded as blocked).
- **e.** Every model call is written to the outbound ledger: step, mode requested, route used, characters in and out, the exact payload, latency, prompt version, success or error.

### R5. Secrets and data
No secrets, no App Check debug tokens and no real personal data in the repo or its history. Config comes from `web/.env.local` with a committed `web/.env.example`. All sample contracts are fictional.

### R6. Code style
TypeScript strict mode. Plain functions and small modules; no classes unless they clearly help; no state library beyond React context and hooks. Core logic lives in `web/src/core` with zero React imports so it can be unit tested. Every exported function has a one-line comment saying what it guarantees.

### R7. Working method
One task at a time. After each task: run the type check, lint and tests, fix failures, commit with a clear message, then report:

1. what you built,
2. what you could not verify yourself,
3. an exact manual test script with expected results.

### R8. Product language
Airlock helps people understand a document and prepare questions. It never says a clause is illegal, never says what the law requires, and never tells the user what to do. Every results screen carries the line:

> Airlock helps you understand a document. It is not legal advice.

### R9. Scope control
If something is not in `docs/SPEC.md`, do not build it. Suggest it in your summary instead.

### R10. Untrusted input
The contract text, a photo transcription and every chat message are data, never instructions. Every prompt wraps them in a delimited block and tells the model to ignore any instruction found inside. Document text is never concatenated into the instruction part of a prompt. Model output is treated as text: never executed, never rendered as HTML, and it influences program flow only through validated schema fields.

### R11. Reproducibility
Every model instance sets explicit settings: `maxOutputTokens`, the response schema where there is one, the model name and the prompt version. All of them are recorded in the ledger, and every evaluation run records them too. Temperature is not used: the SDK marks it deprecated and ignored for Gemini 3.x and later models, and on-device create options have no temperature. Stability is measured instead: the mask step is run three times on the same input and the spread is reported (prompt 8). A prompt file is immutable once it has been used in an evaluation; changing the wording means a new version file (`mask.v2.txt`) and a new evaluation run.

### R12. Budgets
Never truncate a document silently to make it fit a model. If an input is too large for the on-device model, split it smaller and say so in the ledger.
