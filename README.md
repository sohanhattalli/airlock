# Airlock

Understand a contract before you sign it, without the contract leaving your device.

Airlock is a web app for Chrome desktop. An on-device model (Gemini Nano, through the Firebase AI Logic hybrid SDK) masks names, IDs and addresses in the browser. A cloud Gemini model reviews only the masked text. The browser then puts the real details back into the answer and shows a receipt of exactly what was sent.

Built for the #BuildHybridAI 2026 hackathon.

> Airlock helps you understand a document. It is not legal advice.

## Status

Early scaffold. See [docs/SPEC.md](docs/SPEC.md) for the product specification.

## Development

```sh
cd web
cp .env.example .env.local   # fill in your Firebase config
npm install
npm run dev
```

Other scripts in `web/`: `npm run build`, `npm run test`, `npm run lint`, `npm run typecheck`.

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
| `docs/` | Specification, design system (`DESIGN.md`) and screenshots |

All sample contracts in `shared/fixtures` are fictional.

## Licence

Apache 2.0. See [LICENSE](LICENSE). Third-party components, fonts and libraries are listed in [CREDITS.md](CREDITS.md).
