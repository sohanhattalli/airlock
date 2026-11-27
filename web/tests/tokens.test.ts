// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { aaThreshold, contrastRatio, over } from '../src/ui/theme/contrast';
import {
  CHIPS,
  MARKS,
  THEMES,
  WASHES,
  chipOnSurface,
  contrastPairs,
  type ChipKind,
  type ThemeName,
} from '../src/ui/theme/palette';

// Read from disk: Vitest stubs CSS imports, even with ?raw.
const css = readFileSync(
  fileURLToPath(new URL('../src/ui/theme/tokens.css', import.meta.url)),
  'utf8',
);

/** Reads `--name: value;` declarations from the first block that starts with `selector {`. */
function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`No ${selector} block`);
  const end = css.indexOf('\n}', start);
  const out: Record<string, string> = {};
  for (const m of css.slice(start, end).matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{3,6});/g)) {
    out[m[1]!] = m[2]!.toUpperCase();
  }
  return out;
}

describe('contrast maths', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeCloseTo(4.48, 2);
    expect(over('#FFFFFF', 0.5, '#000000')).toBe('#808080');
  });
});

describe('tokens.css matches palette.ts', () => {
  const dark = block(':root');
  const light = { ...dark, ...block(":root[data-theme='light']") };
  const byTheme: Record<ThemeName, Record<string, string>> = { dark, light };

  for (const theme of ['dark', 'light'] as const) {
    it(`has every ${theme} colour`, () => {
      for (const [key, value] of Object.entries(THEMES[theme])) {
        expect(byTheme[theme][key], `--${key} (${theme})`).toBe(value.toUpperCase());
      }
    });
  }

  it('has the same washes', () => {
    const wash = (selector: string, name: string) => {
      const start = css.indexOf(`${selector} {`);
      const m = new RegExp(`--${name}-wash: rgb\\((\\d+) (\\d+) (\\d+) / ([\\d.]+)\\)`).exec(
        css.slice(start, css.indexOf('\n}', start)),
      );
      if (!m) throw new Error(`No --${name}-wash in ${selector}`);
      const hex = `#${[m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('')}`;
      return [hex.toUpperCase(), Number(m[4])];
    };
    for (const [theme, selector] of [
      ['dark', ':root'],
      ['light', ":root[data-theme='light']"],
    ] as const) {
      expect(wash(selector, 'accent')).toEqual(WASHES[theme].accent);
      expect(wash(selector, 'cloud')).toEqual(WASHES[theme].cloud);
    }
  });

  it('has every chip colour', () => {
    for (const [kind, c] of Object.entries(CHIPS)) {
      expect(dark[`chip-${kind}-bg`]).toBe(c.bg);
      expect(dark[`chip-${kind}-line`]).toBe(c.line);
      expect(dark[`chip-${kind}-ink`]).toBe(c.ink);
    }
  });

  it('has every highlight colour', () => {
    for (const [sev, m] of Object.entries(MARKS)) {
      expect(dark[`mark-${sev}-bg`]).toBe(m.bg);
      expect(dark[`mark-${sev}-line`]).toBe(m.line);
    }
  });

  it('has every surface chip ink, per theme', () => {
    for (const kind of Object.keys(CHIPS) as ChipKind[]) {
      expect(dark[`chip-${kind}-on-surface`], `${kind} dark`).toBe(chipOnSurface('dark', kind));
      expect(light[`chip-${kind}-on-surface`], `${kind} light`).toBe(chipOnSurface('light', kind));
    }
  });
});

describe('WCAG AA', () => {
  for (const theme of ['dark', 'light'] as const) {
    it(`every ${theme} pair passes`, () => {
      const failing = contrastPairs(theme)
        .map((p) => ({ ...p, ratio: contrastRatio(p.fg, p.bg) }))
        .filter((p) => p.ratio < aaThreshold(p.use))
        .map((p) => `${p.where}: ${p.ratio.toFixed(2)}`);
      expect(failing).toEqual([]);
    });
  }

  it('keeps the paper the brightest surface in both themes', () => {
    for (const theme of ['dark', 'light'] as const) {
      const t = THEMES[theme];
      for (const layer of [t['bg-base'], t['surface-raised'], t['surface-overlay']]) {
        expect(contrastRatio(t.paper, '#000000')).toBeGreaterThan(contrastRatio(layer, '#000000'));
      }
    }
  });
});
