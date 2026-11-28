// Chat on cloud server errors, and chat after a replayed deep review.
import { describe, expect, it } from 'vitest';
import { createReviewChat } from './chat';
import {
  CloudBusyError,
  CloudDisabledError,
  CloudSlowError,
  createGateway,
  retriesSameModel,
} from './gateway';
import { createLedger } from './ledger';
import { createPipeline } from './pipeline';
import { fakeGateway, IN_CLOUD, ON_DEVICE, type Responder } from './testing/fakeGateway';
import { loadFixtures } from './testing/fixtures';
import type { DeepReview } from './types';

const f = loadFixtures().find((x) => x.name === 'tenancy-dubai')!;
const block = (p: string) => /<<<\n([\s\S]*?)\n>>>/.exec(p)?.[1] ?? '';
const highDemand = () =>
  Object.assign(new Error('[500 ] This model is currently experiencing high demand.'), {
    customErrorData: { status: 500 },
  });

const base =
  (chat: () => ReturnType<Responder>): Responder =>
  (prompt, kind) => {
    if (kind === 'mask') {
      const chunk = block(prompt);
      const entities = f.truth.entities
        .filter(
          (e) => ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type) && chunk.includes(e.value),
        )
        .map((e) => ({ text: e.value, type: e.type }));
      return { text: JSON.stringify({ entities }), source: ON_DEVICE };
    }
    if (kind === 'nameCheck') return { text: '{"answer":"no"}', source: ON_DEVICE };
    if (kind === 'quickRead')
      return {
        text: JSON.stringify({
          docType: 'Tenancy',
          parties: [],
          keyDates: [],
          money: [],
          obligations: [],
          watchOuts: [],
        }),
        source: ON_DEVICE,
      };
    if (kind === 'chat') return chat();
    return new Error(`unexpected ${kind}`);
  };

const REVIEW: DeepReview = {
  summary: 'A lease for [PERSON_1].',
  flags: [],
  missingClauses: [],
  negotiationPoints: [],
  lite: false,
  route: 'IN_CLOUD',
};
const map = { docId: 'd', shieldLevel: 'full' as const, entities: [] };

const chatFor = (gateway: ReturnType<typeof fakeGateway>['gateway'], maxTurns = 10) =>
  createReviewChat('d', 'Masked.', REVIEW, map, gateway, {
    promptVersion: 'v1',
    maxTurns,
    online: () => true,
  });
const chatRows = (fake: ReturnType<typeof fakeGateway>) =>
  fake.ledger.entriesFor('d').filter((e) => e.step === 'chat');
const never = () => new Promise<never>(() => undefined);
const CHAIN = { cloudModelFast: () => 'fast', deepModels: () => ['model-a', 'model-b'] };

describe('chat model chain', () => {
  it('tries cloud_model_fast first, then the deep models in order', async () => {
    const fake = fakeGateway(
      base(() => ({ text: 'Yes.', source: IN_CLOUD })),
      CHAIN,
    );
    await chatFor(fake.gateway).ask('Q?');
    expect(chatRows(fake).map((e) => [e.settings.cloudModel, e.ok])).toEqual([['fast', true]]);
  });

  it('retries the same model once after about 2 s on a 500, then moves to the next', async () => {
    let n = 0;
    const fake = fakeGateway(
      base(() =>
        n++ < 2 ? highDemand() : { text: 'It ends on 14 days notice.', source: IN_CLOUD },
      ),
      CHAIN,
    );
    const answer = await chatFor(fake.gateway).ask('How does it end?');
    expect(answer.reply).toBe('It ends on 14 days notice.');
    const rows = chatRows(fake);
    expect(rows.map((e) => [e.settings.cloudModel, e.ok])).toEqual([
      ['fast', false],
      ['fast', false],
      ['model-a', true],
    ]);
    expect(rows[1]!.note).toMatch(/^HTTP 500 from fast; retried the same model once after \d+ ms/);
    expect(rows[2]!.note).toBe('server error from fast; tried the next chat model, model-a.');
  });

  it('says the chat is busy (not a raw SDK error) when every model fails with a 5xx', async () => {
    const fake = fakeGateway(
      base(() => highDemand()),
      CHAIN,
    );
    const err = await chatFor(fake.gateway)
      .ask('Hello?')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudBusyError);
    expect((err as CloudBusyError).info.status).toBe(500);
    // Three models, each tried twice (one same-model retry).
    expect(chatRows(fake)).toHaveLength(6);
  });
});

