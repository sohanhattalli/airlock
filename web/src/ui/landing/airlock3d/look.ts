// Colours and light levels for the airlock scene, per theme, all from the palette tokens.
import { THEMES, type ThemeName } from '../../theme/palette';

/** Quality tiers: 2 full, 1 without transmission, 0 also without bloom and with fewer particles. */
export type Tier = 0 | 1 | 2;

/** Colours and light levels per theme, all from the palette tokens (docs/DESIGN.md). */
export function lookFor(theme: ThemeName) {
  const t = THEMES[theme];
  const dark = theme === 'dark';
  return {
    bg: t['bg-base'],
    paper: t.paper,
    accent: t.accent,
    cloud: t.cloud,
    frame: dark ? t['text-tertiary'] : t['surface-overlay'],
    door: dark ? t['text-secondary'] : t['text-secondary'],
    vault: dark ? t['text-tertiary'] : t['surface-raised'],
    panel: dark ? t['surface-overlay'] : t['text-secondary'],
    /** Metalness of the frame and vault: brushed metal in the dark, satin hardware in the light. */
    metal: dark ? 0.85 : 0.3,
    /** The lowest room light in beat 1, as a share of the full environment. */
    roomMin: dark ? 0.12 : 0.8,
    slot: dark ? t['bg-base'] : t['text-primary'],
    hemi: dark ? 0.35 : 0.85,
    /** Self-light of the paper (emissive), so it reads as the brightest object under the lamp. */
    paperGlow: dark ? 0.55 : 0.12,
    key: dark ? 46 : 16,
    rim: dark ? 14 : 6,
    cloudLight: dark ? 26 : 10,
    env: dark ? 0.85 : 1.05,
    lampPool: dark ? 0.1 : 0.45,
    shadow: dark ? 0.78 : 0.22,
    shadowColour: dark ? '#000000' : t.ink,
    particles: dark ? t.cloud : t['cloud-ink'],
    particleOpacity: dark ? 0.85 : 0.6,
    additive: dark,
    vignette: dark ? 0.5 : 0.18,
    /** Bloom only on what is brighter than this (HDR), so the paper itself never glows. */
    bloomThreshold: dark ? 1 : 1.15,
    bloom: dark ? 0.6 : 0.35,
  };
}
