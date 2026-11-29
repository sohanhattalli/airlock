# Airlock design system

This file records the visual identity, the motion system and the performance rules, and how each is checked. Code lives in `web/src/ui/theme`, `web/src/ui/motion`, `web/src/ui/components`, `web/src/ui/primitives` and `web/src/ui/shell`. Every token, component and state is shown on the hidden page `/lab/design`.

## 1. Concept

**A lit document in a dark, quiet room.** Airlock is a pressure chamber between a private document and the cloud. The screen is a near-black, softly lit space, and the document is the brightest object in it, like paper under a desk lamp. Depth comes from light and layering, not decoration. The tone is calm and exact: closer to a precision instrument or a private bank than to a consumer app.

Two signature moments carry the brand. Everything else stays quiet so they land.

1. **The decrypt.** Each detected detail is marked by a tinted sweep, then resolves into its placeholder chip, with the label scrambling and locking in left to right (`MaskedValue` with `ScrambleText`). Each scramble lasts under 500 ms (`SCRAMBLE_MAX_MS`, 450 ms) and always rests on the readable label, such as PERSON_1, so a paused or screenshotted frame never shows random characters for long. A timer forces the final frame even if animation frames stall, and a hidden tab skips the scramble. The landing hero loops it on canned data; the Shield screen will drive it from masking progress.
2. **The airlock crossing.** `AirlockCrossing` (`web/src/ui/components/AirlockCrossing.tsx`) shows three zones: This device, the chamber, and Cloud. One packet travels between them. The component takes a `stage` prop (`crossing.ts`): masking, prepared, entering, checking, cleared, sent, reviewing, answered, returning, home, restored.
   - **Doors.** The two chamber doors are visible leaves with a seam. Open, they retract into the frame and leave stubs, so the boundary never disappears.
   - **Leak check.** A scan line sweeps the sealed packet, and the chamber tints teal when no original value is found.
   - **Return trip.** The answer comes back the same way, and the chips decrypt back into names on the device.
   - **Layout.** Side by side from 768 px, stacked with horizontal doors below that.
   - **Where it appears.** The landing page gives it a full-width section ("The airlock") between "How it works" and "The hybrid design". That section loops through the stages on canned data, with a step list that explains each stage, jumps to it and pauses the loop. The bento card keeps a small still. The real version, driven by the pipeline in the deep review dialog (prompt 5B), is the priority signature moment and should be the best motion in the app.

Never used: gradient blobs, glassmorphism, emoji, stock illustration, rainbow text, testimonials, logos, user counts, invented numbers or lorem ipsum.

## 2. Tokens

The source of truth is `web/src/ui/theme/palette.ts` (colour as data) and `web/src/ui/theme/tokens.css` (CSS variables plus the Tailwind `@theme`). `web/tests/tokens.test.ts` fails if the two disagree or if any pair below drops under WCAG AA.

### Colour

Dark is the default. `<html data-theme="light">` switches to light; the choice is saved in `localStorage` (`airlock-theme`) and applied by an inline script before first paint.

| Token                            | Dark                           | Light                       | Use                                                                            |
| -------------------------------- | ------------------------------ | --------------------------- | ------------------------------------------------------------------------------ |
| `--bg-base`                      | `#07080A`                      | `#E7E5E0`                   | Page background                                                                |
| `--surface-raised`               | `#0E1013`                      | `#EEECE7`                   | Cards, top bar                                                                 |
| `--surface-overlay`              | `#15181C`                      | `#F3F1EC`                   | Popovers, dialogs, toasts, ticket                                              |
| `--paper`                        | `#F6F3EC`                      | `#F6F3EC`                   | The document: always the brightest surface                                     |
| `--ink` / `--ink-muted`          | `#1A1C1E` / `#55595E`          | same                        | Text on paper                                                                  |
| `--text-primary`                 | `#ECEEF0`                      | `#15171A`                   |                                                                                |
| `--text-secondary`               | `#9BA1A8`                      | `#4C525A`                   |                                                                                |
| `--text-tertiary`                | `#7D838B`                      | `#565C64`                   | See note 1                                                                     |
| `--accent`                       | `#3DDBB4`                      | `#3DDBB4`                   | The one signal colour as a fill: on device, primary action                     |
| `--accent-ink`                   | `#3DDBB4`                      | `#08624F`                   | The signal colour as text and focus ring                                       |
| `--accent-on-paper`              | `#0A6E58`                      | `#0A6E58`                   | The signal colour on paper                                                     |
| `--cloud` / `--cloud-ink`        | `#7C93B8` / `#7C93B8`          | `#7C93B8` / `#42587A`       | Cloud                                                                          |
| `--accent-wash` / `--cloud-wash` | 10% / 12% of the signal colour | 10% / 12% of the ink colour | Tinted zones (chamber, lanes); text on them is tested composited over the base |
| `--sev-high`                     | `#F0645A`                      | `#A8392A`                   | Severity                                                                       |
| `--sev-medium`                   | `#F2A65A`                      | `#8A4F0C`                   | Severity                                                                       |
| `--sev-low`                      | `#9BA1A8`                      | `#5E646C`                   | Severity                                                                       |
| `--line`                         | 8% white                       | 10% ink                     | 1px borders                                                                    |
| `--highlight`                    | 6% white                       | 75% white                   | 1px top inner highlight on raised surfaces                                     |

Note 1: the brief's tertiary grey `#6B7178` measures 4.06:1 on the base layer, below AA for body text, so it was lifted to `#7D838B` (at least 4.55:1 on all three dark layers and both washes). The light value was darkened from `#5E646C` to `#565C64` because it measured 4.06:1 on the cloud wash.

Note 2: in the light theme the brief's teal, slate blue and severity colours are too light to read as text, so each signal colour has an `-ink` variant for text and thin marks. Fills keep the brand values. The light theme only needs to work and pass contrast. Dark is the default and what judges see, so the light theme is not tuned beyond that.

**Entity chips** sit on paper, so they are the same in both themes. Each has a low-saturation background, a 1px inner border and a dark ink. The chip text is the placeholder itself (`PERSON_1`), and screen readers hear "Person hidden as PERSON_1", so colour is never the only signal.

| Family       | Types             | Background | Border    | Ink       |
| ------------ | ----------------- | ---------- | --------- | --------- |
| Person       | PERSON            | `#F2DED6`  | `#DDB6A8` | `#6B2D1D` |
| Organisation | ORG               | `#F0E3C6`  | `#D8BF8C` | `#5E4210` |
| Address      | ADDRESS           | `#E0E7CF`  | `#BACA9A` | `#3C4E16` |
| ID number    | ID                | `#DBE2ED`  | `#B1BFD6` | `#2C4163` |
| Contact      | EMAIL, PHONE, URL | `#E5DFED`  | `#C4B7D7` | `#473463` |
| Account      | ACCOUNT           | `#D4E9E5`  | `#A4CEC5` | `#1B5047` |

