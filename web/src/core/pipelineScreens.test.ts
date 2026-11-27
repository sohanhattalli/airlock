// What the product screens rely on from the pipeline: sections reported as they finish, and a
// failed deep review that can be tried again without masking the document a second time.
import { describe, expect, it } from 'vitest';
import { createPipeline, PipelineStateError, type PipelineState } from './pipeline';
import { fakeGateway, IN_CLOUD, ON_DEVICE, type Responder } from './testing/fakeGateway';
import { loadFixtures } from './testing/fixtures';

const f = loadFixtures().find((x) => x.name === 'tenancy-dubai')!;
const block = (p: string) => /<<<\n([\s\S]*?)\n>>>/.exec(p)?.[1] ?? '';

const QR = {
  docType: 'Tenancy agreement',
  parties: [],
  keyDates: [],
  money: [],
  obligations: ['Pay rent'],
  watchOuts: [],
};
const REVIEW = { summary: 'A lease.', flags: [], missingClauses: [], negotiationPoints: [] };

function responder(deep: () => string): Responder {
  return (prompt, kind) => {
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
    if (kind === 'quickRead') return { text: JSON.stringify(QR), source: ON_DEVICE };
    if (kind === 'deepReview') return { text: deep(), source: IN_CLOUD };
    return new Error(`unexpected ${kind}`);
  };
}

const make = (deep: () => string) => {
  const fake = fakeGateway(responder(deep));
  const pipeline = createPipeline({
    gateway: fake.gateway,
    config: { chunkChars: () => 1200, maxDocChars: () => 60000, promptVersion: () => 'v1' },
    online: () => true,
    newDocId: () => 'doc-1',
  });
  return { fake, pipeline };
};

describe('pipeline for the screens', () => {
  it('reports each finished section, in order, while masking', async () => {
    const { pipeline } = make(() => JSON.stringify(REVIEW));
    const seen: Extract<PipelineState, { status: 'masking' }>[] = [];
    pipeline.subscribe((s) => s.status === 'masking' && seen.push(s));
    await pipeline.ingest(f.text);
    const withChunks = seen.filter((s) => s.chunks);
    expect(withChunks.length).toBeGreaterThan(1);
    const last = withChunks[withChunks.length - 1]!;
    expect(last.chunks).toHaveLength(last.done);
    const starts = last.chunks!.map((c) => c.start);
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    expect(last.chunks!.some((c) => c.hits.length > 0)).toBe(true);
  });

  it('keeps the document when the deep review fails, and can try it again', async () => {
    let broken = true;
    const { pipeline } = make(() => (broken ? 'not json' : JSON.stringify(REVIEW)));
    await pipeline.ingest(f.text);
    await pipeline.confirmShield();
    pipeline.requestDeepReview();
    await pipeline.confirmDeepReview();
    const failed = pipeline.getState();
    expect(failed.status).toBe('error');
    expect(failed.status === 'error' && failed.doc?.docId).toBe('doc-1');

    broken = false;
    pipeline.retryAfterDeepError();
    expect(pipeline.getState().status).toBe('quickReadDone');
    pipeline.requestDeepReview();
    await pipeline.confirmDeepReview();
    expect(pipeline.getState().status).toBe('done');
  });

  it('cancels the confirm step without sending, and can ask again', async () => {
    const { pipeline, fake } = make(() => JSON.stringify(REVIEW));
    await pipeline.ingest(f.text);
    await pipeline.confirmShield();
    pipeline.requestDeepReview();
    pipeline.cancelDeepReview();
    expect(pipeline.getState().status).toBe('quickReadDone');
    expect(fake.prompts.filter((p) => p.kind === 'deepReview')).toHaveLength(0);
    pipeline.requestDeepReview();
    expect(pipeline.getState().status).toBe('awaitingDeepConfirm');
  });

  it('reopens a lite review for the full review, and refuses to reopen a full one', async () => {
    let online = false;
    const fake = fakeGateway((prompt, kind) =>
      kind === 'liteReview'
        ? { text: '{"flags":[]}', source: ON_DEVICE }
        : responder(() => JSON.stringify(REVIEW))(prompt, kind),
    );
    const pipeline = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 1200, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => online,
    });
    await pipeline.ingest(f.text);
    await pipeline.confirmShield();
    pipeline.requestDeepReview();
    await pipeline.confirmDeepReview();
    const lite = pipeline.getState();
    expect(lite.status === 'done' && lite.review.lite).toBe(true);
    online = true;
    pipeline.reopenForFullReview();
    pipeline.requestDeepReview();
    await pipeline.confirmDeepReview();
    const full = pipeline.getState();
    expect(full.status === 'done' && full.review.lite).toBe(false);
    expect(() => pipeline.reopenForFullReview()).toThrow(PipelineStateError);
  });

  it('refuses a retry when nothing failed after masking', async () => {
    const { pipeline } = make(() => JSON.stringify(REVIEW));
    expect(() => pipeline.retryAfterDeepError()).toThrow(PipelineStateError);
    await pipeline.ingest('   ');
    expect(() => pipeline.retryAfterDeepError()).toThrow(PipelineStateError);
  });
});
