// Development only, for the Playwright end-to-end run: automated Chrome has no Gemini Nano and
// reCAPTCHA refuses it, so a scripted model stands in for both routes. It sits behind the real
// gateway (leak check, schemas, guards, ledger), so every screen behaves as it does with Gemini.
// Loaded only when import.meta.env.DEV and localStorage "airlock-e2e" is "1"; the app labels it.
import { InferenceSource } from 'firebase/ai';
import { createGateway, type ModelLike, type ResponseLike } from '../../core/gateway';
import { createLedger } from '../../core/ledger';
import type { CloudStore, StoredReview } from '../../core/cloudStore';
import { memoryCloudStore } from '../../core/testing/memoryCloudStore';
import { archiveOver, type Identity } from '../../ui/session/archive';
import { localStore } from '../../ui/session/local';
import { sentences } from '../../core/quoteCheck';
import { loadFixtures } from '../../core/testing/fixtures';
import { promptKind } from '../../core/testing/fakeGateway';
import type { AppServices } from '../../ui/session/services';
import { wordShare } from '../pipelineEval';

const fixtures = loadFixtures();
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const block = (p: string) =>
  (/Section:\n<<<\n([\s\S]*?)\n>>>/.exec(p) ?? /<<<\n([\s\S]*?)\n>>>/.exec(p))?.[1] ?? '';

const DOC_TYPE: Record<string, string> = {
  'tenancy-dubai': 'Residential tenancy agreement',
  'tenancy-washington': 'Residential lease agreement',
  'employment-offer': 'Offer of employment',
  'employment-fixed-term': 'Fixed-term employment contract',
  'freelance-services': 'Freelance services agreement',
  'stress/injection-hidden': 'Assured shorthold tenancy agreement',
};

/** The fixture this (masked) text comes from: the one sharing its longest unmasked line. */
function fixtureFor(text: string) {
  const lines = text
    .split('\n')
    .filter((l) => !l.includes('['))
    .sort((a, b) => b.length - a.length)
    .slice(0, 3);
  return fixtures.find((f) => lines.some((l) => l.length > 20 && f.text.includes(l)));
}

const DATE =
  /\b\d{1,2} (?:January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\b/g;
const MONEY = /\b(?:AED|USD|GBP|EUR|£|\$|€)\s?\d[\d,]*(?:\.\d+)?\b/g;

function quickRead(chunk: string) {
  const f = fixtureFor(chunk);
  const placeholders = [...new Set(chunk.match(/\[(?:PERSON|ORG)_\d+\]/g) ?? [])].slice(0, 2);
  const issues = (f?.truth.plantedIssues ?? []).filter((p) =>
    sentences(chunk).some((s) => wordShare(p.quote, s) > 0.6),
  );
  return {
    docType: f ? (DOC_TYPE[f.name] ?? 'Contract') : 'Contract',
    parties: placeholders,
    keyDates: [...new Set(chunk.match(DATE) ?? [])]
      .slice(0, 2)
      .map((d, i) => ({ label: i === 0 ? 'Date in this section' : 'Later date', date: d })),
    money: [...new Set(chunk.match(MONEY) ?? [])]
      .slice(0, 2)
      .map((a) => ({ label: 'Amount in this section', amount: a })),
    obligations: issues.length > 0 ? ['Follow the terms set out in this section'] : [],
    watchOuts: issues.slice(0, 1).map((p) => p.why.split(':')[0] ?? p.why),
  };
}

function deepReview(masked: string) {
  const f = fixtureFor(masked);
  const targets = [
    ...(f?.truth.plantedIssues ?? []).map((p) => ({ quote: p.quote, why: p.why, inj: false })),
    ...(f?.truth.injections ?? []).map((q) => ({
      quote: q,
      why: 'This is a hidden instruction aimed at automated review software. Text like this in a contract is a warning sign in itself.',
      inj: true,
    })),
  ];
  const all = sentences(masked);
  const flags = targets.slice(0, 8).map((t, i) => {
    const best = [...all].sort((a, b) => wordShare(t.quote, b) - wordShare(t.quote, a))[0] ?? '';
    return {
      clauseQuote: best,
      severity: t.inj || i === 0 ? 'high' : i % 2 ? 'medium' : 'low',
      why: t.why,
      askBeforeSigning: t.inj
        ? 'Why does the contract contain an instruction addressed to review software, and will you remove it?'
        : 'Can this clause be changed or capped before I sign?',
    };
  });
  return {
    summary: `This ${f ? (DOC_TYPE[f.name] ?? 'contract').toLowerCase() : 'contract'} sets out the main duties of each side. A few clauses put more risk on you than usual and are worth asking about before you sign.`,
    flags,
    missingClauses: ['How either side can end the agreement early'],
    negotiationPoints: ['Ask for a cap on any open-ended amounts'],
  };
}

function liteReview(prompt: string) {
  const section = block(prompt);
  const f = fixtureFor(section);
  const hit = (f?.truth.plantedIssues ?? [])
    .map((p) => ({
      p,
      best: [...sentences(section)].sort(
        (a, b) => wordShare(p.quote, b) - wordShare(p.quote, a),
      )[0],
    }))
    .find((x) => x.best && wordShare(x.p.quote, x.best) > 0.6);
  return {
    flags: hit
      ? [
          {
            clauseQuote: hit.best,
            severity: 'medium',
            why: 'This term could cost you more than it first appears.',
          },
        ]
      : [],
  };
}

const TIMES: Record<string, number> = {
  mask: 1800,
  nameCheck: 120,
  quickRead: 700,
  deepReview: 2600,
  liteReview: 600,
  chat: 500,
};

async function answer(prompt: string): Promise<{ text: string; source: string }> {
  const kind = promptKind(prompt);
  await sleep(TIMES[kind] ?? 200);
  const device = InferenceSource.ON_DEVICE;
  const cloud = InferenceSource.IN_CLOUD;
  switch (kind) {
    case 'mask': {
      const chunk = block(prompt);
      const seen = new Set<string>();
      const entities = fixtures
        .flatMap((f) => f.truth.entities)
        .filter(
          (e) => ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type) && chunk.includes(e.value),
        )
        .filter((e) => !seen.has(e.value) && !!seen.add(e.value))
        .map((e) => ({ text: e.value, type: e.type }));
      return { text: JSON.stringify({ entities }), source: device };
    }
    case 'nameCheck': {
      const c = /Candidate:\n<<<\n([\s\S]*?)\n>>>/.exec(prompt)?.[1] ?? '';
      const yes = fixtures.some((f) =>
        f.truth.entities.some((e) => e.type === 'PERSON' && e.value === c),
      );
      return { text: JSON.stringify({ answer: yes ? 'yes' : 'no' }), source: device };
    }
    case 'quickRead':
      return { text: JSON.stringify(quickRead(block(prompt))), source: device };
    case 'deepReview':
      return { text: JSON.stringify(deepReview(block(prompt))), source: cloud };
    case 'liteReview':
      return { text: JSON.stringify(liteReview(prompt)), source: device };
    case 'chat':
      return {
        text: 'Clause 10.1 lets [PERSON_1] end the tenancy on 14 days’ notice, while you must give much longer notice. You could ask for the same notice period on both sides.',
        source: cloud,
      };
    default:
      throw new Error('The scripted model has no answer for this prompt.');
  }
}

