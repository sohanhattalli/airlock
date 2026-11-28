import { describe, expect, it } from 'vitest';
import {
  CONFIG_DEFAULTS,
  CONFIG_FETCH_INTERVAL_MS,
  coerceBoolean,
  coerceNumber,
  coerceString,
  createConfigRefresher,
} from './configDefaults';

describe('CONFIG_DEFAULTS', () => {
  it('matches docs/SPEC.md section 6', () => {
    expect(CONFIG_DEFAULTS).toEqual({
      cloud_model_fast: 'gemini-3.5-flash-lite',
      deep_models: 'gemini-3.8-flash,gemini-3.5-flash-lite',
      deep_thinking: 'gemini-3.8-flash:LOW',
      chunk_chars: 2500,
      max_doc_chars: 60000,
      prompt_version: 'v1',
      cloud_enabled: true,
      deep_timeout_s: 35,
      max_chat_turns: 10,
      ondevice_max_input_tokens: 6000,
    });
  });
});

describe('coercion', () => {
  it('falls back on empty or invalid numbers', () => {
    expect(coerceNumber('3000', 1)).toBe(3000);
    expect(coerceNumber('', 1)).toBe(1);
    expect(coerceNumber('abc', 1)).toBe(1);
    expect(coerceNumber('0', 1)).toBe(0);
  });
  it('parses booleans and falls back otherwise', () => {
    expect(coerceBoolean('false', true)).toBe(false);
    expect(coerceBoolean('TRUE', false)).toBe(true);
    expect(coerceBoolean('maybe', true)).toBe(true);
  });
  it('falls back on empty strings', () => {
    expect(coerceString('', 'x')).toBe('x');
    expect(coerceString('gemini-3.8-flash', 'x')).toBe('gemini-3.8-flash');
  });
});

describe('createConfigRefresher', () => {
  it('fetches at most once per interval, one at a time, and survives a failed fetch', async () => {
    let t = 0;
    let calls = 0;
    let fail = true;
    const r = createConfigRefresher(
      async () => {
        calls++;
        if (fail) throw new Error('offline');
      },
      CONFIG_FETCH_INTERVAL_MS,
      () => t,
    );
    r.maybeRefresh(); // the start-up fetch just happened
    expect(calls).toBe(0);
    t = CONFIG_FETCH_INTERVAL_MS;
    r.maybeRefresh();
    r.maybeRefresh(); // already running
    expect(calls).toBe(1);
    await r.settled();
    fail = false;
    t += CONFIG_FETCH_INTERVAL_MS - 1;
    r.maybeRefresh();
    expect(calls).toBe(1);
    t += 1;
    r.maybeRefresh();
    await r.settled();
    expect(calls).toBe(2);
  });

  it('uses a 5 minute interval in production', () => {
    expect(CONFIG_FETCH_INTERVAL_MS).toBe(300_000);
  });
});
