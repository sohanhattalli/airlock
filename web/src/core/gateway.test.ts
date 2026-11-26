import { describe, expect, it, vi } from 'vitest';
import { InferenceMode, InferenceSource } from 'firebase/ai';
import { buildMaskPrompt, extractDocument } from './entities';
import { runShield } from './shield';
import { buildEntityMap } from './entityMap';
import {
  BACKOFF_MS,
  BudgetError,
  CloudDisabledError,
  createGateway,
  estimateTokens,
  GatewayMisuseError,
  isTransient,
  LeakError,
  RawRouteError,
  SchemaError,
  type GatewayConfig,
  type ModelLike,
} from './gateway';
import { createLedger } from './ledger';
import type { EntityMap } from './types';

type Reply = { text: string; source?: string } | Error;

function fakeModels(replies: Reply[]) {
  const calls: string[] = [];
  const created: unknown[] = [];
  const queue = [...replies];
  const model: ModelLike = {
    generateContent: vi.fn(async (prompt: string) => {
      calls.push(prompt);
      const r = queue.shift();
      if (!r) throw new Error('no reply queued');
      if (r instanceof Error) throw r;
      return {
        response: { text: () => r.text, inferenceSource: r.source ?? InferenceSource.ON_DEVICE },
      };
    }),
    initializeDeviceModel: vi.fn(async () => {}),
  };
  return {
    calls,
    created,
    createModel: (params: unknown) => {
      created.push(params);
      return model;
    },
  };
}

function setup(replies: Reply[], overrides: Partial<GatewayConfig> = {}) {
  const ledger = createLedger();
  const fakes = fakeModels(replies);
  const sleep = vi.fn((ms: number) => Promise.resolve(void ms));
  const gateway = createGateway({
    config: {
      cloudEnabled: () => true,
      cloudModelFast: () => 'gemini-3.5-flash-lite',
      cloudModelDeep: () => 'gemini-4-hydrogen',
      ondeviceMaxInputTokens: () => 6000,
      ...overrides,
    },
    ledger,
    createModel: fakes.createModel,
    sleep,
    schemas: {
      quickRead: {
        name: 'test.quickRead',
        def: { kind: 'object', properties: { ok: { kind: 'boolean' } } },
      },
      deepReview: {
        name: 'test.deepReview',
        def: { kind: 'object', properties: { ok: { kind: 'boolean' } } },
      },
    },
  });
  return { gateway, ledger, sleep, ...fakes };
}

const map: EntityMap = buildEntityMap(
  'doc',
  'Priya Venkataraman pays.',
  [],
  [{ text: 'Priya Venkataraman', type: 'PERSON' }],
  'full',
);
const MASK_JSON = JSON.stringify({ entities: [{ text: 'Priya Venkataraman', type: 'PERSON' }] });

