// AGENTS.md R4a, end to end: for every fixture (sample, stress and clean), run a review through
// the real session store, pipeline, gateway and ledger with a scripted on-device model, and check
// the fixture's truth values against everything that left the device: each cloud payload, and
// the object handed to the review archive (what saveReview writes to Firestore). The archive's own
// leak scan only knows the entity map, so this test checks against the truth files instead.
import { afterEach, describe, expect, it } from 'vitest';
import type { ReviewInput } from '../../core/cloudStore';
import { createLocalStore } from '../../core/localStore';
import { fakeGateway, IN_CLOUD, ON_DEVICE, type Responder } from '../../core/testing/fakeGateway';
import { loadCleanFixtures, loadFixtures, type Fixture } from '../../core/testing/fixtures';
import { normKey } from '../../core/text';
import { cloudPayloadLeaks } from '../../lab/pipelineEval';
import type { AppServices } from './services';
import { getSaveState, getSession, resetSessions, startSession } from './store';

const NOT_MASKED = new Set(['DATE', 'MONEY']);
const dataBlock = (prompt: string) => /<<<\n([\s\S]*?)\n>>>/.exec(prompt)?.[1] ?? '';
const firstSentence = (text: string) => /[^.\n]{20,}\./.exec(text)?.[0].trim() ?? '';

/** Finds every truth value on the device, and echoes text from its input in every answer. */
function honest(f: Fixture): Responder {
  return (prompt, kind) => {
    const block = dataBlock(prompt);
    if (kind === 'mask') {
      const entities = f.truth.entities
        .filter(
          (e) => ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type) && block.includes(e.value),
        )
        .map((e) => ({ text: e.value, type: e.type }));
      return { text: JSON.stringify({ entities }), source: ON_DEVICE };
    }
    if (kind === 'nameCheck') return { text: '{"answer":"no"}', source: ON_DEVICE };
    if (kind === 'quickRead')
      return {
        text: JSON.stringify({
          docType: 'Agreement',
          parties: [],
          keyDates: [],
          money: [],
          obligations: [firstSentence(block)].filter(Boolean),
          watchOuts: [],
        }),
        source: ON_DEVICE,
      };
    if (kind === 'deepReview')
      return {
        text: JSON.stringify({
          summary: firstSentence(block) || 'Summary.',
          flags: [
            {
              clauseQuote: firstSentence(block),
              severity: 'medium',
              why: 'Worth checking.',
              askBeforeSigning: 'Ask what this means.',
            },
          ],
          missingClauses: [],
          negotiationPoints: [],
        }),
        source: IN_CLOUD,
      };
    return new Error(`unexpected ${kind}`);
  };
}

function servicesFor(
  f: Fixture,
  saved: ReviewInput[],
): AppServices & { ledgerOf: () => ReturnType<typeof fakeGateway>['ledger'] } {
  const fake = fakeGateway(honest(f));
  return {
    gateway: fake.gateway,
    ledger: fake.ledger,
    ledgerOf: () => fake.ledger,
    config: {
      chunkChars: () => 2500,
      maxDocChars: () => 60000,
      promptVersion: () => 'v1',
      maxChatTurns: () => 10,
      cloudEnabled: () => true,
    },
    online: () => true,
    local: createLocalStore({ dbName: `privacy-${f.name}`, onUnavailable: () => {} }),
    reviews: {
      save: async (input) => {
        saved.push(JSON.parse(JSON.stringify(input)) as ReviewInput);
      },
      list: async () => [],
      get: async () => null,
      deleteAllAndResetIdentity: async () => {},
    },
    scripted: null,
  };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 2000 && !check(); i++) await new Promise((r) => setTimeout(r, 1));
  expect(check()).toBe(true);
};

afterEach(() => resetSessions());

describe('nothing that identifies anyone leaves the device', () => {
  it.each([...loadFixtures(), ...loadCleanFixtures()].map((f) => [f.name, f] as const))(
    '%s: no truth value in any cloud payload or in the saved review',
    async (_name, f) => {
      const saved: ReviewInput[] = [];
      const services = servicesFor(f, saved);
      const id = startSession(services, { text: f.text, title: f.name, source: 'paste' });
      const pipeline = getSession(id)!.pipeline;
      await until(() => pipeline.getState().status === 'awaitingShieldReview');
      await pipeline.confirmShield();
      pipeline.requestDeepReview();
      await pipeline.confirmDeepReview();
      await until(() => getSaveState(id)?.status === 'saved');

      const truth = f.truth.entities.filter((e) => !NOT_MASKED.has(e.type));
      expect(
        cloudPayloadLeaks(services.ledgerOf().entriesFor(id), { ...f.truth, entities: truth }),
      ).toEqual([]);
      expect(saved).toHaveLength(1);
      const stored = normKey(JSON.stringify(saved[0]));
      expect(truth.map((e) => e.value).filter((v) => stored.includes(normKey(v)))).toEqual([]);
      // The saved review is not empty: the masked text and the review are in it.
      expect(saved[0]?.maskedText).toMatch(/\[(PERSON|ORG)_1\]/);
      expect(saved[0]?.deepReview.flags.length).toBeGreaterThan(0);
    },
  );
});
