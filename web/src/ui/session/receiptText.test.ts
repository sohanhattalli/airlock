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

describe('"masked" only when nothing was sent unmasked by choice', () => {
  const entity = (id: string, type: 'PERSON' | 'DATE', value: string, enabled: boolean) => ({
    id,
    type,
    placeholder: `[${id}]`,
    value,
    variants: [],
    source: 'model' as const,
    enabled,
  });
  const choiceMap: EntityMap = {
    docId: 'd',
    shieldLevel: 'basic',
    entities: [
      entity('PERSON_1', 'PERSON', 'Ada Example', false), // unmasked by the person, and sent
      entity('PERSON_2', 'PERSON', 'Bo Other', false), // unmasked, but never sent
      entity('DATE_1', 'DATE', '3 May 2027', false), // visible by default, not a choice
      entity('PERSON_3', 'PERSON', 'Cy Masked', true),
    ],
  };
  const sent = row({
    routeUsed: 'IN_CLOUD',
    ok: true,
    payload: 'Review:\n<<<\nAda Example signs on 3 May 2027 with [PERSON_3].\n>>>',
  });

  it('counts unmasked values that were sent, plus "Send anyway" items', () => {
    const event = row({ id: '2', kind: 'event', ok: true, unmaskedByChoice: 2 });
    const r = buildReceipt('d', 'text', choiceMap, [sent, event]);
    expect(r.unmaskedByChoice).toBe(3);
    expect(receiptText(r, choiceMap, 'T')).toContain(
      'Contract characters sent to the cloud (masked, except 3 items you chose to send):',
    );
  });

  it('says "masked" when nothing was sent unmasked by choice', () => {
    const allMasked: EntityMap = {
      ...choiceMap,
      entities: [entity('PERSON_1', 'PERSON', 'Ada Example', true)],
    };
    const r = buildReceipt('d', 'text', allMasked, [sent]);
    expect(r.unmaskedByChoice).toBe(0);
    expect(receiptText(r, allMasked, 'T')).toContain(
      'Contract characters sent to the cloud (masked):',
    );
  });

  it('counts nothing when nothing reached the cloud', () => {
    const event = row({ id: '2', kind: 'event', ok: true, unmaskedByChoice: 2 });
    expect(buildReceipt('d', 'text', choiceMap, [event]).unmaskedByChoice).toBe(0);
  });

  it('uses the singular for one item', () => {
    const r = buildReceipt('d', 'text', choiceMap, [sent]);
    expect(r.unmaskedByChoice).toBe(1);
    expect(receiptText(r, choiceMap, 'T')).toContain('(masked, except 1 item you chose to send)');
  });
});