On dark surfaces (the cloud ticket, lists) chips use the same family at 14% over the surface, with the light tint as text.

### Typography

Self-hosted Latin subsets in `web/public/fonts` (SIL OFL 1.1), two of them preloaded: **Geist Sans** for interface and display, **Geist Mono** for numbers, payloads and placeholders, **Source Serif 4** for document text. Every figure uses tabular numbers (`font-variant-numeric: tabular-nums` on `body`).

Six sizes, no more:

| Token          | Size               | Line height | Tracking | Use                          |
| -------------- | ------------------ | ----------- | -------- | ---------------------------- |
| `text-display` | clamp(44px → 84px) | 1.0         | -0.035em | Hero headline                |
| `text-heading` | clamp(30px → 44px) | 1.08        | -0.026em | Section headings             |
| `text-title`   | 22px               | 1.3         | -0.012em | Card titles, questions, lead |
| `text-doc`     | 17px               | 1.6         |          | Document text (serif)        |
| `text-body`    | 16px               | 1.6         |          | Body                         |
| `text-caption` | 13px               | 1.45        |          | Captions, metadata           |

Nothing in the product UI is smaller than 13px, mono labels included: small labels use `text-caption`, and chips use `max(0.8em, 0.8125rem)` so they never shrink below it inside small text. `web/tests/textSize.test.ts` fails on any smaller size (the hidden `/lab` diagnostics panels are excluded). `tailwind-merge` is taught the scale (`web/src/ui/lib/cn.ts`) so `text-caption` never cancels a text colour.

### Shape, spacing and depth

