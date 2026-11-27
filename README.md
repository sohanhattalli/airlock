# Airlock

Understand a contract before you sign it, without the contract leaving your device.

Airlock is a web app for Chrome desktop. An on-device model (Gemini Nano, through the Firebase AI Logic hybrid SDK) masks names, IDs and addresses in the browser. A cloud Gemini model reviews only the masked text. The browser then puts the real details back into the answer and shows a receipt of exactly what was sent.

Built for the #BuildHybridAI 2026 hackathon.

> Airlock helps you understand a document. It is not legal advice.

## Status

Early scaffold. See [docs/SPEC.md](docs/SPEC.md) for the product specification.

## Results so far

Provisional lab results from 24 to 26 Nov 2026 (MacBook Air M3, Chrome 158, 8 fictional contracts):

- 99.3% of names, IDs and addresses masked on the device (141 of 142), and 100% of addresses and ID numbers.
- About 19 seconds to mask each section of up to 2,500 characters on the device, and 38 seconds for the quick read of a three-section tenancy (122.6 seconds with the first prompt version).

Masking isn't perfect, so Airlock asks you to review every detail before anything is sent. In one run on 26 Nov a bank name the model missed reached the cloud; a bank-name detector added the same day now masks it. Names that appear only once are the details most likely to slip through. The detailed table, the masking history by prompt version and the limits are in [docs/EVAL.md](docs/EVAL.md).

## Development

```sh
cd web
cp .env.example .env.local   # fill in your Firebase config
npm install
npm run dev
```

Other scripts in `web/`: `npm run build`, `npm run test`, `npm run lint`, `npm run typecheck`, and `npm run e2e:app` (with `npm run dev` running) for the end-to-end run of the screens; see `docs/DESIGN.md` section 9.

## Repository layout

| Path | Contents |
| --- | --- |
| `web/` | Vite + React + TypeScript app |
| `web/src/core` | Pure TypeScript pipeline modules (no React) |
| `web/src/firebase` | Firebase initialisation |
| `web/src/ui` | Screens and components |
| `web/src/lab` | Hidden diagnostics pages |
| `shared/prompts` | Versioned prompt text files |
| `shared/schemas` | JSON schema definitions as TypeScript |
| `shared/fixtures` | Fictional contracts and ground truth |
| `docs/` | Specification, design system (`DESIGN.md`), evaluation (`EVAL.md`) and screenshots |

All sample contracts in `shared/fixtures` are fictional.

## Licence

Apache 2.0. See [LICENSE](LICENSE). Third-party components, fonts and libraries are listed in [CREDITS.md](CREDITS.md).
