# Credits

Airlock is released under the Apache License 2.0 (see [LICENSE](LICENSE)). It includes or builds on the third-party work below.

## Components copied into the repository

| Work | Where | Licence | Changes |
| --- | --- | --- | --- |
| [React Bits](https://reactbits.dev) by David Haz: `BlurText`, `DecryptedText`, `CountUp`, `SpotlightCard`, `Magnet`, `LightRays` (TypeScript + Tailwind variants, installed with the shadcn CLI) | `web/src/ui/vendor/reactbits/` | MIT + Commons Clause | Strict TypeScript fixes, settings synced in layout effects, palettes read Airlock's CSS tokens, `BlurText` gained an `as` prop, `LightRays` gained `paused` and `onFrame`. Each file's header lists its changes. |

## Fonts (self-hosted in `web/public/fonts/`)

| Font | Licence | Source |
| --- | --- | --- |
| Geist Sans and Geist Mono, by Vercel and the Geist Project Authors | SIL Open Font License 1.1 (`OFL-Geist.txt`) | Latin variable subsets from Fontsource 5.3.0 |
| Source Serif 4, by Adobe | SIL Open Font License 1.1 (`OFL-SourceSerif4.txt`) | Latin variable subsets from Fontsource 5.3.1 |

## Libraries

| Library | Licence | Use |
| --- | --- | --- |
| [motion](https://motion.dev) | MIT | All app animation |
| [Radix Primitives](https://www.radix-ui.com) (`radix-ui`), styled in the manner of [shadcn/ui](https://ui.shadcn.com) | MIT | Accessible popover, tooltip, accordion, dialog, switch and toast |
| [Lucide](https://lucide.dev) (`lucide-react`) | ISC | Icons |
| [clsx](https://github.com/lukeed/clsx), [tailwind-merge](https://github.com/dcastil/tailwind-merge) | MIT | Class names |
| [Playwright](https://playwright.dev) (development only) | Apache 2.0 | Screenshots and the frame-rate check |

Firebase, React, React Router, Tailwind CSS, Vite and the other dependencies are listed in `web/package.json` with their own licences.

## Design references

[Watermelon UI, Landing 01](https://ui.watermelon.sh/template/landing-01) (MIT) was a structural reference for the landing page's sequence and density: hero, stats, feature showcase, bento grid and full footer. No code, copy or branding was taken from it. Its testimonials section was replaced with measured results.

## Sample content

Every contract, name, ID and account number in this repository is fictional.