describe('chat timeout', () => {
  it('abandons a model that never answers, aborts its request and moves on', async () => {
    let n = 0;
    const fake = fakeGateway(
      base(() => (n++ === 0 ? never() : { text: 'Answered.', source: IN_CLOUD })),
      { ...CHAIN, deepTimeoutMs: () => 20 },
    );
    const answer = await chatFor(fake.gateway).ask('Q?');
    expect(answer.reply).toBe('Answered.');
    expect(fake.chatSignals[0]?.aborted).toBe(true);
    expect(fake.chatSignals[1]?.aborted).toBe(false);
    const rows = chatRows(fake);
    expect(rows.map((e) => [e.settings.cloudModel, e.ok])).toEqual([
      ['fast', false],
      ['model-a', true],
    ]);
    expect(rows[0]!.timeout).toEqual({ afterMs: 20, model: 'fast' });
    expect(rows[0]!.error).toMatch(/^TimeoutError: no answer from fast/);
    expect(rows[1]!.note).toBe('timeout from fast; tried the next chat model, model-a.');
  });

  it('stops a stream that stalls after its first piece, withdraws the partial text, and moves on', async () => {
    const signals: AbortSignal[] = [];
    const ledger = createLedger();
    const gateway = createGateway({
      config: {
        cloudEnabled: () => true,
        cloudModelFast: () => 'fast',
        deepModels: () => ['model-a'],
        deepTimeoutMs: () => 20,
        ondeviceMaxInputTokens: () => 6000,
      },
      ledger,
      sleep: async () => {},
      createModel: (params) => ({
        generateContent: () => never(),
        initializeDeviceModel: async () => {},
        startChat: () => ({
          sendMessageStream: async (_m, options) => {
            if (options?.signal) signals.push(options.signal);
            const stall = params.inCloudParams?.model === 'fast';
            async function* stream() {
              yield { text: () => (stall ? 'Partial ' : 'Whole answer.') };
              if (stall) await never();
            }
            return {
              stream: stream(),
              response: stall
                ? never()
                : Promise.resolve({ text: () => 'Whole answer.', inferenceSource: IN_CLOUD }),
            };
          },
        }),
      }),
    });
    const deltas: string[] = [];
    const res = await gateway
      .startChat({
        docId: 'd',
        entityMap: map,
        promptVersion: 'chat.v1',
        systemInstruction: 'S',
        context: 'C',
        contextReply: 'R',
      })
      .send('Q?', (t) => deltas.push(t));
    expect(res.text).toBe('Whole answer.');
    expect(signals[0]!.aborted).toBe(true);
    expect(deltas).toEqual(['Partial ', '', 'Whole answer.']);
    expect(ledger.entriesFor('d').map((e) => [e.settings.cloudModel, e.ok])).toEqual([
      ['fast', false],
      ['model-a', true],
    ]);
  });

  it('says the cloud is slow when every model times out', async () => {
    const fake = fakeGateway(
      base(() => never()),
      { ...CHAIN, deepTimeoutMs: () => 10 },
    );
    const err = await chatFor(fake.gateway)
      .ask('Q?')
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudSlowError);
    expect(chatRows(fake).map((e) => e.settings.cloudModel)).toEqual([
      'fast',
      'model-a',
      'model-b',
    ]);
    expect(fake.chatSignals.every((s) => s?.aborted)).toBe(true);
  });
});

describe('chat turns and the kill switch', () => {
  it('does not use up a turn when a question fails', async () => {
    let fail = true;
    const fake = fakeGateway(
      base(() => (fail ? new Error('[400] bad request') : { text: 'Ok.', source: IN_CLOUD })),
      CHAIN,
    );
    const chat = chatFor(fake.gateway, 1);
    await expect(chat.ask('Q?')).rejects.toThrow();
    expect(chat.turnsUsed()).toBe(0);
    fail = false;
    expect((await chat.ask('Q?')).reply).toBe('Ok.');
    expect(chat.turnsUsed()).toBe(1);
  });

  it('checks the kill switch before every model attempt', async () => {
    let enabled = true;
    const fake = fakeGateway(
      base(() => {
        enabled = false;
        return new Error('[400] bad request');
      }),
      { ...CHAIN, cloudEnabled: () => enabled },
    );
    await expect(chatFor(fake.gateway).ask('Q?')).rejects.toBeInstanceOf(CloudDisabledError);
    expect(chatRows(fake).map((e) => [e.kind, e.settings.cloudModel])).toEqual([
      ['call', 'fast'],
      ['blocked', 'model-a'],
    ]);
  });
});

describe('chat after a replayed deep review', () => {
  it('answers, with the question masked, like after a real review', async () => {
    const fake = fakeGateway(
      base(() => ({ text: '[PERSON_1] may end it early.', source: IN_CLOUD })),
    );
    const pipeline = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => true,
      replay: async () => ({
        raw: { summary: 'A lease.', flags: [], missingClauses: [], negotiationPoints: [] },
        label: 'test recording',
      }),
    });
    await pipeline.ingest(f.text);
    await pipeline.confirmShield();
    pipeline.requestDeepReview();
    await pipeline.confirmDeepReview();
    const s = pipeline.getState();
    if (s.status !== 'done') throw new Error(`not done: ${s.status}`);
    expect(s.review.replay).toBe('test recording');
    const chat = createReviewChat(
      s.doc.docId,
      s.doc.maskedText,
      s.review,
      s.doc.map,
      fake.gateway,
      {
        promptVersion: 'v1',
        maxTurns: 10,
        online: () => true,
      },
    );
    const landlord = s.doc.map.entities.find((e) => e.placeholder === '[PERSON_1]')!.value;
    const answer = await chat.ask(`Can ${landlord} end it?`);
    expect(answer.maskedQuestion).not.toContain(landlord);
    expect(answer.reply).toBe(`${landlord} may end it early.`);
  });
});

describe('retriesSameModel', () => {
  const err = (status?: number, message = 'failed') =>
    Object.assign(new Error(message), status ? { customErrorData: { status } } : {});
  it('is true only for HTTP 500 and 503', () => {
    expect(retriesSameModel(err(500))).toBe(true);
    expect(retriesSameModel(err(503))).toBe(true);
    expect(retriesSameModel(err(undefined, '[503 ] overloaded'))).toBe(true);
    for (const s of [502, 504, 429, 400, 403]) expect(retriesSameModel(err(s))).toBe(false);
    expect(retriesSameModel(err(undefined, '[400] bad request'))).toBe(false);
    expect(retriesSameModel(new TypeError('Failed to fetch'))).toBe(false);
  });
});