- 4px grid (Tailwind's spacing scale).
- Radii: 10px controls (`rounded-control`), 14px cards (`rounded-card`), 20px sheets and the document (`rounded-sheet`). Inline chips use 7px so they read as marks in running text, not as pills.
- Shadows have two layers, a tight contact shadow and a long soft one: `--elev-surface`, `--elev-float`, `--elev-paper`. Raised surfaces add the 1px top highlight (`.surface`, `.surface-overlay`).
- A static SVG noise grain covers the whole app at 3.5% opacity in dark (4.5% in light). It is never animated.
- The "lamp" is a radial light behind the document area (`.lamp`).

## 3. Motion

One vocabulary, exported from `web/src/ui/motion/presets.ts`:

| Preset          | Value                                    | Use                                                            |
| --------------- | ---------------------------------------- | -------------------------------------------------------------- |
| `spring.snappy` | stiffness 520, damping 40, mass 0.7      | Controls, chips                                                |
| `spring.gentle` | stiffness 190, damping 28, mass 1        | Surfaces, layout, the document sheet                           |
| `fade.in`       | 220 ms, ease-out `(0.22, 1, 0.36, 1)`    | Entrances                                                      |
| `fade.out`      | 140 ms, ease-in                          | Exits are quicker than entrances                               |
| `fade.reduced`  | 120 ms linear                            | Every state change under reduced motion                        |
| `STAGGER`       | 45 ms                                    | Lists                                                          |
| `enter`         | opacity, 10px rise, 6px blur that clears | Small elements                                                 |
| `enterSurface`  | opacity, 12px rise, no blur              | Large surfaces (no animated filters on big areas)              |
| `MAX_TILT_DEG`  | 4                                        | Card tilt toward the cursor (`LitCard`); never on the document |

- **Continuity.** The document sheet (`DocumentSheet`) carries `layoutId="document-sheet"` and the routes share one `LayoutGroup`, so the sheet travels Home → Shield → Results while routes cross-fade (`routeFade`).
- **Numbers.** React Bits `CountUp` counts up once on entering the viewport.
- **Loops.** `useLoop` runs a demo timeline only while it is on screen, the tab is visible and motion is allowed. At rest it shows the finished frame, never a blank one.
- **Reduced motion.** `MotionConfig reducedMotion="user"` plus `useCalm()`: decorative loops stop on their final frame, entrances become 120 ms fades, the decrypt becomes an instant swap, the headline renders without BlurText, CountUp shows the final value, Magnet and tilt are off, and the landing WebGL is replaced by the static lamp gradient. CSS transitions are capped at 120 ms.

## 4. Performance rules

Chrome's on-device model shares the GPU with WebGL, so these are non-negotiable.

1. **WebGL only on the landing page.** Two effects: React Bits `LightRays` behind the hero (`AmbientRays`), and the 3D airlock story under it (section 10, its own rules). `LightRays` is lazy-loaded after `load` plus idle, only on viewports at least 1024px wide, in the dark theme, without reduced motion. It caps device pixel ratio at 1.5 and pauses when the tab is hidden, when it is off screen, and whenever the inference busy signal is up. The hidden `/lab/design` page also mounts it, as a test fixture for that pause.
2. **App screens use CSS and motion only**: transform and opacity, no animated blur or filter on large areas, no layout thrash. The decrypt swaps inside one grid cell, so nothing moves.
3. **Inference busy signal.** `web/src/ui/motion/inferenceBusy.ts` is a tiny store with no React or Firebase imports. `withBusySignal` (`busyGateway.ts`) wraps the one gateway in `firebase/boot.ts`, so every call that may use the device model holds the signal for its whole duration: mask, quick read, lite review, on-device and prefer-on-device diagnostics, and the model download. Cloud-only steps (deep review, chat) do not. `useInferenceBusy()` subscribes any effect to it. `web/src/core` is unchanged.
4. **Firebase starts on demand.** `useFirebase()` starts the SDK the first time a component needs it, so the landing page never starts Firebase, App Check or reCAPTCHA (and makes no request outside its own origin) unless someone opens the model download. The Firebase AI and Firestore chunks are `modulepreload`ed by `index.html`, so their code is downloaded but not run.
5. **Targets:** 60 fps during masking, zero layout shift.

### Measured on 26 Nov 2026 (MacBook Air M3, Chrome, production build via `vite preview`)

| Check                                                            | Result                                                                                                                                       |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Lighthouse desktop, two runs                                     | Performance 100, Accessibility 100, Best practices 100, SEO 100; CLS 0; LCP 0.6–0.7 s; TBT 0 ms                                              |
| Lighthouse mobile (default throttling), two runs                 | Performance 93–94, Accessibility 100, Best practices 100, SEO 100; CLS 0; LCP 2.8–2.9 s; TBT 40–50 ms                                        |
| `scripts/fx-check.mjs` (dev server, headless Chrome, 1440px)     | 60 fps over 5 s with the demo looping and WebGL drawing; 95th percentile frame 17.6 ms; 0 frames over 25 ms; layout shift 0 over a full loop |
| WebGL pause                                                      | 0 frames drawn in 2 s with the busy signal up; resumed after; 0 frames while the tab was hidden                                              |
| Airlock section, one full 13 s loop in view (1440 px and 390 px) | Layout shift 0 at both widths; 60 fps; one frame over 25 ms at 1440 px, none at 390 px                                                       |

Not measured: frame rate during a real masking run (the Shield screen does not exist yet), and the pause during a real Gemini Nano call (headless Chrome has no on-device model). `/lab/design` has a "Run one real on-device call" button and a live frame counter for checking that by hand.

## 5. Contrast (WCAG AA)

Generated by `node web/scripts/design-contrast.mjs` from `palette.ts`. Text needs 4.5:1; focus rings and other UI marks need 3:1. Washes are composited over the base layer before measuring. Chips drawn on the app's own surfaces (`EntityChip surface="dark"`) are measured on every layer and wash: their text is the pale chip fill in the dark theme and the chip ink in the light theme (`--chip-<kind>-on-surface`).

#### Dark (default) theme

| Pair                                 | Foreground | Background | Ratio   | Needs | Result |
| ------------------------------------ | ---------- | ---------- | ------- | ----- | ------ |
| Primary text on bg-base              | `#ECEEF0`  | `#07080A`  | 17.23:1 | 4.5:1 | Pass   |
| Primary text on surface-raised       | `#ECEEF0`  | `#0E1013`  | 16.38:1 | 4.5:1 | Pass   |
| Primary text on surface-overlay      | `#ECEEF0`  | `#15181C`  | 15.31:1 | 4.5:1 | Pass   |
| Secondary text on bg-base            | `#9BA1A8`  | `#07080A`  | 7.69:1  | 4.5:1 | Pass   |
| Secondary text on surface-raised     | `#9BA1A8`  | `#0E1013`  | 7.31:1  | 4.5:1 | Pass   |
| Secondary text on surface-overlay    | `#9BA1A8`  | `#15181C`  | 6.83:1  | 4.5:1 | Pass   |
| Tertiary text on bg-base             | `#7D838B`  | `#07080A`  | 5.24:1  | 4.5:1 | Pass   |
| Tertiary text on surface-raised      | `#7D838B`  | `#0E1013`  | 4.98:1  | 4.5:1 | Pass   |
| Tertiary text on surface-overlay     | `#7D838B`  | `#15181C`  | 4.66:1  | 4.5:1 | Pass   |
| On-device label on bg-base           | `#3DDBB4`  | `#07080A`  | 11.44:1 | 4.5:1 | Pass   |
| On-device label on surface-raised    | `#3DDBB4`  | `#0E1013`  | 10.88:1 | 4.5:1 | Pass   |
| On-device label on surface-overlay   | `#3DDBB4`  | `#15181C`  | 10.17:1 | 4.5:1 | Pass   |
| Cloud label on bg-base               | `#7C93B8`  | `#07080A`  | 6.41:1  | 4.5:1 | Pass   |
| Cloud label on surface-raised        | `#7C93B8`  | `#0E1013`  | 6.10:1  | 4.5:1 | Pass   |
| Cloud label on surface-overlay       | `#7C93B8`  | `#15181C`  | 5.70:1  | 4.5:1 | Pass   |
| High severity on bg-base             | `#F0645A`  | `#07080A`  | 6.37:1  | 4.5:1 | Pass   |
| High severity on surface-raised      | `#F0645A`  | `#0E1013`  | 6.06:1  | 4.5:1 | Pass   |
| High severity on surface-overlay     | `#F0645A`  | `#15181C`  | 5.66:1  | 4.5:1 | Pass   |
| Medium severity on bg-base           | `#F2A65A`  | `#07080A`  | 9.90:1  | 4.5:1 | Pass   |
| Medium severity on surface-raised    | `#F2A65A`  | `#0E1013`  | 9.42:1  | 4.5:1 | Pass   |
| Medium severity on surface-overlay   | `#F2A65A`  | `#15181C`  | 8.80:1  | 4.5:1 | Pass   |
| Low severity on bg-base              | `#9BA1A8`  | `#07080A`  | 7.69:1  | 4.5:1 | Pass   |
| Low severity on surface-raised       | `#9BA1A8`  | `#0E1013`  | 7.31:1  | 4.5:1 | Pass   |
| Low severity on surface-overlay      | `#9BA1A8`  | `#15181C`  | 6.83:1  | 4.5:1 | Pass   |
| Focus ring on bg-base                | `#3DDBB4`  | `#07080A`  | 11.44:1 | 3:1   | Pass   |
| Primary button label                 | `#04140F`  | `#3DDBB4`  | 10.78:1 | 4.5:1 | Pass   |
| Document text on paper               | `#1A1C1E`  | `#F6F3EC`  | 15.42:1 | 4.5:1 | Pass   |
| Document metadata on paper           | `#55595E`  | `#F6F3EC`  | 6.37:1  | 4.5:1 | Pass   |
| text-primary on the accent wash      | `#ECEEF0`  | `#0C1D1B`  | 14.96:1 | 4.5:1 | Pass   |
| text-secondary on the accent wash    | `#9BA1A8`  | `#0C1D1B`  | 6.67:1  | 4.5:1 | Pass   |
| text-tertiary on the accent wash     | `#7D838B`  | `#0C1D1B`  | 4.55:1  | 4.5:1 | Pass   |
| accent-ink on the accent wash        | `#3DDBB4`  | `#0C1D1B`  | 9.93:1  | 4.5:1 | Pass   |
| cloud-ink on the accent wash         | `#7C93B8`  | `#0C1D1B`  | 5.57:1  | 4.5:1 | Pass   |
| text-primary on the cloud wash       | `#ECEEF0`  | `#15191F`  | 15.16:1 | 4.5:1 | Pass   |
| text-secondary on the cloud wash     | `#9BA1A8`  | `#15191F`  | 6.77:1  | 4.5:1 | Pass   |
| text-tertiary on the cloud wash      | `#7D838B`  | `#15191F`  | 4.61:1  | 4.5:1 | Pass   |
| accent-ink on the cloud wash         | `#3DDBB4`  | `#15191F`  | 10.07:1 | 4.5:1 | Pass   |
| cloud-ink on the cloud wash          | `#7C93B8`  | `#15191F`  | 5.65:1  | 4.5:1 | Pass   |
| Person chip (person) label           | `#6B2D1D`  | `#F2DED6`  | 8.02:1  | 4.5:1 | Pass   |
| Person chip on bg-base               | `#F2DED6`  | `#252020`  | 12.40:1 | 4.5:1 | Pass   |
| Person chip on surface-raised        | `#F2DED6`  | `#2B2728`  | 11.38:1 | 4.5:1 | Pass   |
| Person chip on surface-overlay       | `#F2DED6`  | `#312E30`  | 10.35:1 | 4.5:1 | Pass   |
| Person chip on the accent wash       | `#F2DED6`  | `#29322F`  | 10.18:1 | 4.5:1 | Pass   |
| Person chip on the cloud wash        | `#F2DED6`  | `#312F32`  | 10.23:1 | 4.5:1 | Pass   |
| Organisation chip (org) label        | `#5E4210`  | `#F0E3C6`  | 7.30:1  | 4.5:1 | Pass   |
| Organisation chip on bg-base         | `#F0E3C6`  | `#24221C`  | 12.50:1 | 4.5:1 | Pass   |
| Organisation chip on surface-raised  | `#F0E3C6`  | `#2A2924`  | 11.46:1 | 4.5:1 | Pass   |
| Organisation chip on surface-overlay | `#F0E3C6`  | `#302F2C`  | 10.52:1 | 4.5:1 | Pass   |
| Organisation chip on the accent wash | `#F0E3C6`  | `#29342B`  | 10.19:1 | 4.5:1 | Pass   |
| Organisation chip on the cloud wash  | `#F0E3C6`  | `#30302E`  | 10.40:1 | 4.5:1 | Pass   |
| Address chip (address) label         | `#3C4E16`  | `#E0E7CF`  | 7.19:1  | 4.5:1 | Pass   |
| Address chip on bg-base              | `#E0E7CF`  | `#20231E`  | 12.50:1 | 4.5:1 | Pass   |
| Address chip on surface-raised       | `#E0E7CF`  | `#262A26`  | 11.45:1 | 4.5:1 | Pass   |
| Address chip on surface-overlay      | `#E0E7CF`  | `#2C312E`  | 10.40:1 | 4.5:1 | Pass   |
| Address chip on the accent wash      | `#E0E7CF`  | `#24352D`  | 10.17:1 | 4.5:1 | Pass   |
| Address chip on the cloud wash       | `#E0E7CF`  | `#2C3230`  | 10.27:1 | 4.5:1 | Pass   |
| ID number chip (id) label            | `#2C4163`  | `#DBE2ED`  | 7.89:1  | 4.5:1 | Pass   |
| ID number chip on bg-base            | `#DBE2ED`  | `#1F2227`  | 12.24:1 | 4.5:1 | Pass   |
| ID number chip on surface-raised     | `#DBE2ED`  | `#25292E`  | 11.23:1 | 4.5:1 | Pass   |
| ID number chip on surface-overlay    | `#DBE2ED`  | `#2B2F36`  | 10.31:1 | 4.5:1 | Pass   |
| ID number chip on the accent wash    | `#DBE2ED`  | `#233435`  | 9.98:1  | 4.5:1 | Pass   |
| ID number chip on the cloud wash     | `#DBE2ED`  | `#2B3039`  | 10.17:1 | 4.5:1 | Pass   |
| Contact chip (contact) label         | `#473463`  | `#E5DFED`  | 8.31:1  | 4.5:1 | Pass   |
| Contact chip on bg-base              | `#E5DFED`  | `#212127`  | 12.28:1 | 4.5:1 | Pass   |
| Contact chip on surface-raised       | `#E5DFED`  | `#27272E`  | 11.38:1 | 4.5:1 | Pass   |
| Contact chip on surface-overlay      | `#E5DFED`  | `#2E2E36`  | 10.33:1 | 4.5:1 | Pass   |
| Contact chip on the accent wash      | `#E5DFED`  | `#263335`  | 10.02:1 | 4.5:1 | Pass   |
| Contact chip on the cloud wash       | `#E5DFED`  | `#2E2F39`  | 10.18:1 | 4.5:1 | Pass   |
| Account chip (account) label         | `#1B5047`  | `#D4E9E5`  | 7.26:1  | 4.5:1 | Pass   |
| Account chip on bg-base              | `#D4E9E5`  | `#1D2424`  | 12.47:1 | 4.5:1 | Pass   |
| Account chip on surface-raised       | `#D4E9E5`  | `#232B2C`  | 11.41:1 | 4.5:1 | Pass   |
| Account chip on surface-overlay      | `#D4E9E5`  | `#293134`  | 10.48:1 | 4.5:1 | Pass   |
| Account chip on the accent wash      | `#D4E9E5`  | `#213633`  | 10.11:1 | 4.5:1 | Pass   |
| Account chip on the cloud wash       | `#D4E9E5`  | `#293236`  | 10.34:1 | 4.5:1 | Pass   |

#### Light theme

| Pair                                 | Foreground | Background | Ratio   | Needs | Result |
| ------------------------------------ | ---------- | ---------- | ------- | ----- | ------ |
| Primary text on bg-base              | `#15171A`  | `#E7E5E0`  | 14.27:1 | 4.5:1 | Pass   |
| Primary text on surface-raised       | `#15171A`  | `#EEECE7`  | 15.21:1 | 4.5:1 | Pass   |
| Primary text on surface-overlay      | `#15171A`  | `#F3F1EC`  | 15.91:1 | 4.5:1 | Pass   |
| Secondary text on bg-base            | `#4C525A`  | `#E7E5E0`  | 6.27:1  | 4.5:1 | Pass   |
| Secondary text on surface-raised     | `#4C525A`  | `#EEECE7`  | 6.68:1  | 4.5:1 | Pass   |
| Secondary text on surface-overlay    | `#4C525A`  | `#F3F1EC`  | 6.99:1  | 4.5:1 | Pass   |
| Tertiary text on bg-base             | `#565C64`  | `#E7E5E0`  | 5.36:1  | 4.5:1 | Pass   |
| Tertiary text on surface-raised      | `#565C64`  | `#EEECE7`  | 5.72:1  | 4.5:1 | Pass   |
| Tertiary text on surface-overlay     | `#565C64`  | `#F3F1EC`  | 5.98:1  | 4.5:1 | Pass   |
| On-device label on bg-base           | `#08624F`  | `#E7E5E0`  | 5.81:1  | 4.5:1 | Pass   |
| On-device label on surface-raised    | `#08624F`  | `#EEECE7`  | 6.20:1  | 4.5:1 | Pass   |
| On-device label on surface-overlay   | `#08624F`  | `#F3F1EC`  | 6.48:1  | 4.5:1 | Pass   |
| Cloud label on bg-base               | `#42587A`  | `#E7E5E0`  | 5.74:1  | 4.5:1 | Pass   |
| Cloud label on surface-raised        | `#42587A`  | `#EEECE7`  | 6.12:1  | 4.5:1 | Pass   |
| Cloud label on surface-overlay       | `#42587A`  | `#F3F1EC`  | 6.40:1  | 4.5:1 | Pass   |
| High severity on bg-base             | `#A8392A`  | `#E7E5E0`  | 5.08:1  | 4.5:1 | Pass   |
| High severity on surface-raised      | `#A8392A`  | `#EEECE7`  | 5.42:1  | 4.5:1 | Pass   |
| High severity on surface-overlay     | `#A8392A`  | `#F3F1EC`  | 5.67:1  | 4.5:1 | Pass   |
| Medium severity on bg-base           | `#8A4F0C`  | `#E7E5E0`  | 5.21:1  | 4.5:1 | Pass   |
| Medium severity on surface-raised    | `#8A4F0C`  | `#EEECE7`  | 5.55:1  | 4.5:1 | Pass   |
| Medium severity on surface-overlay   | `#8A4F0C`  | `#F3F1EC`  | 5.81:1  | 4.5:1 | Pass   |
| Low severity on bg-base              | `#5E646C`  | `#E7E5E0`  | 4.75:1  | 4.5:1 | Pass   |
| Low severity on surface-raised       | `#5E646C`  | `#EEECE7`  | 5.06:1  | 4.5:1 | Pass   |
| Low severity on surface-overlay      | `#5E646C`  | `#F3F1EC`  | 5.29:1  | 4.5:1 | Pass   |
| Focus ring on bg-base                | `#08624F`  | `#E7E5E0`  | 5.81:1  | 3:1   | Pass   |
| Primary button label                 | `#04140F`  | `#3DDBB4`  | 10.78:1 | 4.5:1 | Pass   |
| Document text on paper               | `#1A1C1E`  | `#F6F3EC`  | 15.42:1 | 4.5:1 | Pass   |
| Document metadata on paper           | `#55595E`  | `#F6F3EC`  | 6.37:1  | 4.5:1 | Pass   |
| text-primary on the accent wash      | `#15171A`  | `#D1D9D2`  | 12.46:1 | 4.5:1 | Pass   |
| text-secondary on the accent wash    | `#4C525A`  | `#D1D9D2`  | 5.47:1  | 4.5:1 | Pass   |
| text-tertiary on the accent wash     | `#565C64`  | `#D1D9D2`  | 4.68:1  | 4.5:1 | Pass   |
| accent-ink on the accent wash        | `#08624F`  | `#D1D9D2`  | 5.08:1  | 4.5:1 | Pass   |
| cloud-ink on the accent wash         | `#42587A`  | `#D1D9D2`  | 5.01:1  | 4.5:1 | Pass   |
| text-primary on the cloud wash       | `#15171A`  | `#D4D5D5`  | 12.21:1 | 4.5:1 | Pass   |
| text-secondary on the cloud wash     | `#4C525A`  | `#D4D5D5`  | 5.36:1  | 4.5:1 | Pass   |
| text-tertiary on the cloud wash      | `#565C64`  | `#D4D5D5`  | 4.59:1  | 4.5:1 | Pass   |
| accent-ink on the cloud wash         | `#08624F`  | `#D4D5D5`  | 4.97:1  | 4.5:1 | Pass   |
| cloud-ink on the cloud wash          | `#42587A`  | `#D4D5D5`  | 4.91:1  | 4.5:1 | Pass   |
| Person chip (person) label           | `#6B2D1D`  | `#F2DED6`  | 8.02:1  | 4.5:1 | Pass   |
| Person chip on bg-base               | `#6B2D1D`  | `#E6DED8`  | 7.83:1  | 4.5:1 | Pass   |
| Person chip on surface-raised        | `#6B2D1D`  | `#ECE4DE`  | 8.28:1  | 4.5:1 | Pass   |
| Person chip on surface-overlay       | `#6B2D1D`  | `#F0E9E2`  | 8.65:1  | 4.5:1 | Pass   |
| Person chip on the accent wash       | `#6B2D1D`  | `#D3D4CC`  | 6.97:1  | 4.5:1 | Pass   |
| Person chip on the cloud wash        | `#6B2D1D`  | `#D5D1CF`  | 6.86:1  | 4.5:1 | Pass   |
| Organisation chip (org) label        | `#5E4210`  | `#F0E3C6`  | 7.30:1  | 4.5:1 | Pass   |
| Organisation chip on bg-base         | `#5E4210`  | `#E5E0D4`  | 7.05:1  | 4.5:1 | Pass   |
| Organisation chip on surface-raised  | `#5E4210`  | `#EBE6DA`  | 7.45:1  | 4.5:1 | Pass   |
| Organisation chip on surface-overlay | `#5E4210`  | `#EFEADF`  | 7.74:1  | 4.5:1 | Pass   |
| Organisation chip on the accent wash | `#5E4210`  | `#D2D5C8`  | 6.23:1  | 4.5:1 | Pass   |
| Organisation chip on the cloud wash  | `#5E4210`  | `#D5D2CB`  | 6.15:1  | 4.5:1 | Pass   |
| Address chip (address) label         | `#3C4E16`  | `#E0E7CF`  | 7.19:1  | 4.5:1 | Pass   |
| Address chip on bg-base              | `#3C4E16`  | `#E1E1D6`  | 6.95:1  | 4.5:1 | Pass   |
| Address chip on surface-raised       | `#3C4E16`  | `#E7E7DC`  | 7.35:1  | 4.5:1 | Pass   |
| Address chip on surface-overlay      | `#3C4E16`  | `#EBECE1`  | 7.68:1  | 4.5:1 | Pass   |
| Address chip on the accent wash      | `#3C4E16`  | `#CED7CA`  | 6.19:1  | 4.5:1 | Pass   |
| Address chip on the cloud wash       | `#3C4E16`  | `#D0D3CD`  | 6.05:1  | 4.5:1 | Pass   |
| ID number chip (id) label            | `#2C4163`  | `#DBE2ED`  | 7.89:1  | 4.5:1 | Pass   |
| ID number chip on bg-base            | `#2C4163`  | `#DFE0DF`  | 7.76:1  | 4.5:1 | Pass   |
| ID number chip on surface-raised     | `#2C4163`  | `#E5E6E5`  | 8.21:1  | 4.5:1 | Pass   |
| ID number chip on surface-overlay    | `#2C4163`  | `#EAEAE9`  | 8.54:1  | 4.5:1 | Pass   |
| ID number chip on the accent wash    | `#2C4163`  | `#CDD5D3`  | 6.88:1  | 4.5:1 | Pass   |
| ID number chip on the cloud wash     | `#2C4163`  | `#CFD2D5`  | 6.77:1  | 4.5:1 | Pass   |
| Contact chip (contact) label         | `#473463`  | `#E5DFED`  | 8.31:1  | 4.5:1 | Pass   |
| Contact chip on bg-base              | `#473463`  | `#E2DFDF`  | 8.18:1  | 4.5:1 | Pass   |
| Contact chip on surface-raised       | `#473463`  | `#E8E5E5`  | 8.65:1  | 4.5:1 | Pass   |
| Contact chip on surface-overlay      | `#473463`  | `#ECE9E9`  | 8.97:1  | 4.5:1 | Pass   |
| Contact chip on the accent wash      | `#473463`  | `#CFD4D3`  | 7.22:1  | 4.5:1 | Pass   |
| Contact chip on the cloud wash       | `#473463`  | `#D2D1D5`  | 7.13:1  | 4.5:1 | Pass   |
| Account chip (account) label         | `#1B5047`  | `#D4E9E5`  | 7.26:1  | 4.5:1 | Pass   |
| Account chip on bg-base              | `#1B5047`  | `#DEE2DC`  | 7.01:1  | 4.5:1 | Pass   |
| Account chip on surface-raised       | `#1B5047`  | `#E4E8E2`  | 7.41:1  | 4.5:1 | Pass   |
| Account chip on surface-overlay      | `#1B5047`  | `#E8ECE7`  | 7.69:1  | 4.5:1 | Pass   |
| Account chip on the accent wash      | `#1B5047`  | `#CBD7D0`  | 6.20:1  | 4.5:1 | Pass   |
| Account chip on the cloud wash       | `#1B5047`  | `#CDD4D3`  | 6.11:1  | 4.5:1 | Pass   |

## 6. Third-party components

React Bits `BlurText`, `CountUp`, `SpotlightCard`, `Magnet` and `LightRays` were installed with the shadcn CLI (TypeScript + Tailwind variants) into `web/src/ui/vendor/reactbits/`. Airlock's changes are listed at the top of each file: strict TypeScript fixes, settings synced in layout effects, and token-based palettes. `LightRays` also gained `paused` and `onFrame`. Radix primitives come from `radix-ui` and are styled in `web/src/ui/primitives/`. Licences are recorded in `CREDITS.md`.

## 7. Screenshot review

`web/scripts/screenshots.mjs` captures the landing page and `/lab/design` at 390, 1024 and 1440px, in both themes, with and without reduced motion, into `docs/screenshots/` as JPEG (plus above-the-fold shots of the landing page). The App Check 403s in the console during these runs are expected: reCAPTCHA rejects automated Chrome, and no debug token is configured.

Issues found in the screenshots and fixed:

1. The hero's "sent to cloud" ticket covered the sheet's masking status line. The status moved into the sheet header, and the sheet got bottom room for the ticket.
2. The ticket's title wrapped onto two lines at 1440px. The copy was shortened and the title set to one line.
3. Looping bento cards captured off screen showed an empty frame (blank receipt, empty quick read). Loops now rest on their finished frame.
4. On phones the eyebrow pill wrapped onto two lines inside a rounded pill. The copy was shortened.
5. On phones the device status pill collapsed to an unlabelled dot. It now shows a short label ("Unavailable", "Ready"; on the landing page "Needs Chrome", see 17).
6. On phones the hybrid diagram lost its column header, so the lanes had no meaning. Each row now labels "This device" and "Cloud" under 768px. A clipped bar label was shortened.
7. On phones the results table clipped its Run column. Below 640px the run moves under the description.
8. The footer stacked three link columns on phones. It now uses two columns.
9. Lighthouse flagged `aria-label` on plain chip spans. The type is now visually hidden text, so the chip reads "Person hidden as PERSON_1".
10. Lighthouse found three sub-0.001 layout shifts:
    - Proof numbers sat in a bottom-anchored `flex-col-reverse`, so they moved when labels reflowed on font swap.
    - The right-aligned hero status changed width as its text changed.
    - The decrypt's exit was taken out of flow.

    All three now hold their position; CLS is 0.

11. axe caught the original name mid-fade at low contrast. The swap is now a cut inside one grid cell, and the chip scales in at full opacity.
12. At 1024px the hero's two buttons wrapped onto separate rows. The hero now uses equal columns from 1024px and the 5:6 split from 1280px.
13. Frame tracing of the hero → Shield navigation showed the morph running, but the document text stretched while the sheet changed size. The sheet's content now has its own layout node, so motion corrects the scale.
14. The airlock crossing was cramped inside its bento card. It now has its own full-width section with room for the packet to travel and clearly visible doors, and the bento card shows a still.
15. The scan line and the "reviewing" dots never animated: motion keyframe arrays there silently stayed at their first frame (opacity 0). Both are now CSS keyframes, transform and opacity only, which the global reduced-motion rule also covers.
16. Lighthouse found tertiary grey on the teal chamber tint at 4.21:1. Zone sub-labels now use secondary text. The contrast test now covers text on both washes, which also showed the light theme's accent and cloud inks at 4.30:1, so those were darkened to `#08624F` and `#42587A`.

Fixed after the 5A design review (27 Nov 2026):

17. The landing status pill said "Unavailable" outside Chrome. On the landing page it now says "Full shield needs Chrome" ("Needs Chrome" on phones), or "On-device ready" when the model is available, with a neutral dot and no download button. The detailed model status stays inside the app.
18. A paused or screenshotted decrypt could show random characters: React Bits `DecryptedText` stayed scrambled until an IntersectionObserver fired. It was replaced by `ScrambleText`, which is time-boxed under 500 ms and rests on the readable label. `DecryptedText` was removed.
19. The proof strip showed single-test counts ("3 of 3", "5 of 5"). It now shows only masking recall and addresses and IDs until prompt 8 produces totals across all fixtures.
20. The measured results section showed a detailed table (prompt versions, v1 timings, wrongly masked words). It now shows four user-facing results and one limits line; the table and the full history moved to `docs/EVAL.md`.
21. The airlock animation's Pause control sat below the step list. It is now a small icon button beside the section title, labelled "Pause the animation" or "Play the animation".
22. Mono labels were 11 to 12px. Everything is now at least 13px, and the contrast test gained tertiary text on the washes and chips on the app surfaces. That caught surface chips in the light theme drawing pale text on a light background (about 1.1:1); they now use the chip ink.

## 8. Follow-ups

- The hero and bento loops have no pause control; reduced motion stops them, but WCAG 2.2.2 asks for a pause on auto-moving content longer than five seconds. The airlock section already has one.

## 9. Product screens

Code: `web/src/ui/screens` (screens), `web/src/ui/session` (open reviews, saving and reopening, error copy, file reading; no React in the pure modules). A review lives in this tab's memory until it finishes (`session/store.ts`), so an unfinished one shows a designed "no longer open" state after a reload. When it finishes, the raw text, the entity map and the ledger are saved on this device only (IndexedDB, `core/localStore.ts`), and the masked review goes to Firestore after a leak scan (`core/cloudStore.ts`): title (document type and date), shield level, masked text, quick read, deep review, receipt counts and prompt versions. If the browser blocks IndexedDB, a strip in the offline banner's style says the review stays open only in this tab, and everything keeps working in memory.

- **Start (`/start`).** The paper sheet holds the paste area and the drop zone (dashed accent outline and "Drop to read it on this device" while dragging). "Try a sample contract" opens a menu of the five samples and the hidden-instruction test contract. First visit only: a one-step panel to download Gemini Nano, with progress, or "Continue with Basic shield". Opening Start preloads the other screens, so the flow survives the network dropping afterwards.
- **Shield (`/shield/:id`).** Once the review has started, the screen is titled "Masking confirmed" and explains that the masking is locked, with Start over. A slim rail ("Section 2 of 3, on this device") with a moving segment and a seconds counter, so 15 to 60 seconds of masking never looks frozen. Each section appears as soon as it is masked; its values sweep, then scramble into chips in reading order, 70 ms apart. After masking: chips with a tooltip of the original value and a popover to unmask or change type; unmasked values with a dotted underline; possible names with a dashed outline; "Mask this" (or "m") on any selection. Side panel (a drawer below 1024 px): shield badge, the CountUp count line, possible names, masked by default and listed with one-click Unmask (Mask again after unmasking); in a Basic shield, "Looks right, continue" first lists any name still visible, with "Mask these" as the default and "Send anyway", groups with switches, and "Mask dates" / "Mask amounts". The quick read's on-device progress shows in the action bar.
- **Results (`/review/:id`).** The document with flagged clauses highlighted by severity on the left, the analysis on the right; tabs below 1024 px. Quick read card (type, parties, date timeline, amounts table, obligations, watch-outs, route badge), then the deep review in every state: not started, confirming, working with elapsed time, busy with a countdown, daily limit with the lite review offered, slow, offline, failed with a retry, and the result. Hidden-instruction flags get their own red-bordered card only when the deterministic detector (`core/injection.ts`) found the same sentence, "Hidden instruction found in this contract". "Show in document" switches to the document, scrolls and pulses the clause. Chat sits at the bottom.
- **The airlock dialog.** First the two zones, This device and Cloud, with the exact masked prompt colour-coded by part, the character counts and the withheld chips. On "Send masked text" the same dialog plays `AirlockCrossing` from the pipeline: out through the leak check (`prepared` → `reviewing`, 3.1 s), a calm working line with elapsed seconds, then back (`answered` → `restored`) with the answer's placeholders turning into the real values on the device, and it closes. The header text follows the stage, not the pipeline, so an instant replay never says "the answer is back" while the packet is still leaving. Offline, there is no crossing: the lite review runs on the device.
- **Receipt.** A drawer from "Privacy receipt": four headline numbers counted up from the ledger, every step with mode, route, model and time, each cloud payload exactly as sent and colour-coded by part, copy and download (.txt).
- **History (`/history`).** The saved reviews (Firestore, newest first) as a staggered list with severity counts, an empty state drawn from chip shapes, and "Delete everything" behind a typed confirmation: it wipes this device's store, deletes every saved review, then signs the anonymous user out and in again.
- **Reopening a saved review** calls no model. Where this browser holds the entity map, the Results screen restores the real names and the full receipt. Anywhere else it shows placeholders with a quiet line, "The real names for this review are stored only on the device where you created it.", hides the chat, and the receipt shows the saved counts and prompt versions only.

### Testing the screens

- `src/ui/screens/screens.test.tsx` runs the screens on the real pipeline and gateway with a scripted model: unmask a chip, mask a selection, mask or ignore a possible name, "Mask dates", the dialog text equal to the ledger payload, the busy and daily-limit states, and the receipt numbers equal to the ledger.
- `npm run e2e:app` (`scripts/app-flow.mjs`, dev server) runs the whole flow at 390 and 1440 px in both themes, plus an offline run that ends in the lite review, and saves `docs/screenshots/app/`. Automated Chrome has no Gemini Nano and reCAPTCHA refuses it, so in development builds only, `localStorage["airlock-e2e"] = "1"` swaps in a scripted model (`src/lab/e2e/scripted.ts`) behind the real gateway, ledger and pipeline. The app labels it on screen, and production builds do not contain it. Deep reviews of samples with a recording use replay while online.
- Lighthouse accessibility (snapshot mode, live state after the flow), 27 Nov 2026: Shield 100 and Results 100, at 390 and 1440 px in both themes. The first run found the side panel's headings skipping a level (98); a visually hidden h2 fixed it.

### Screenshot review of the screens (27 Nov 2026)

1. The action bar and the Results header were 92% opaque, so the document showed through them. Both are solid now.
2. The sticky side panel was taller than the viewport, so the lower groups could not be reached. It scrolls on its own now.
3. The crossing said "The answer is back" while the packet was still leaving, because replay answers instantly. The text now follows the stage.
4. The answer packet showed real names under "Answer · masked", because it was given the unmasked review. It now shows chips until `restored`, then the real values scramble in.
5. On phones the dialog's two zones overlapped (grid rows squeezed by `min-h-0`), and the copy said "on the left". Both fixed.
6. The offline run could not open the Results screen: its code was lazy-loaded after the network dropped. Opening Start now preloads the screens.
7. During masking the disabled action read "Go to the review". It reads "Looks right, continue".
8. After "Looks right, continue", going back to the Shield screen showed a document whose chips and switches silently did nothing. The locked state now says so: the title becomes "Masking confirmed", a notice reads "Masking is locked because the review has started. Start over to change it." with a Start over button (masks the same text again in a new review), and the side panel repeats the reason above its disabled switches.
9. The top bar was 90% opaque, so scrolled text slid visibly under it (a faint line behind the wordmark, a clipped title). It is solid now, like the Shield action bar and the Results header.

Fixed after hands-on testing on real Gemini Nano (27 Nov 2026):

10. Quick read: the parties line is built in code ("Landlord: X · Tenant: Y · Managing agent: Z"), without banks, witnesses or bare role words. "Key dates" hold calendar dates only; "Deadlines and notice periods" are found in code, labelled with who must act and what for, with dates computed in code ("by 18 July 2027"). Amounts such as "3 months' rent" move to Amounts.
11. "Mask this" is now a "Mask as" toolbar with the guessed type and a type picker.
12. Flagged clauses use fixed paper tints by severity (`--mark-*`), visible at all times and checked for contrast; "What seems to be missing" and "Points you could raise" bold each item's lead phrase and space the items out.
13. The offline notice is a full-width strip in the page flow, so it no longer covers the Results header. The crossing has a compact phone layout in the deep review dialog.
14. Chips keep their numbers after the missed-name safety net: newly confirmed names are numbered after the existing ones (`keepPlaceholders`).
15. Error messages say exactly what happened and, from the ledger, whether anything was sent (`cloudActivity`), with a short status/code line. "Nothing about your document was sent" appears only when the ledger shows the request never left the browser.
16. The details-kept number has one definition, `detailsKeptOnDevice`, used by the Shield panel, the airlock dialog and the receipt.

## 10. The 3D airlock story

Built on the branch `feat/3d-airlock` and merged into `main` on 29 Nov 2026; it is live on the landing page.

A pinned, scroll-driven three.js scene directly under the hero tells the product's story in four beats, with real HTML captions: "Your contract.", "Your identity stays on this device.", "Only placeholders cross the line.", "The answer comes home." Code: `web/src/ui/landing/airlock3d/`. The whole feature, including the "How it works" artwork, sits behind `SHOW_3D_AIRLOCK` in `flag.ts`; `false` brings back the previous landing page pixel for pixel (checked by full-page screenshots at 1440 and 390 px in both themes).

- **Scene.** Everything is built in code and reads left to right at every beat: the vault (a lit cabinet with one shelf per detail), the contract, the boundary, the cloud. The contract is a canvas texture of the fictional tenancy fixture (`paper.ts`). The boundary is one thin lit line on a brushed gateway whose two light doors slide along its device side; the masked copy is scanned just before the line, in the open, then glides through clear, untinted glass into a field of points. Chips are drei `MeshTransmissionMaterial` sharing one transmission buffer and lock into their shelves with a short soft pulse in their own family colour. Teal appears in at most two places in any frame: the "This device" label and the boundary line. Metals are satin with a streaked roughness map (brushed), lit by drei `Lightformer`s baked once into an environment map (no HDR file, model or texture download) and a soft key light on the gateway; no emissive edge strips. Colours come from `palette.ts` (`look.ts`); the paper is Lambert-lit so it stays the brightest object and never blooms. Light postprocessing only: bloom on HDR highlights (the boundary line, the scan line), a vignette, neutral tone mapping.
- **Timeline.** `story.ts` holds the beats, the events, the camera path and the springs (chips about 0.8 damping ratio, doors heavier), all pure and tested. Scroll progress is one passive listener that writes `--story-p` on the section (`scrollProgress.ts`); captions and stills fade with CSS `clamp()` maths, so scrolling never re-renders React.
- **Loading.** The scene is a lazy chunk (`Scene-*.js`, 278 kB gzipped: three.js, React Three Fiber, drei and postprocessing). Nothing 3D runs during page load: the GPU probe, the chunk and the scene start on the visitor's first scroll, on screens at least 768 px wide, with motion allowed and a hardware GPU. Shaders compile with `compileAsync` before the first frame and before any quality change, so the page never freezes; the matching still covers the frame until then. `scripts/check-build.mjs` fails if three.js code appears outside that chunk or if the chunk is preloaded or imported statically.
- **Rendering rules.** Device pixel ratio capped at 1.5; an on-demand frame loop that stops when nothing moves; paused off screen, in hidden tabs and whenever the inference busy signal is up. `PerformanceMonitor` steps down on declines only (to no transmission and fewer particles, then no bloom); its flip-flop fallback is not used, because it counts inclines too and downgraded a scene running at a steady 60 fps. 4x MSAA was dropped: on half-float targets it cost about 20 fps on the M3.
- **Stills.** Phones, reduced motion and software or weak GPUs get AVIF and WebP stills rendered from the same scene by `scripts/airlock-stills.mjs` (headed Chrome, both themes, full and half width), with the same captions and a cross-fade on scroll. Four more stills are the "How it works" artwork.
- **Checks.** `scripts/airlock-story.mjs` (headed Chrome; headless WebGL is software) takes the beat screenshots and the video in `docs/screenshots/3d/`, measures frame rate while scrolling, the first-scroll start-up cost, layout shift and CSP violations, and checks the pauses. `/lab/design` shows a moving 3D preview with its own frame counter for the by-hand check during a real Gemini Nano call.

### Measured on 29 Nov 2026 (MacBook Air M3, Chrome, production build on the Firebase hosting emulator with firebase.json's headers)

"Before" is the landing page without the story (`SHOW_3D_AIRLOCK = false`, as `main` was before the merge); "With the story" is the page as it is now.

| Check                                                                         | Before                              | With the story                                                                     |
| ----------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------- |
| Lighthouse 13.6 desktop (3 runs)                                              | Performance 99; CLS 0.0009          | Performance 99; CLS 0                                                              |
| Lighthouse 13.6 mobile (5 runs)                                               | Performance 81 every run; LCP 3.9 s | Performance 81 every run; LCP 3.9 s                                                |
| Scrolling through the story, headed Chrome, DPR 2 (6 passes of 8 s per theme) | 60 fps                              | 60 fps at full quality in both themes, p95 frame 16.9–17.6 ms, no frame over 25 ms |
| Initial JavaScript (gzipped)                                                  | 374.5 kB                            | 378.3 kB                                                                           |
| First scroll to first 3D frame                                                | none                                | 1.8 s, 145 ms of long tasks (the still shows meanwhile)                            |
| Pauses (busy signal forced on, off screen, hidden tab, idle)                  |                                     | 0 frames drawn in each; resumes after                                              |
| CSP violations under the real headers                                         |                                     | none                                                                               |

Not verified: the pause during a real Gemini Nano call (automated Chrome has no on-device model; use `/lab/design`), and devices other than the M3.
