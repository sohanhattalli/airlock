// Remote Config: every key in docs/SPEC.md section 6 has an in-code default of the right value and
// type, and web/src/firebase/config.ts reads it through a typed getter.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONFIG_DEFAULTS } from '../src/core/configDefaults';

const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const spec = read('../../docs/SPEC.md');
const section = spec.slice(spec.indexOf('## 6.'), spec.indexOf('## 7.'));
const rows = [...section.matchAll(/^\|\s*`([a-z_]+)`\s*\|\s*`?([^|`]+?)`?\s*\|/gm)].map((m) => ({
  key: m[1]!,
  raw: m[2]!.trim(),
}));
const config = read('../src/firebase/config.ts');

describe('Remote Config keys', () => {
  it('lists the same keys in SPEC section 6 and CONFIG_DEFAULTS', () => {
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.map((r) => r.key).sort()).toEqual(Object.keys(CONFIG_DEFAULTS).sort());
  });

  it('uses the SPEC default and type for every key', () => {
    for (const { key, raw } of rows) {
      const value = CONFIG_DEFAULTS[key as keyof typeof CONFIG_DEFAULTS];
      const expected: unknown = raw.startsWith('"')
        ? JSON.parse(raw)
        : raw === 'true' || raw === 'false'
          ? raw === 'true'
          : Number(raw);
      expect([key, value]).toEqual([key, expected]);
    }
  });

  it('reads every key through a typed getter in firebase/config.ts', () => {
    for (const key of Object.keys(CONFIG_DEFAULTS)) {
      const read = new RegExp(`(str|num)\\('${key}'\\)|getValue\\(remoteConfig, '${key}'\\)`);
      expect([key, read.test(config)]).toEqual([key, true]);
    }
  });

  it('has no cloud_model_deep or cloud_model_deep_fallback key any more', () => {
    expect(Object.keys(CONFIG_DEFAULTS)).not.toContain('cloud_model_deep');
    expect(Object.keys(CONFIG_DEFAULTS)).not.toContain('cloud_model_deep_fallback');
  });
});

describe('Remote Config fetching', () => {
  it('fetches every 5 minutes in production and refreshes before the kill switch is read', () => {
    expect(config).toMatch(
      /minimumFetchIntervalMillis\s*=\s*import\.meta\.env\.DEV\s*\?\s*0\s*:\s*CONFIG_FETCH_INTERVAL_MS/,
    );
    expect(config).toMatch(/export const configReady[^;]*fetchAndActivate\(remoteConfig\)/s);
    expect(config).toMatch(
      /export function isCloudEnabled\(\): boolean \{\s*refresher\.maybeRefresh\(\);/,
    );
  });
});
