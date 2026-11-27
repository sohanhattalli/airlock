// @vitest-environment node
// Design review 5A: no text in the product UI is smaller than 13 px, mono labels included.
// The hidden /lab diagnostics panels are out of scope; /lab/design is in, because it shows the system.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const ROOTS = ['ui', 'lab/design', 'App.tsx', 'NotFoundPage.tsx'];
const MIN_PX = 13;

function files(path: string): string[] {
  if (statSync(path).isFile()) return /\.(tsx?|css)$/.test(path) ? [path] : [];
  return readdirSync(path).flatMap((name) => files(join(path, name)));
}

/** Every font-size class or declaration that can render below MIN_PX, as "file: match". */
function tooSmall(): string[] {
  const out: string[] = [];
  for (const file of ROOTS.flatMap((r) => files(join(SRC, r)))) {
    const text = readFileSync(file, 'utf8');
    const where = file.slice(SRC.length + 1);
    for (const m of text.matchAll(/\btext-(xs|2xs|\[(?:length:)?([\d.]+)(rem|px|em)\])/g)) {
      const [whole, , n, unit] = m;
      if (!n) out.push(`${where}: ${whole}`);
      else if (unit === 'em') out.push(`${where}: ${whole} (relative, use max(…, 0.8125rem))`);
      else if (Number(n) * (unit === 'rem' ? 16 : 1) < MIN_PX) out.push(`${where}: ${whole}`);
    }
    for (const m of text.matchAll(/max\(([\d.]+)em,\s*([\d.]+)rem\)/g)) {
      if (Number(m[2]) * 16 < MIN_PX) out.push(`${where}: ${m[0]}`);
    }
    for (const m of text.matchAll(/font-size:\s*([\d.]+)(rem|px)/g)) {
      if (Number(m[1]) * (m[2] === 'rem' ? 16 : 1) < MIN_PX) out.push(`${where}: ${m[0]}`);
    }
  }
  return out;
}

describe('text size', () => {
  it(`never goes below ${MIN_PX} px in the product UI`, () => {
    expect(tooSmall()).toEqual([]);
  });

  it('keeps the caption token at 13 px', () => {
    const css = readFileSync(join(SRC, 'ui/theme/tokens.css'), 'utf8');
    expect(css).toMatch(/--text-caption: 0\.8125rem;/);
  });
});
