// Basic shield (no Gemini Nano, as in Safari): the deterministic layer alone must keep every
// person, email, phone, ID, IBAN and address out of everything sent to the cloud.
import { InferenceSource } from 'firebase/ai';
import { describe, expect, it } from 'vitest';
import { createGateway, type ModelLike } from './gateway';
import { createLedger } from './ledger';
import { namesLeftVisible } from './nameCandidates';
import { createPipeline, type PipelineState } from './pipeline';
import { promptKind } from './testing/fakeGateway';
import { loadFixtures } from './testing/fixtures';

const QUICK = JSON.stringify({
  docType: 'Services agreement',
  parties: [],
  keyDates: [],
  money: [],
  obligations: [],
  watchOuts: [],
});
const DEEP = JSON.stringify({
  summary: 'A fixed-fee design agreement.',
  flags: [],
  missingClauses: [],
  negotiationPoints: [],
});

/** A gateway in a browser without the on-device API, over a cloud model that records every prompt. */
function noNano() {
  const sent: { kind: string; prompt: string }[] = [];
  const ledger = createLedger();
  const gateway = createGateway({
    config: {
      cloudEnabled: () => true,
      cloudModelFast: () => 'gemini-3.5-flash-lite',
      deepModels: () => ['gemini-3.8-flash'],
      ondeviceMaxInputTokens: () => 6000,
    },
    ledger,
    hasDeviceApi: () => false,
    sleep: async () => {},
    createModel: (): ModelLike => ({
      generateContent: async (prompt: string) => {
        const kind = promptKind(prompt);
        sent.push({ kind, prompt });
        const text = kind === 'quickRead' ? QUICK : kind === 'deepReview' ? DEEP : '{}';
        return { response: { text: () => text, inferenceSource: InferenceSource.IN_CLOUD } };
      },
      initializeDeviceModel: async () => {},
    }),
  });
  return { gateway, ledger, sent };
}

const PROTECTED = ['PERSON', 'EMAIL', 'PHONE', 'ID', 'ACCOUNT', 'ADDRESS'];

describe.each(loadFixtures().map((f) => f.name))('Basic shield, %s', (name) => {
  const f = loadFixtures().find((x) => x.name === name)!;

  it('sends no person, email, phone, ID, IBAN or address to the cloud', async () => {
    const { gateway, ledger, sent } = noNano();
    const p = createPipeline({
      gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => true,
      newDocId: () => 'd',
    });
    await p.ingest(f.text);
    const shield = p.getState() as Extract<PipelineState, { status: 'awaitingShieldReview' }>;
    expect(shield.status).toBe('awaitingShieldReview');
    expect(shield.doc.map.shieldLevel).toBe('basic');
    // Nothing for the "Send anyway" check to ask about: every name-like value is masked.
    expect(namesLeftVisible(shield.doc.originalText, shield.doc.map)).toEqual([]);
    await p.confirmShield();
    p.requestDeepReview();
    await p.confirmDeepReview();
    expect(p.getState().status).toBe('done');

    // The quick read (cloud fallback) and the deep review were really sent...
    expect(new Set(sent.map((s) => s.kind))).toEqual(new Set(['quickRead', 'deepReview']));
    const cloud = ledger.entriesFor('d').filter((e) => e.routeUsed === 'IN_CLOUD');
    const outgoing = [...sent.map((s) => s.prompt), ...cloud.map((e) => e.payload)].join('\n');
    // ...and none of it holds a protected value.
    const leaked = f.truth.entities
      .filter((e) => PROTECTED.includes(e.type))
      // Known limit (docs/SPEC.md 3f): a one-word name ("Wulandari") needs the on-device model.
      .filter((e) => !(e.type === 'PERSON' && !/\s/.test(e.value)))
      .filter((e) => outgoing.includes(e.value))
      .map((e) => `${e.type}: ${e.value}`);
    expect(leaked).toEqual([]);
  });
});