describe('gateway checks before calling', () => {
  it.each(['PRIYA VENKATARAMAN', 'priya   venkataraman', 'Priya\nVenkataraman'])(
    'throws LeakError for %j, calls nothing, and still writes the ledger',
    async (variant) => {
      const { gateway, ledger, calls } = setup([]);
      const err = await gateway
        .runModel({
          docId: 'doc',
          step: 'quickRead',
          prompt: `Summarise: ${variant} pays rent.`,
          entityMap: map,
          promptVersion: 'qr.v1',
        })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(LeakError);
      expect((err as LeakError).placeholders).toEqual(['[PERSON_1]']);
      expect((err as Error).message).not.toMatch(/priya/i);
      expect(calls).toHaveLength(0);
      const [entry] = ledger.entriesFor('doc');
      expect(entry).toMatchObject({ kind: 'blocked', ok: false, payload: '', step: 'quickRead' });
      expect(entry!.error).toMatch(/LeakError/);
      expect(entry!.error).not.toMatch(/priya/i);
    },
  );

  it('passes a masked prompt', async () => {
    const { gateway, calls } = setup([{ text: '{"ok":true}' }]);
    const r = await gateway.runModel({
      docId: 'doc',
      step: 'quickRead',
      prompt: '[PERSON_1] pays rent.',
      entityMap: map,
      promptVersion: 'qr.v1',
    });
    expect(r.json).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
  });

  it('rejects allowRaw for quickRead as a programming error', async () => {
    const { gateway, calls, ledger } = setup([]);
    await expect(
      gateway.runModel({
        docId: 'doc',
        step: 'quickRead',
        prompt: 'x',
        entityMap: map,
        allowRaw: true,
        promptVersion: 'qr.v1',
      }),
    ).rejects.toBeInstanceOf(GatewayMisuseError);
    expect(calls).toHaveLength(0);
    expect(ledger.entriesFor('doc')[0]!.kind).toBe('blocked');
  });

  it('runs quickRead ONLY_ON_DEVICE when the kill switch is off, and notes it', async () => {
    const { gateway, calls, created, ledger } = setup([{ text: '{"ok":true}' }], {
      cloudEnabled: () => false,
    });
    const r = await gateway.runModel({
      docId: 'doc',
      step: 'quickRead',
      prompt: '[PERSON_1]',
      entityMap: map,
      promptVersion: 'qr.v1',
    });
    expect(r.json).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(created[0]).toMatchObject({ mode: InferenceMode.ONLY_ON_DEVICE });
    expect(created[0]).not.toHaveProperty('inCloudParams');
    expect(ledger.entriesFor('doc')[0]).toMatchObject({
      modeRequested: 'ONLY_ON_DEVICE',
      settings: { cloudModel: null, maxOutputTokens: null },
      note: expect.stringMatching(/cloud_enabled is false/),
    });
  });

  it.each(['deepReview', 'chat'] as const)(
    'blocks %s with CloudDisabledError when the kill switch is off',
    async (step) => {
      const { gateway, calls, ledger } = setup([], { cloudEnabled: () => false });
      const err = await gateway
        .runModel({
          docId: 'doc',
          step,
          prompt: '[PERSON_1]',
          entityMap: map,
          promptVersion: 'x.v1',
        })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(CloudDisabledError);
      expect((err as Error).message).toMatch(/switched off .* needs the cloud\. Nothing was sent/);
      expect(calls).toHaveLength(0);
      expect(ledger.entriesFor('doc')[0]).toMatchObject({ kind: 'blocked', ok: false });
    },
  );

  it('leaves on-device-only steps alone when the kill switch is off', async () => {
    const { gateway, calls } = setup([{ text: MASK_JSON }], { cloudEnabled: () => false });
    await gateway.runModel({
      docId: 'doc',
      step: 'mask',
      prompt: 'Priya Venkataraman',
      entityMap: map,
      allowRaw: true,
      promptVersion: 'mask.v1',
    });
    expect(calls).toHaveLength(1);
  });

  it('switches back to PREFER_ON_DEVICE when the kill switch turns on again', async () => {
    let enabled = false;
    const { gateway, created } = setup([{ text: '{"ok":true}' }, { text: '{"ok":true}' }], {
      cloudEnabled: () => enabled,
    });
    await gateway.runModel({
      docId: 'doc',
      step: 'quickRead',
      prompt: '[PERSON_1]',
      entityMap: map,
      promptVersion: 'qr.v1',
    });
    enabled = true;
    await gateway.runModel({
      docId: 'doc',
      step: 'quickRead',
      prompt: '[PERSON_1]',
      entityMap: map,
      promptVersion: 'qr.v1',
    });
    expect(created.map((p) => (p as { mode: string }).mode)).toEqual([
      InferenceMode.ONLY_ON_DEVICE,
      InferenceMode.PREFER_ON_DEVICE,
    ]);
  });

  it('throws BudgetError without calling when the estimate is over budget', async () => {
    const { gateway, calls } = setup([], { ondeviceMaxInputTokens: () => 10 });
    const err = await gateway
      .runModel({
        docId: 'doc',
        step: 'mask',
        prompt: 'x'.repeat(36),
        entityMap: map,
        allowRaw: true,
        promptVersion: 'mask.v1',
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(BudgetError);
    expect((err as BudgetError).estimatedTokens).toBe(11);
    expect(calls).toHaveLength(0);
    expect(estimateTokens('x'.repeat(35))).toBe(10);
  });
});

describe('gateway after calling', () => {
  it('throws RawRouteError when a mask call reports IN_CLOUD, and discards the response', async () => {
    const { gateway, ledger } = setup([{ text: MASK_JSON, source: InferenceSource.IN_CLOUD }]);
    await expect(
      gateway.runModel({
        docId: 'doc',
        step: 'mask',
        prompt: 'raw text',
        entityMap: map,
        allowRaw: true,
        promptVersion: 'mask.v1',
      }),
    ).rejects.toBeInstanceOf(RawRouteError);
    const [entry] = ledger.entriesFor('doc');
    expect(entry).toMatchObject({ kind: 'call', routeUsed: 'IN_CLOUD', ok: false, charsOut: 0 });
  });

  it('records route, settings, payload and prompt version on success', async () => {
    const { gateway, ledger, created } = setup([{ text: MASK_JSON }]);
    const r = await gateway.runModel({
      docId: 'doc',
      step: 'mask',
      prompt: 'P',
      entityMap: map,
      allowRaw: true,
      promptVersion: 'mask.v1',
    });
    expect(r.route).toBe('ON_DEVICE');
    expect(ledger.entriesFor('doc')[0]).toMatchObject({
      kind: 'call',
      step: 'mask',
      modeRequested: 'ONLY_ON_DEVICE',
      routeUsed: 'ON_DEVICE',
      payload: 'P',
      charsIn: 1,
      charsOut: MASK_JSON.length,
      promptVersion: 'mask.v1',
      settings: { cloudModel: null, maxOutputTokens: null, schema: 'maskEntities.v1' },
      attempt: 1,
      ok: true,
    });
    expect(created[0]).toMatchObject({
      mode: InferenceMode.ONLY_ON_DEVICE,
      onDeviceParams: { promptOptions: { responseConstraint: expect.anything() } },
    });
    expect(created[0]).not.toHaveProperty('inCloudParams');
  });

  it('configures cloud model, output limit and schema for quickRead', async () => {
    const { gateway, created, ledger } = setup([
      { text: '{"ok":false}', source: InferenceSource.IN_CLOUD },
    ]);
    await gateway.runModel({
      docId: 'doc',
      step: 'quickRead',
      prompt: '[PERSON_1]',
      entityMap: map,
      promptVersion: 'qr.v1',
    });
    expect(created[0]).toMatchObject({
      mode: InferenceMode.PREFER_ON_DEVICE,
      inCloudParams: {
        model: 'gemini-3.5-flash-lite',
        generationConfig: { maxOutputTokens: 4096, responseMimeType: 'application/json' },
      },
    });
    expect(ledger.entriesFor('doc')[0]!.settings).toEqual({
      cloudModel: 'gemini-3.5-flash-lite',
      maxOutputTokens: 4096,
      schema: 'test.quickRead',
      thinkingLevel: null,
    });
  });

  it('caches one model instance per step', async () => {
    const { gateway, created } = setup([{ text: MASK_JSON }, { text: MASK_JSON }]);
    for (let i = 0; i < 2; i++) {
      await gateway.runModel({
        docId: 'doc',
        step: 'mask',
        prompt: 'P',
        entityMap: map,
        allowRaw: true,
        promptVersion: 'mask.v1',
      });
    }
    expect(created).toHaveLength(1);
  });

  it('retries once on a schema failure, then throws SchemaError', async () => {
    const { gateway, ledger, calls } = setup([
      { text: 'not json' },
      { text: '{"entities":"nope"}' },
    ]);
    await expect(
      gateway.runModel({
        docId: 'doc',
        step: 'mask',
        prompt: 'P',
        entityMap: map,
        allowRaw: true,
        promptVersion: 'mask.v1',
      }),
    ).rejects.toBeInstanceOf(SchemaError);
    expect(calls).toHaveLength(2);
    expect(ledger.entriesFor('doc').map((e) => [e.attempt, e.ok])).toEqual([
      [1, false],
      [2, false],
    ]);
  });

  it('recovers when the schema retry succeeds', async () => {
    const { gateway } = setup([{ text: '{}' }, { text: '```json\n' + MASK_JSON + '\n```' }]);
    const r = await gateway.runModel({
      docId: 'doc',
      step: 'mask',
      prompt: 'P',
      entityMap: map,
      allowRaw: true,
      promptVersion: 'mask.v1',
    });
    expect(r.json).toEqual(JSON.parse(MASK_JSON));
  });

  it('retries transient errors with 500 ms, 1.5 s and 4 s backoff, then gives up', async () => {
    const busy = () =>
      Object.assign(new Error('503 Service Unavailable'), { customErrorData: { status: 503 } });
    const { gateway, sleep, calls, ledger } = setup([busy(), busy(), busy(), busy()]);
    await expect(
      gateway.runModel({
        docId: 'doc',
        step: 'mask',
        prompt: 'P',
        entityMap: map,
        allowRaw: true,
        promptVersion: 'mask.v1',
      }),
    ).rejects.toThrow('503');
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([...BACKOFF_MS]);
    expect(calls).toHaveLength(4);
    expect(ledger.entriesFor('doc')).toHaveLength(4);
  });

  it('does not retry non-transient errors', async () => {
    const { gateway, sleep, calls } = setup([
      Object.assign(new Error('403 App Check'), { customErrorData: { status: 403 } }),
    ]);
    await expect(
      gateway.runModel({
        docId: 'doc',
        step: 'mask',
        prompt: 'P',
        entityMap: map,
        allowRaw: true,
        promptVersion: 'mask.v1',
      }),
    ).rejects.toThrow('403');
    expect(sleep).not.toHaveBeenCalled();
    expect(calls).toHaveLength(1);
  });

  it('classifies transient errors', () => {
    expect(isTransient(new Error('[429] RESOURCE_EXHAUSTED'))).toBe(true);
    expect(isTransient(new TypeError('Failed to fetch'))).toBe(true);
    expect(isTransient(new Error('Invalid argument'))).toBe(false);
    expect(isTransient(new LeakError(['[ID_1]']))).toBe(false);
    expect(
      isTransient(
        Object.assign(new Error('Service unavailable for on-device'), { code: 'AI/unsupported' }),
      ),
    ).toBe(false);
  });
});

describe('budget re-chunking', () => {
  it('re-chunks an over-budget chunk at half size and succeeds', async () => {
    const promptOverhead = buildMaskPrompt('').length;
    const para = 'The tenant Priya Venkataraman shall pay rent on time. ';
    const text = para.repeat(36); // about 1,980 characters, one paragraph
    const chunkChars = 2000;
    // Budget fits a 1,000-character chunk but not the full 2,000.
    const budget = estimateTokens('x'.repeat(promptOverhead + 1000));
    const replies = Array.from({ length: 4 }, () => ({ text: MASK_JSON }));
    const { gateway, ledger, calls } = setup(replies, { ondeviceMaxInputTokens: () => budget });

    const result = await extractDocument(text, 'doc', gateway, chunkChars);

    const entries = ledger.entriesFor('doc');
    expect(entries[0]).toMatchObject({
      kind: 'blocked',
      error: expect.stringMatching(/BudgetError/),
    });
    expect(entries[1]).toMatchObject({
      kind: 'event',
      note: expect.stringMatching(/Re-chunked .* at 1000 chars into 2 chunks/),
    });
    expect(entries.slice(2).every((e) => e.kind === 'call' && e.ok)).toBe(true);
    expect(calls).toHaveLength(2);
    expect(result.complete).toBe(true);
    expect(result.chunks.map((c) => [c.start, c.end])).toEqual([
      [0, result.chunks[0]!.end],
      [result.chunks[0]!.end, text.length],
    ]);
    expect(result.hits).toEqual([
      { text: 'Priya Venkataraman', type: 'PERSON' },
      { text: 'Priya Venkataraman', type: 'PERSON' },
    ]);
  });
});

describe('lab and device helpers', () => {
  it('ledgers diagnostics under docId "lab"', async () => {
    const { gateway, ledger } = setup([{ text: 'hello', source: InferenceSource.IN_CLOUD }]);
    const r = await gateway.runDiagnostic({ mode: InferenceMode.ONLY_IN_CLOUD, prompt: 'hi' });
    expect(r).toMatchObject({ text: 'hello', route: 'IN_CLOUD' });
    expect(ledger.entriesFor('lab')[0]).toMatchObject({
      step: 'diagnostic',
      modeRequested: 'ONLY_IN_CLOUD',
    });
  });

  it('prepares the device model through the cached mask instance', async () => {
    const { gateway, created } = setup([{ text: MASK_JSON }]);
    const progress = vi.fn();
    await gateway.prepareDeviceModel(progress);
    await gateway.runModel({
      docId: 'doc',
      step: 'mask',
      prompt: 'P',
      entityMap: map,
      allowRaw: true,
      promptVersion: 'mask.v1',
    });
    expect(created).toHaveLength(1);
  });
});

describe('runShield with mask.v2', () => {
  const text =
    'Landlord: Khalid Rashid Al Mansoori, email k.almansoori@example.com, phone +971 50 555 0142, on 3 January 2027.\n\n' +
    'Tenant: Priya Venkataraman, passport number Z0000417, pays AED 96,000.';

  it('replaces detector hits before the model sees the chunk, and reports progress per chunk', async () => {
    const reply = JSON.stringify({
      entities: [
        { text: 'Khalid Rashid Al Mansoori', type: 'PERSON' },
        { text: 'Priya Venkataraman', type: 'PERSON' },
        { text: '[EMAIL_1]', type: 'ID' },
      ],
    });
    const { gateway, calls } = setup([{ text: reply }, { text: reply }]);
    const progress: [number, number][] = [];
    const { map, extraction } = await runShield(text, 'doc', gateway, 120, {
      promptVersion: 'mask.v2',
      onProgress: (p) => progress.push([p.done, p.total]),
    });
    expect(calls).toHaveLength(2);
    for (const value of [
      'k.almansoori@example.com',
      '+971 50 555 0142',
      '3 January 2027',
      'Z0000417',
      'AED 96,000',
    ]) {
      expect(calls.join('\n')).not.toContain(value);
    }
    expect(calls[0]).toContain('[EMAIL_1]');
    expect(calls[0]).toMatch(/Ignore them: do not list a placeholder/);
    expect(progress).toEqual([
      [1, 2],
      [2, 2],
    ]);
    expect(extraction.placeholderSpans).toEqual(['[EMAIL_1]', '[EMAIL_1]']);
    expect(extraction.chunks.map((c) => c.hits.map((h) => h.text))).toEqual([
      ['Khalid Rashid Al Mansoori'],
      ['Priya Venkataraman'],
    ]);
    expect(extraction.hallucinated).toEqual(['Priya Venkataraman', 'Khalid Rashid Al Mansoori']);
    // The final map still contains the detector values and the model names.
    expect(map.entities.map((e) => e.value)).toEqual(
      expect.arrayContaining([
        'k.almansoori@example.com',
        'Z0000417',
        'Khalid Rashid Al Mansoori',
        'Priya Venkataraman',
      ]),
    );
    expect(map.shieldLevel).toBe('full');
  });

  it('v1 sends the raw chunk', async () => {
    const { gateway, calls } = setup([{ text: '{"entities":[]}' }]);
    await runShield(text, 'doc', gateway, 5000, { promptVersion: 'mask.v1' });
    expect(calls[0]).toContain('k.almansoori@example.com');
  });
});
