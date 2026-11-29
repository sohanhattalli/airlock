# Devpost submission text

Ready to paste. Every number comes from [EVAL.md](EVAL.md) or [proof.json](proof.json).

## Tagline

Understand a contract before you sign it, without it leaving your device.

## Description

### What it does

Airlock helps renters, new hires and freelancers understand a tenancy contract, job offer or services agreement before they sign it. They paste the text or drop a .txt or .pdf. Gemini Nano in Chrome masks names, ID numbers, addresses, emails, phones and bank details on the device. The person checks the masking, then gets a quick read on the device and, if they choose, a deep review from Gemini in the cloud that sees only placeholders. The browser puts the real names back into the answer and shows a privacy receipt with the exact text of every request.

Airlock explains clauses and suggests questions to ask. It is not legal advice.

### How we used Firebase AI Logic

Every model call goes through Firebase AI Logic hybrid inference, from one gateway module that creates one model instance per step and reads `inferenceSource` from every response:

- **Masking: `ONLY_ON_DEVICE`.** It reads the raw contract. A response from any other route is discarded.
- **Quick read: `PREFER_ON_DEVICE`.** Free and offline where Gemini Nano exists, with a cloud fallback for other browsers. Sections that start before the person approves the masking run `ONLY_ON_DEVICE`, so nothing reaches the cloud before approval.
- **Deep review: `ONLY_IN_CLOUD`,** with Airlock's own on-device lite review as the explicit, labelled fallback: automatic when offline or after a network failure, and offered as a choice when the cloud is busy, too slow or out of quota for the day.
- **Lite review: `ONLY_ON_DEVICE`.**
- **Follow-up chat: `ONLY_IN_CLOUD`,** with a per-model inactivity timeout and a model chain from Remote Config.

App Check protects Firebase AI Logic and Firestore. Remote Config holds the model chain, limits and a kill switch that reaches open tabs within minutes. Anonymous Auth and Firestore keep a History of masked reviews; the raw contract and the real names stay in IndexedDB on the device.

### Features

- The decrypt: each detected detail sweeps and resolves into its placeholder chip as the device finishes each section.
- A Shield screen to check the masking: unmask a chip, mask a missed word, see possible names.
- A quick read with parties, dates, deadlines computed in code, amounts and obligations.
- The airlock dialog: the exact masked prompt before sending, then a crossing animation with a leak check, and real names restored on the way back.
- Hidden-instruction warnings driven by a deterministic detector, not by the model alone.
- A privacy receipt: every call, its mode, route, model, timing and exact payload.
- Works offline after the page loads, with the lite review.
- Basic shield in browsers without Gemini Nano: pattern detectors, possible names masked by default, and on-device steps blocked rather than sent.

### Value and who benefits

People asked to sign a contract quickly rarely have a lawyer to hand, and pasting the contract into a chatbot sends their passport number and home address with it. Airlock gives them a strong cloud review of what the contract says while their identity stays on their computer, and shows them proof of what was sent. On 20 fictional contracts, the on-device Full shield masked 99.3% of personal details (names, IDs, addresses, contacts and account numbers; 810 of 816, 3 runs each) before anything was sent, and on 7 test contracts the cloud review found 19 of 19 planted risky clauses. Masking is not perfect, so the person always checks it before anything leaves.

## Inspiration

Contracts are full of the details people are told never to share: ID numbers, addresses, bank accounts. Yet a contract is exactly the document where an AI explanation helps most. We wanted the useful half of the cloud model without the identifying half of the document, and hybrid inference made that split possible inside the browser.

## How we built it

A React and TypeScript web app on Vite, with all pipeline logic in plain TypeScript modules so the same code runs in the app, the unit tests and the evaluation harness. Masking combines deterministic detectors, Gemini Nano extraction with structured output, a name safety net where Gemini Nano answers yes or no for each remaining capitalised name, and code filters that drop spans the prompt forbids. One gateway enforces the privacy rules and writes a ledger of every call. Prompts are versioned files that are never edited after an evaluation. The evaluation harness writes results only from real runs into `proof.json`, and both the README tables and the landing page numbers are generated from that file.

## Challenges we ran into

- **The SDK privacy gap.** In Firebase AI Logic JS SDK 13.4.0 we observed that `ONLY_ON_DEVICE` requests were sent to the cloud in browsers without the on-device API, including raw text for masking. Airlock blocks these calls in its own gateway before anything is sent. Verified live on Safari: the on-device steps show "blocked, nothing sent".
- **The silent `PREFER_IN_CLOUD` fallback.** The SDK falls back to the device on any fetch error, including quota errors. A quota error would silently run the heavy deep review prompt on Gemini Nano instead, hiding the failure. We moved to `ONLY_IN_CLOUD` and wrote our own labelled fallback.
- **Free-tier quota and slow models.** gemini-3.8-flash at LOW thinking did not complete within 35 s in any of 7 attempts on 28 Nov 2026. We built a model chain (retry 500 and 503 once, move on after a 429 or a timeout, skip a model for the day after a per-day quota) and use gemini-3.5-flash-lite, which answered with a median of 4.3 s.
- **The debug token.** Passing `import.meta.env` whole into the config made Vite ship the App Check debug token in production builds. We now read keys one at a time, and the build fails if the token ever appears. Nothing was deployed with it.
- **Honest waits.** Gemini Nano takes a median of 26.7 s per section of up to 2,500 characters on a MacBook Air M3. We start the quick read during the masking review and show progress per section instead of hiding the time.

## Accomplishments that we're proud of

- Full shield recall of 99.3% on sample contracts and 99.2% on clean contracts, measured over 3 runs each, with 1 harmful false positive in 24 sample document runs and 0 in 36 clean ones.
- 4 of 4 planted hidden instructions caught by the detector, with 0 of 12 clean contracts wrongly warned.
- An offline run with 0 cloud calls from masking to lite review.
- A receipt whose numbers come from the same ledger the gateway writes, so the screen and the requests cannot disagree.

## What we learned

The route actually used is the fact that matters, and it has to be read from every response, not assumed from the mode requested. Fixed-shape data (dates, deadlines, quotes, IDs) is better handled by code than by a model. And a privacy tool must let people see what was sent, not ask them to trust it.

## What's next for Airlock

- Photo input: one photo of a page, transcribed on the device only.
- A wider evaluation: timed online runs, more machines and more contracts.
- Refresh the receipt after chat and show saved History offline.

## Built with

Firebase AI Logic (JS SDK 13.4.0, hybrid inference), Gemini Nano in Chrome, gemini-3.5-flash-lite, Firebase App Check (reCAPTCHA Enterprise), Firebase Remote Config, Firebase Anonymous Authentication, Cloud Firestore, Firebase Hosting, React, TypeScript, Vite, Tailwind CSS, Motion, Radix Primitives, three.js and React Three Fiber (the landing page's 3D story), pdf.js, idb, Vitest, Playwright.

## Built during the submission period

Airlock was built during the #BuildHybridAI 2026 submission period. The first commit in the repository is dated 22 Nov 2026.
