// Failed and timed-out calls name the model that was tried, in the ledger, the receipt and its text.
import { describe, expect, it } from 'vitest';
import { deepReview } from '../../core/deepReview';
import { buildReceipt } from '../../core/receipt';
import { fakeGateway, ON_DEVICE } from '../../core/testing/fakeGateway';
import type { EntityMap, LedgerEntry } from '../../core/types';
import { failureKind, modelName, receiptText } from './receiptText';

const map: EntityMap = { docId: 'd', shieldLevel: 'full', entities: [] };
const row = (over: Partial<LedgerEntry>): LedgerEntry => ({
  id: '1',
  docId: 'd',
  kind: 'call',
  step: 'deepReview',
  modeRequested: 'ONLY_IN_CLOUD',
  routeUsed: null,
  charsIn: 10,
  charsOut: 0,
  payload: 'p',
  ms: 35000,
  at: '2026-11-28T00:00:00.000Z',
  promptVersion: 'deepReview.v1',
  settings: { cloudModel: 'gemini-3.8-flash', maxOutputTokens: 16384, schema: 'deepReview' },
  attempt: 1,
  ok: false,
  ...over,
});

describe('model on failed rows', () => {
  it('names the tried model and how the call ended', () => {
    const timedOut = row({ timeout: { afterMs: 35000, model: 'gemini-3.8-flash' } });
    expect(modelName(timedOut)).toBe('gemini-3.8-flash');
    expect(failureKind(timedOut)).toBe('timed out after 35 s');
    expect(failureKind(row({ error: 'FirebaseError: [500 ] busy' }))).toBe('HTTP 500');
    expect(failureKind(row({ rateLimit: { status: 429, model: 'gemini-3.8-flash' } }))).toBe(
      'rate limited (429)',
    );
    expect(
      modelName(
        row({
          modeRequested: 'PREFER_ON_DEVICE',
          settings: { cloudModel: 'gemini-3.5-flash-lite', maxOutputTokens: 4096, schema: null },
        }),
      ),
    ).toBe('Gemini Nano or gemini-3.5-flash-lite');
    expect(modelName(row({ kind: 'blocked' }))).toBe('—');
  });

  it('puts the tried model in the copied receipt text', () => {
    const r = buildReceipt('d', 'text', map, [
      row({ timeout: { afterMs: 35000, model: 'gemini-3.8-flash' } }),
    ]);
    const text = receiptText(r, map, 'T');
    expect(text).toContain(
      '- Deep review | asked ONLY_IN_CLOUD | ran no answer | tried gemini-3.8-flash | 35.0 s | timed out after 35 s',
    );
    expect(text).not.toMatch(/\| — \|/);
  });

  it('records the tried model on timed-out ledger rows', async () => {
    const never = () => new Promise<never>(() => undefined);
    const fake = fakeGateway(
      (_p, kind) => (kind === 'deepReview' ? never() : { text: '{"flags":[]}', source: ON_DEVICE }),
      { deepModels: () => ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], deepTimeoutMs: () => 10 },
    );
    await deepReview('d', 'The Tenant pays rent.', map, fake.gateway, {
      promptVersion: 'v1',
      chunkChars: 2500,
      online: true,
    }).catch(() => undefined);
    const failed = fake.ledger.entriesFor('d').filter((e) => e.step === 'deepReview' && !e.ok);
    expect(failed.map((e) => [e.settings.cloudModel, e.timeout?.model])).toEqual([
      ['gemini-3.8-flash', 'gemini-3.8-flash'],
      ['gemini-3.5-flash-lite', 'gemini-3.5-flash-lite'],
    ]);
    expect(failed.map(modelName)).toEqual(['gemini-3.8-flash', 'gemini-3.5-flash-lite']);
  });
});
