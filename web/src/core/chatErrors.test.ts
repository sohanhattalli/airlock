// Chat on cloud server errors, and chat after a replayed deep review.
import { describe, expect, it } from 'vitest';
import { createReviewChat } from './chat';
import { CloudBusyError } from './gateway';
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

describe('chat on server errors', () => {
  it('moves to the next deep model at once on a 500, without backoff', async () => {
    let n = 0;
    const fake = fakeGateway(
      base(() =>
        n++ === 0 ? highDemand() : { text: 'It ends on 14 days notice.', source: IN_CLOUD },
      ),
      { deepModels: () => ['model-a', 'model-b'] },
    );
    const chat = createReviewChat('d', 'Masked.', REVIEW, map, fake.gateway, {
      promptVersion: 'v1',
      maxTurns: 10,
      online: () => true,
    });
    const answer = await chat.ask('How does it end?');
    expect(answer.reply).toBe('It ends on 14 days notice.');
    const calls = fake.ledger.entriesFor('d').filter((e) => e.step === 'chat');
    expect(calls.map((e) => [e.settings.cloudModel, e.ok])).toEqual([
      ['model-a', false],
      ['model-b', true],
    ]);
  });

  it('says the chat is busy (not a raw SDK error) when every model fails with a 5xx', async () => {
    const fake = fakeGateway(
      base(() => highDemand()),
      { deepModels: () => ['model-a', 'model-b'] },
    );
    const chat = createReviewChat('d', 'Masked.', REVIEW, map, fake.gateway, {
      promptVersion: 'v1',
      maxTurns: 10,
      online: () => true,
    });
    const err = await chat.ask('Hello?').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudBusyError);
    expect((err as CloudBusyError).info.status).toBe(500);
    expect(fake.ledger.entriesFor('d').filter((e) => e.step === 'chat')).toHaveLength(2);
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
