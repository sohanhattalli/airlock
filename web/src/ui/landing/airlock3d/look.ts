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
    /** Brushed metal: the gateway frame and the vault cabinet. */
    frame: dark ? t['text-secondary'] : t['surface-overlay'],
    /** The doors: the lightest metal in the scene, so their shape reads against the room. */
    door: dark ? t['text-primary'] : t['surface-raised'],
    vault: dark ? t['text-secondary'] : t['surface-overlay'],
    /** The lit inside of the vault cabinet. */
    interior: dark ? t['surface-overlay'] : t['surface-raised'],
    interiorGlow: dark ? 0.2 : 0.04,
    /** Metalness of the brushed parts. */
    metal: dark ? 0.45 : 0.3,
    /** The one boundary between this device and the cloud (with the device label, the only teal). */
    boundary: dark ? t.accent : t['accent-ink'],
    /** A soft key light on the gateway, so the doors read as light brushed metal. */
    gateLight: dark ? 14 : 6,
    /** Side light from the device side: neutral, so geometry never picks up a teal cast. */
    rimColour: t['text-primary'],
    /** Opacity of a light membrane filling the doorway (off: the thin line reads cleaner). */
    membrane: 0,
    /** Opacity of the tunnel's clear glass: present in reflections, no tint, no blur. */
    glass: dark ? 0.06 : 0.1,
    /** The lowest room light in beat 1, as a share of the full environment. */
    roomMin: dark ? 0.12 : 0.8,
    hemi: dark ? 0.35 : 0.85,
    /** Self-light of the paper (emissive), so it reads as the brightest object under the lamp. */
    paperGlow: dark ? 0.55 : 0.12,
    key: dark ? 46 : 16,
    rim: dark ? 8 : 4,
    cloudLight: dark ? 26 : 10,
    env: dark ? 1.1 : 1.05,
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