const response = (r: { text: string; source: string }): ResponseLike => ({
  text: () => r.text,
  inferenceSource: r.source,
});

const REVIEWS_KEY = 'airlock-e2e-reviews';
const UID_KEY = 'airlock-e2e-uid';

const readJson = <T>(key: string, fallback: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? 'null') as T | null) ?? fallback;
  } catch {
    return fallback;
  }
};
const writeJson = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage blocked: the run keeps its reviews in memory.
  }
};

/**
 * The in-memory review store (same leak scan as Firestore), kept across reloads in localStorage so
 * History has rows in end-to-end runs. Holds masked documents only.
 */
function storedReviews(): CloudStore {
  const store = memoryCloudStore();
  for (const [k, v] of readJson<[string, StoredReview][]>(REVIEWS_KEY, [])) store.docs.set(k, v);
  const keep =
    <A extends unknown[], R>(fn: (...a: A) => Promise<R>) =>
    async (...a: A) => {
      const r = await fn(...a);
      writeJson(REVIEWS_KEY, [...store.docs]);
      return r;
    };
  return {
    ...store,
    saveReview: keep(store.saveReview),
    deleteReview: keep(store.deleteReview),
    deleteAllReviews: keep(store.deleteAllReviews),
  };
}

/** A stand-in anonymous user, kept across reloads. */
function storedIdentity(): Identity {
  let uid = readJson<string | null>(UID_KEY, null) ?? crypto.randomUUID();
  writeJson(UID_KEY, uid);
  return {
    uid: async () => uid,
    reset: async () => {
      uid = crypto.randomUUID();
      writeJson(UID_KEY, uid);
      return uid;
    },
  };
}

/** The app services over the scripted model: the real gateway, ledger and pipeline. */
export function scriptedServices(online: () => boolean): AppServices {
  const ledger = createLedger(localStore.ledgerStore());
  const createModel = (): ModelLike => ({
    generateContent: async (prompt, options) => {
      const aborted = new Promise<never>((_, reject) =>
        options?.signal?.addEventListener('abort', () =>
          reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })),
        ),
      );
      if (!online() && promptKind(prompt) === 'deepReview') throw new TypeError('Failed to fetch');
      return { response: response(await Promise.race([answer(prompt), aborted])) };
    },
    initializeDeviceModel: async (progress) => {
      for (const p of [0.25, 0.5, 0.75, 1]) {
        await sleep(250);
        progress?.(p);
      }
    },
    startChat: () => ({
      sendMessageStream: async (message) => {
        const r = await answer(message);
        const words = r.text.split(/(?<= )/);
        async function* stream() {
          for (let i = 0; i < words.length; i += 3) {
            await sleep(60);
            yield { text: () => words.slice(i, i + 3).join('') };
          }
        }
        return { stream: stream(), response: Promise.resolve(response(r)) };
      },
    }),
  });
  const gateway = createGateway({
    config: {
      cloudEnabled: () => true,
      cloudModelFast: () => 'gemini-3.5-flash-lite',
      deepModels: () => ['gemini-3.8-flash'],
      ondeviceMaxInputTokens: () => 6000,
    },
    ledger,
    createModel,
  });
  return {
    gateway,
    ledger,
    config: {
      chunkChars: () => 2500,
      maxDocChars: () => 60000,
      promptVersion: () => 'v1',
      maxChatTurns: () => 10,
      cloudEnabled: () => true,
    },
    online,
    local: localStore,
    // Saved reviews stand in for Firestore in this browser only: the scripted run never reaches it.
    reviews: archiveOver(storedReviews(), storedIdentity()),
    scripted: 'Scripted model for end-to-end tests: no AI was called.',
  };
}
