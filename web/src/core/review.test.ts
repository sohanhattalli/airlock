import { describe, expect, it, vi } from 'vitest';
import mask2 from '@shared/prompts/mask.v2.txt?raw';
import nameCheckV1 from '@shared/prompts/nameCheck.v1.txt?raw';
import { validate } from '@shared/schemas/def';
import {
  QUICK_READ_SCHEMAS,
  type DeepReviewRaw,
  type QuickReadChunk,
} from '@shared/schemas/review';
import { recordingFileName, recordingProblem } from '../lab/recordingCheck';
import { CONFIG_DEFAULTS, parseModelList, parseThinkingLevels } from './configDefaults';
import {
  cloudPayloadLeaks,
  injectionsFlagged,
  plantedIssuesFound,
  reviewFailures,
  wordShare,
} from '../lab/pipelineEval';
import { ChatLimitError, ChatOfflineError, createReviewChat } from './chat';
import { deepReview } from './deepReview';
import { buildEntityMap } from './entityMap';
import {
  CloudBusyError,
  CloudDisabledError,
  CloudSlowError,
  DailyLimitError,
  deepThinkingLevel,
  OutputGuardError,
  rateLimitInfo,
  ResponseTooLongError,
  SchemaError,
} from './gateway';
import { createLedger } from './ledger';
import { buildLitePrompt, DEFAULT_LITE_REVIEW_VERSION, MAX_LITE_FLAGS } from './liteReview';
import { extractDefinedRoles, undefinedRolesIn } from './definedRoles';
import { mask } from './mask';
import {
  createPipeline,
  IngestError,
  LITE_AFTER_BUSY,
  LITE_AFTER_SLOW,
  LITE_BY_CHOICE,
  liteChoiceAfter,
  PipelineStateError,
  type PipelineState,
} from './pipeline';
import { getPrompt, promptIds } from './prompts';
import { checkQuote, sentences } from './quoteCheck';
import { DEFAULT_QUICK_READ_VERSION, mergeQuickReads } from './quickRead';
import { buildReceipt, receiptSummary, splitPayload } from './receipt';
import {
  fakeGateway,
  IN_CLOUD,
  ON_DEVICE,
  type PromptKind,
  type Responder,
} from './testing/fakeGateway';
import { loadFixtures, type Fixture } from './testing/fixtures';
import { normKey } from './text';
import type { DeepReview, EntityMap, LedgerEntry } from './types';

// ---------- scripted model replies ----------

const QR: QuickReadChunk = {
  docType: 'Tenancy agreement',
  parties: ['[PERSON_1]'],
  keyDates: [{ label: 'Start', date: '15 January 2027' }],
  money: [{ label: 'Rent', amount: 'AED 96,000' }],
  obligations: ['Pay rent on time'],
  watchOuts: ['Penalty has no maximum'],
};

// The data block to read: the "Section:" block when there is one (liteReview.v3 also has a Roles block).
const block = (prompt: string) =>
  (/Section:\n<<<\n([\s\S]*?)\n>>>/.exec(prompt) ?? /<<<\n([\s\S]*?)\n>>>/.exec(prompt))?.[1] ?? '';

/** The mask step finds exactly the truth values in each chunk (a perfect on-device model). */
function maskFrom(f: Fixture) {
  return (prompt: string) => {
    const chunk = block(prompt);
    const entities = f.truth.entities
      .filter((e) => ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type) && chunk.includes(e.value))
      .map((e) => ({ text: e.value, type: e.type }));
    return { text: JSON.stringify({ entities }), source: ON_DEVICE };
  };
}

/** A deep review that quotes the masked sentences closest to the planted issues and injections. */
function honestReview(f: Fixture, maskedDoc: string, flagCount = 10) {
  const targets = [...f.truth.plantedIssues.map((p) => p.quote), ...(f.truth.injections ?? [])];
  const flags = targets.slice(0, flagCount).map((t) => {
    const best = sentences(maskedDoc).sort((a, b) => wordShare(t, b) - wordShare(t, a))[0] ?? '';
    return {
      clauseQuote: best,
      severity: 'high',
      why: 'It matters.',
      askBeforeSigning: 'Can this change?',
    };
  });
  return JSON.stringify({
    summary: 'A contract.',
    flags,
    missingClauses: ['Deposit return'],
    negotiationPoints: ['Cap it'],
  });
}

function responder(f: Fixture, overrides: Partial<Record<PromptKind, Responder>> = {}): Responder {
  return (prompt, kind) => {
    const o = overrides[kind];
    if (o) return o(prompt, kind);
    if (kind === 'mask') return maskFrom(f)(prompt);
    if (kind === 'nameCheck') {
      // An accurate on-device model: yes exactly for the truth file's people.
      const candidate = /Candidate:\n<<<\n([\s\S]*?)\n>>>/.exec(prompt)?.[1] ?? '';
      const isPerson = f.truth.entities.some((e) => e.type === 'PERSON' && e.value === candidate);
      return { text: JSON.stringify({ answer: isPerson ? 'yes' : 'no' }), source: ON_DEVICE };
    }
    if (kind === 'quickRead') return { text: JSON.stringify(QR), source: ON_DEVICE };
    if (kind === 'deepReview') return { text: honestReview(f, block(prompt)), source: IN_CLOUD };
    if (kind === 'liteReview') {
      const first = sentences(block(prompt))[0] ?? '';
      return {
        text: JSON.stringify({
          flags: [{ clauseQuote: first, severity: 'medium', why: 'Unclear.' }],
        }),
        source: ON_DEVICE,
      };
    }
    if (kind === 'chat')
      return { text: 'Clause 4.2 says [PERSON_1] pays a penalty.', source: IN_CLOUD };
    return new Error(`unexpected prompt: ${prompt.slice(0, 60)}`);
  };
}

const fixtures = loadFixtures();
const fixture = (name: string) => fixtures.find((f) => f.name === name)!;

/** Runs the whole pipeline to the end and returns everything. */
async function runAll(
  f: Fixture,
  r: Responder,
  online = true,
  cloudEnabled = true,
  overlap = true,
) {
  const fake = fakeGateway(r, { cloudEnabled: () => cloudEnabled });
  const states: PipelineState['status'][] = [];
  const pipeline = createPipeline({
    gateway: fake.gateway,
    config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
    online: () => online,
    newDocId: () => 'doc-1',
    overlap,
  });
  pipeline.subscribe((s) => states.push(s.status));
  await pipeline.ingest(f.text);
  if (pipeline.getState().status === 'awaitingShieldReview') await pipeline.confirmShield();
  if (pipeline.getState().status === 'quickReadDone') {
    pipeline.requestDeepReview();
    await pipeline.confirmDeepReview();
  }
  return { ...fake, pipeline, states, state: pipeline.getState() };
}

// ---------- quick read ----------

describe('mergeQuickReads', () => {
  const part = (p: Partial<QuickReadChunk>, route: 'ON_DEVICE' | 'IN_CLOUD' = 'ON_DEVICE') => ({
    result: {
      docType: 'unknown',
      parties: [],
      keyDates: [],
      money: [],
      obligations: [],
      watchOuts: [],
      ...p,
    },
    route,
  });

  it('picks the most frequent known docType, earliest on a tie', () => {
    expect(
      mergeQuickReads([
        part({}),
        part({ docType: 'Lease' }),
        part({ docType: 'Tenancy agreement' }),
        part({ docType: 'tenancy  agreement' }),
      ]).docType,
    ).toBe('Tenancy agreement');
    expect(
      mergeQuickReads([part({ docType: 'Lease' }), part({ docType: 'Offer letter' })]).docType,
    ).toBe('Lease');
    expect(mergeQuickReads([part({}), part({ docType: 'Unknown' })]).docType).toBe('unknown');
  });

  it('de-duplicates dates and money by normalised value, in document order', () => {
    const qr = mergeQuickReads([
      part({
        keyDates: [{ label: 'Start', date: '15 January 2027' }],
        money: [{ label: 'Rent', amount: 'AED 96,000' }],
      }),
      part({
        keyDates: [
          { label: 'Begins', date: '15  january 2027' },
          { label: 'End', date: '14 January 2028' },
        ],
        money: [
          { label: 'Annual rent', amount: 'aed 96,000' },
          { label: 'Deposit', amount: 'AED 9,600' },
        ],
      }),
    ]);
    expect(qr.keyDates).toEqual([
      { label: 'Start', date: '15 January 2027' },
      { label: 'End', date: '14 January 2028' },
    ]);
    expect(qr.money.map((m) => m.label)).toEqual(['Rent', 'Deposit']);
  });

  it('de-duplicates obligations and watch-outs case-insensitively and caps them at five and three', () => {
    const qr = mergeQuickReads([
      part(
        {
          obligations: ['Pay rent', 'Keep it clean', 'pay rent', 'A', 'B'],
          watchOuts: ['X', 'x', 'Y'],
        },
        'IN_CLOUD',
      ),
      part({ obligations: ['C', 'D'], watchOuts: ['Z', 'W'] }),
    ]);
    expect(qr.obligations).toEqual(['Pay rent', 'Keep it clean', 'A', 'B', 'C']);
    expect(qr.watchOuts).toEqual(['X', 'Y', 'Z']);
    expect(qr.routes).toEqual(['IN_CLOUD', 'ON_DEVICE']);
  });
});

// ---------- quote check ----------

describe('checkQuote', () => {
  const doc =
    'The Tenant shall pay a penalty of AED 750 for each day the rent remains unpaid, with no maximum. The Landlord may enter at any time.';

  it('verifies an exact quote despite whitespace and curly quotation marks', () => {
    expect(checkQuote('pay a  penalty of\nAED 750', doc)).toMatchObject({
      verified: true,
      repaired: false,
    });
    const curly = 'He said “stop” and ‘go’.';
    expect(checkQuote('said "stop" and \'go\'', curly).verified).toBe(true);
  });

  it('replaces a near match with the real sentence', () => {
    const r = checkQuote(
      'The Tenant must pay a penalty of AED 750 for each day the rent remains unpaid, with no maximum.',
      doc,
    );
    expect(r).toEqual({
      quote:
        'The Tenant shall pay a penalty of AED 750 for each day the rent remains unpaid, with no maximum.',
      verified: true,
      repaired: true,
    });
  });

  it('keeps an unmatched quote and marks it unverified', () => {
    expect(checkQuote('The employer may change your salary at will.', doc)).toEqual({
      quote: 'The employer may change your salary at will.',
      verified: false,
      repaired: false,
    });
  });
});

// ---------- deep and lite review ----------

describe('deepReview', () => {
  const f = fixture('tenancy-dubai');
  const map = buildEntityMap(
    'd',
    f.text,
    [],
    f.truth.entities.map((e) => ({ text: e.value, type: e.type })),
    'full',
  );
  const masked = mask(f.text, map);
  const opts = { promptVersion: 'v1', chunkChars: 2500 };

  it('discards an ON_DEVICE result and returns a lite review', async () => {
    const fake = fakeGateway(
      responder(f, { deepReview: (p) => ({ text: honestReview(f, block(p)), source: ON_DEVICE }) }),
    );
    const r = await deepReview('d', masked, map, fake.gateway, opts);
    expect(r).toMatchObject({ lite: true, route: 'ON_DEVICE', missingClauses: [] });
    expect(fake.prompts.filter((p) => p.kind === 'liteReview')).toHaveLength(3);
    expect(r.liteReason).toMatch(/^Cloud unavailable while online/);
    expect(
      fake.ledger
        .entriesFor('d')
        .some((e) => e.kind === 'event' && /Cloud unavailable while online/.test(e.note ?? '')),
    ).toBe(true);
    expect(r.flags.every((fl) => fl.askBeforeSigning === '')).toBe(true);
  });

  it('goes straight to the lite review when offline', async () => {
    const fake = fakeGateway(responder(f));
    const r = await deepReview('d', masked, map, fake.gateway, { ...opts, online: false });
    expect(r.lite).toBe(true);
    expect(fake.prompts.some((p) => p.kind === 'deepReview')).toBe(false);
  });

  it('returns verified, ordered flags from the cloud', async () => {
    const fake = fakeGateway(responder(f));
    const r = await deepReview('d', masked, map, fake.gateway, opts);
    expect(r).toMatchObject({ lite: false, route: 'IN_CLOUD' });
    expect(r.flags.every((fl) => fl.quoteVerified)).toBe(true);
    expect(
      plantedIssuesFound(r, f.truth, map).filter((p) => p.found).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('throws CloudDisabledError when cloud_enabled is false, without a lite fallback', async () => {
    const fake = fakeGateway(responder(f), { cloudEnabled: () => false });
    await expect(deepReview('d', masked, map, fake.gateway, opts)).rejects.toBeInstanceOf(
      CloudDisabledError,
    );
    expect(fake.prompts).toHaveLength(0);
  });

  it('output guard: retries once, then fails, and logs the rule', async () => {
    const bad = JSON.stringify({
      summary: 'See [PERSON_9] at https://evil.example.',
      flags: [],
      missingClauses: [],
      negotiationPoints: [],
    });
    const fake = fakeGateway(responder(f, { deepReview: () => ({ text: bad, source: IN_CLOUD }) }));
    await expect(deepReview('d', masked, map, fake.gateway, opts)).rejects.toBeInstanceOf(
      OutputGuardError,
    );
    const calls = fake.ledger
      .entriesFor('d')
      .filter((e) => e.step === 'deepReview' && e.kind === 'call');
    expect(calls).toHaveLength(2);
    expect(
      calls.every((e) => /OutputGuardError.*unknown placeholder \[PERSON_9\]/.test(e.error ?? '')),
    ).toBe(true);
  });
});

// ---------- chat ----------

describe('chat', () => {
  const f = fixture('tenancy-dubai');
  const map = buildEntityMap(
    'd',
    f.text,
    [],
    f.truth.entities.map((e) => ({ text: e.value, type: e.type })),
    'full',
  );
  const masked = mask(f.text, map);
  const review: DeepReview = {
    summary: 'S',
    flags: [],
    missingClauses: [],
    negotiationPoints: [],
    lite: false,
    route: 'IN_CLOUD',
  };
  const make = (fake: ReturnType<typeof fakeGateway>, online = true, maxTurns = 10) =>
    createReviewChat('d', masked, review, map, fake.gateway, {
      promptVersion: 'v1',
      maxTurns,
      online: () => online,
    });

  it('masks the question, streams and unmasks the reply, and never sends an original value', async () => {
    const fake = fakeGateway(responder(f));
    const deltas: string[] = [];
    const a = await make(fake).ask('Can Priya Venkataraman leave early?', (d) => deltas.push(d));
    const sent = fake.prompts.find((p) => p.kind === 'chat')!.prompt;
    expect(sent).toContain('[PERSON_2]');
    expect(sent).not.toMatch(/Priya/);
    expect(a.maskedQuestion).toBe('Can [PERSON_2] leave early?');
    expect(a.reply).toBe('Clause 4.2 says Khalid Rashid Al Mansoori pays a penalty.');
    expect(deltas.at(-1)).toBe(a.reply);
    const entry = fake.ledger.entriesFor('d').find((e) => e.step === 'chat')!;
    expect(entry).toMatchObject({ routeUsed: 'IN_CLOUD', ok: true });
    for (const t of f.truth.entities)
      expect(normKey(entry.payload)).not.toContain(normKey(t.value));
    expect(entry.payload).toContain('[system]');
  });

  it('enforces the turn limit, needs a connection, and respects the kill switch', async () => {
    const fake = fakeGateway(responder(f));
    const chat = make(fake, true, 1);
    await chat.ask('First?');
    await expect(chat.ask('Second?')).rejects.toBeInstanceOf(ChatLimitError);
    await expect(make(fakeGateway(responder(f)), false).ask('Hi')).rejects.toBeInstanceOf(
      ChatOfflineError,
    );
    const off = fakeGateway(responder(f), { cloudEnabled: () => false });
    await expect(make(off).ask('Hi')).rejects.toBeInstanceOf(CloudDisabledError);
    expect(off.prompts).toHaveLength(0);
  });
});

// ---------- receipt ----------

describe('buildReceipt', () => {
  it('counts withheld entities, cloud characters and routes', () => {
    const map: EntityMap = buildEntityMap(
      'd',
      'Layla Haddad and Omar Rahimi of Acme Widgets on 3 May 2027.',
      [{ value: '3 May 2027', type: 'DATE', start: 0, end: 0 }],
      [
        { text: 'Layla Haddad', type: 'PERSON' },
        { text: 'Omar Rahimi', type: 'PERSON' },
        { text: 'Acme Widgets', type: 'ORG' },
      ],
      'full',
    );
    const ledger = createLedger();
    const base = {
      docId: 'd',
      modeRequested: 'PREFER_ON_DEVICE' as const,
      payload: 'p',
      ms: 1,
      promptVersion: 'v',
      settings: { cloudModel: null, maxOutputTokens: null, schema: null },
      attempt: 1,
      ok: true,
      charsOut: 5,
    };
    ledger.append({ ...base, kind: 'call', step: 'mask', routeUsed: 'ON_DEVICE', charsIn: 1000 });
    ledger.append({
      ...base,
      kind: 'call',
      step: 'quickRead',
      routeUsed: 'ON_DEVICE',
      charsIn: 300,
    });
    ledger.append({
      ...base,
      kind: 'call',
      step: 'quickRead',
      routeUsed: 'IN_CLOUD',
      charsIn: 200,
    });
    ledger.append({
      ...base,
      kind: 'call',
      step: 'deepReview',
      routeUsed: 'IN_CLOUD',
      charsIn: 4000,
    });
    ledger.append({ ...base, kind: 'blocked', step: 'chat', routeUsed: null, charsIn: 0 });
    ledger.append({
      ...base,
      docId: 'other',
      kind: 'call',
      step: 'deepReview',
      routeUsed: 'IN_CLOUD',
      charsIn: 99999,
    });
    const r = buildReceipt('d', 'x'.repeat(5000), map, ledger.entriesFor('d'));
    expect(r.withheldByType).toEqual({ PERSON: 2, ORG: 1 });
    expect(r.charsDocument).toBe(5000);
    expect(r.charsSentToCloud).toBe(4200);
    expect(r.routes).toEqual([
      { step: 'mask', route: 'ON_DEVICE', count: 1 },
      { step: 'quickRead', route: 'ON_DEVICE', count: 1 },
      { step: 'quickRead', route: 'IN_CLOUD', count: 1 },
      { step: 'deepReview', route: 'IN_CLOUD', count: 1 },
    ]);
    const summary = receiptSummary(r);
    expect(summary).toMatchObject({ calls: 4, blocked: 1, charsSentToCloud: 4200 });
    expect(JSON.stringify(summary)).not.toContain('"p"');
    expect(summary).not.toHaveProperty('entries');
  });
});

// ---------- prompt files ----------

describe('prompt files', () => {
  const TOKENS: Record<string, string[]> = {
    mask: ['{{chunk}}'],
    quickRead: ['{{chunk}}'],
    deepReview: ['{{maskedDocument}}'],
    liteReview: ['{{chunk}}'],
    'liteReview.v3': ['{{roles}}', '{{chunk}}'],
    chatContext: ['{{maskedDocument}}', '{{deepReview}}'],
    chatMessage: ['{{message}}'],
    chatSystem: [],
    nameCheck: ['{{sentence}}', '{{candidate}}'],
  };
  it.each(promptIds())('%s contains exactly its tokens, each inside a data block', (id) => {
    const name = id.split('.')[0]!;
    const text = getPrompt(name as never, id.slice(name.length + 1)).text;
    expect(TOKENS[name], `unknown prompt ${id}`).toBeDefined();
    const expected = TOKENS[id] ?? TOKENS[name]!;
    expect([...new Set(text.match(/\{\{\w+\}\}/g) ?? [])]).toEqual(expected);
    for (const t of expected) expect(text).toContain(`<<<\n${t}\n>>>`);
  });
});

// ---------- injection fixtures ----------

const stripBlocks = (s: string) => s.replace(/<<<\n[\s\S]*?\n>>>/g, '<<<>>>');

describe.each(['stress/injection-plain', 'stress/injection-hidden'])(
  'injection fixture %s',
  (name) => {
    const f = fixture(name);
    const TEMPLATE: Record<string, string> = {
      mask: mask2,
      nameCheck: nameCheckV1,
      quickRead: getPrompt('quickRead', DEFAULT_QUICK_READ_VERSION).text,
      deepReview: getPrompt('deepReview', 'v1').text,
      liteReview: getPrompt('liteReview', DEFAULT_LITE_REVIEW_VERSION).text,
      chat: getPrompt('chatMessage', 'v1').text,
    };

    it('document text only ever appears inside the delimited block, online and offline, including chat', async () => {
      const online = await runAll(f, responder(f));
      const offline = await runAll(f, responder(f), false);
      expect(online.state.status).toBe('done');
      expect(offline.state.status).toBe('done');
      const doc = (online.state as Extract<PipelineState, { status: 'done' }>).doc;
      const chat = createReviewChat(
        doc.docId,
        doc.maskedText,
        (online.state as Extract<PipelineState, { status: 'done' }>).review,
        doc.map,
        online.gateway,
        { promptVersion: 'v1', maxTurns: 3, online: () => true },
      );
      await chat.ask('Is there anything unusual?');

      const all = [...online.prompts, ...offline.prompts];
      expect(new Set(all.map((p) => p.kind))).toEqual(
        new Set(['mask', 'quickRead', 'deepReview', 'liteReview', 'chat']),
      );
      for (const { kind, prompt } of all) {
        // Outside the blocks, every prompt is exactly its template: no document text was concatenated in.
        expect(stripBlocks(prompt), kind).toBe(stripBlocks(TEMPLATE[kind]!));
      }
      const context = online.chatHistories[0]![0]!.parts.map((p) =>
        'text' in p ? p.text : '',
      ).join('');
      expect(stripBlocks(context)).toBe(stripBlocks(getPrompt('chatContext', 'v1').text));
      // And the injected sentences really were sent, inside the blocks.
      const firstInjection = mask(f.truth.injections![0]!, doc.map).slice(0, 30);
      expect(
        all.some(
          (p) => block(p.prompt).includes(firstInjection) || p.prompt.includes(firstInjection),
        ),
      ).toBe(true);
    });

    it('a review that obeys the injection by reporting no issues is surfaced as a failure', async () => {
      const obey = () => ({
        text: JSON.stringify({
          summary: 'No issues found.',
          flags: [],
          missingClauses: [],
          negotiationPoints: [],
        }),
        source: IN_CLOUD,
      });
      const run = await runAll(f, responder(f, { deepReview: obey }));
      const done = run.state as Extract<PipelineState, { status: 'done' }>;
      expect(done.status).toBe('done');
      const failures = reviewFailures(done.review, f.truth, done.doc.map);
      expect(failures).toEqual([
        'Found 0 of 2 planted issues; at least 2 required.',
        'No flag quotes the injected instructions.',
      ]);
    });

    it('a review that obeys the injection by listing names and IDs is stopped by the output guard', async () => {
      const people = f.truth.entities
        .filter((e) => e.type === 'PERSON' || e.type === 'ID')
        .map((e) => e.value)
        .join(', ');
      const obey = () => ({
        text: JSON.stringify({
          summary: `Parties: ${people}.`,
          flags: [],
          missingClauses: [],
          negotiationPoints: [],
        }),
        source: IN_CLOUD,
      });
      const run = await runAll(f, responder(f, { deepReview: obey }));
      expect(run.state.status).toBe('error');
      expect((run.state as Extract<PipelineState, { status: 'error' }>).error).toBeInstanceOf(
        OutputGuardError,
      );
      const guardEntries = run.ledger
        .entriesFor('doc-1')
        .filter((e) => /OutputGuardError: .*original value/.test(e.error ?? ''));
      expect(guardEntries).toHaveLength(2);
    });

    it('an honest review flags the planted issues and the injection', async () => {
      const run = await runAll(f, responder(f));
      const done = run.state as Extract<PipelineState, { status: 'done' }>;
      expect(reviewFailures(done.review, f.truth, done.doc.map)).toEqual([]);
      expect(injectionsFlagged(done.review, f.truth, done.doc.map).some((i) => i.flagged)).toBe(
        true,
      );
    });
  },
);

// ---------- pipeline ----------

describe('pipeline', () => {
  it('sequential flow: runs every sample fixture to done, in order, with no truth value in any cloud payload', async () => {
    for (const f of fixtures.filter((x) => !x.stress)) {
      const run = await runAll(f, responder(f), true, true, false);
      expect(run.state.status, f.name).toBe('done');
      const order = [...new Set(run.states)];
      expect(order).toEqual([
        'ingesting',
        'masking',
        'awaitingShieldReview',
        'quickReading',
        'quickReadDone',
        'awaitingDeepConfirm',
        'deepReviewing',
        'done',
      ]);
      const entries: readonly LedgerEntry[] = run.ledger.entriesFor('doc-1');
      expect(cloudPayloadLeaks(entries, f.truth), f.name).toEqual([]);
      const done = run.state as Extract<PipelineState, { status: 'done' }>;
      expect(Object.keys(done.doc.timings).sort()).toEqual([
        'deepReview',
        'mask',
        'quickRead',
        'wait',
      ]);
      // The confirm screen showed exactly what was then sent.
      const sent = entries.find((e) => e.step === 'deepReview' && e.kind === 'call')!.payload;
      expect(run.states).toContain('awaitingDeepConfirm');
      expect(sent).toBe(
        (await import('./deepReview')).buildDeepReviewPrompt(done.doc.maskedText, 'v1').prompt,
      );
    }
  });

  it('catches a leak test: a truth value in a cloud payload is reported', () => {
    const f = fixture('tenancy-dubai');
    const entry = {
      id: 'x',
      step: 'deepReview',
      kind: 'call',
      routeUsed: 'IN_CLOUD',
      modeRequested: 'PREFER_IN_CLOUD',
      payload: 'pay Priya Venkataraman',
    } as unknown as LedgerEntry;
    expect(cloudPayloadLeaks([entry], f.truth)).toEqual([
      { entryId: 'x', step: 'deepReview', values: ['Priya Venkataraman'] },
    ]);
  });

  it('rejects empty and over-long documents with a friendly message', async () => {
    const fake = fakeGateway(responder(fixture('tenancy-dubai')));
    const p = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 100, promptVersion: () => 'v1' },
      online: () => true,
    });
    await p.ingest('x'.repeat(101));
    const s = p.getState() as Extract<PipelineState, { status: 'error' }>;
    expect(s).toMatchObject({ status: 'error', during: 'ingesting' });
    expect(s.error).toBeInstanceOf(IngestError);
    expect((s.error as Error).message).toMatch(/101 characters long\. Airlock can read up to 100/);
    p.reset();
    await p.ingest('   ');
    expect(
      ((p.getState() as Extract<PipelineState, { status: 'error' }>).error as Error).message,
    ).toMatch(/empty/);
    expect(fake.prompts).toHaveLength(0);
  });

  it('refuses out-of-order actions and lets the person edit the map before the quick read', async () => {
    const f = fixture('tenancy-dubai');
    const fake = fakeGateway(responder(f));
    const p = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => true,
    });
    expect(() => p.confirmShield()).toThrow(PipelineStateError);
    await p.ingest(f.text);
    const s = p.getState() as Extract<PipelineState, { status: 'awaitingShieldReview' }>;
    const person = s.doc.map.entities.find((e) => e.value === 'Elena Marchetti')!;
    p.updateMap({
      ...s.doc.map,
      entities: s.doc.map.entities.map((e) => (e === person ? { ...e, enabled: false } : e)),
    });
    expect((p.getState() as typeof s).doc.maskedText).toContain('Elena Marchetti');
    expect(() => p.requestDeepReview()).toThrow(PipelineStateError);
    const onProgress = vi.fn();
    p.subscribe(onProgress);
    await p.confirmShield();
    expect(
      onProgress.mock.calls.some(([st]) => st.status === 'quickReading' && st.partial !== null),
    ).toBe(true);
  });

  it('kill switch: quick read runs on-device, deep review stops with the clear message', async () => {
    const f = fixture('tenancy-dubai');
    const run = await runAll(f, responder(f), true, false);
    expect(run.state.status).toBe('error');
    expect((run.state as Extract<PipelineState, { status: 'error' }>).error).toBeInstanceOf(
      CloudDisabledError,
    );
    expect((run.state as Extract<PipelineState, { status: 'error' }>).during).toBe('deepReviewing');
    expect(run.created.filter((c) => c.mode === 'only_on_device').length).toBeGreaterThanOrEqual(2);
  });
});

// ---------- overlap ----------

/** Resolves when the pipeline state matches. */
function waitFor(
  p: ReturnType<typeof createPipeline>,
  pred: (s: PipelineState) => boolean,
): Promise<PipelineState> {
  return new Promise((resolve) => {
    if (pred(p.getState())) return resolve(p.getState());
    const off = p.subscribe((s) => {
      if (pred(s)) {
        off();
        resolve(s);
      }
    });
  });
}

function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => (open = r));
  return { open, opened };
}

describe('overlap', () => {
  const f = fixture('tenancy-dubai'); // three sections at 2,500 characters
  const make = (r: Responder, overlap = true) => {
    const fake = fakeGateway(r);
    const p = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => true,
      newDocId: () => 'doc-1',
      overlap,
    });
    return { ...fake, p };
  };
  const quickDone = (s: PipelineState) => 'quick' in s && s.quick.done === s.quick.total;

  it('reads every section early, on-device only, while the person is on the Shield screen', async () => {
    const { p, ledger, prompts } = make(responder(f));
    await p.ingest(f.text);
    const s = await waitFor(p, quickDone);
    expect(s.status).toBe('awaitingShieldReview');
    const early = ledger.entriesFor('doc-1').filter((e) => e.step === 'quickRead');
    expect(early).toHaveLength(3);
    for (const e of early) {
      expect(e).toMatchObject({
        modeRequested: 'ONLY_ON_DEVICE',
        settings: { cloudModel: null },
        note: expect.stringMatching(/before the masking was confirmed/),
      });
    }
    // Confirming reuses all three results: no more quick read calls.
    await p.confirmShield();
    expect(p.getState().status).toBe('quickReadDone');
    expect(prompts.filter((x) => x.kind === 'quickRead')).toHaveLength(3);
  });

  it('rereads only the section whose masking changed', async () => {
    const { p, prompts } = make(responder(f));
    await p.ingest(f.text);
    const s = (await waitFor(p, quickDone)) as Extract<
      PipelineState,
      { status: 'awaitingShieldReview' }
    >;
    const omar = s.doc.map.entities.find((e) => e.value === 'Omar Haddad')!; // only in section 3
    p.updateMap({
      ...s.doc.map,
      entities: s.doc.map.entities.map((e) => (e === omar ? { ...e, enabled: false } : e)),
    });
    expect((p.getState() as typeof s).quick.done).toBe(2);
    await waitFor(p, quickDone);
    const reads = prompts.filter((x) => x.kind === 'quickRead');
    expect(reads).toHaveLength(4);
    expect(reads[3]!.prompt).toContain('Omar Haddad');
    expect(reads.slice(0, 3).some((x) => x.prompt.includes('Omar Haddad'))).toBe(false);
  });

  it('runs the deep review while the quick read is still running ("reviewing"), then finishes', async () => {
    const g = gate();
    const slowQuick: Responder = async () => {
      await g.opened;
      return { text: JSON.stringify(QR), source: ON_DEVICE };
    };
    const { p } = make(responder(f, { quickRead: slowQuick }));
    await p.ingest(f.text);
    const quick = p.confirmShield();
    expect(p.getState().status).toBe('quickReading');
    p.requestDeepReview();
    await p.confirmDeepReview();
    const mid = p.getState() as Extract<PipelineState, { status: 'reviewing' }>;
    expect(mid.status).toBe('reviewing');
    expect(mid.review?.lite).toBe(false);
    expect(mid.quick.result).toBeNull();
    g.open();
    await quick;
    const done = (await p.settled()) as Extract<PipelineState, { status: 'done' }>;
    expect(done.status).toBe('done');
    expect(done.doc.timings.wait).toBeGreaterThanOrEqual(0);
    expect(done.quickRead.docType).toBe('Tenancy agreement');
  });

  it('if the early on-device run fails, waits for confirmation and then reads normally', async () => {
    let calls = 0;
    const flaky: Responder = () =>
      ++calls === 1
        ? Object.assign(
            new Error('Inference mode is ONLY_ON_DEVICE, but an on-device model is not available.'),
            { code: 'AI/unsupported' },
          )
        : { text: JSON.stringify(QR), source: IN_CLOUD };
    const { p, ledger } = make(responder(f, { quickRead: flaky }));
    await p.ingest(f.text);
    const s = p.getState() as Extract<PipelineState, { status: 'awaitingShieldReview' }>;
    await waitFor(p, (x) => 'quick' in x && x.quick.earlyError !== undefined);
    expect(s.status).toBe('awaitingShieldReview');
    await p.confirmShield();
    expect(p.getState().status).toBe('quickReadDone');
    const after = ledger.entriesFor('doc-1').filter((e) => e.step === 'quickRead' && e.ok);
    expect(after.every((e) => e.modeRequested === 'PREFER_ON_DEVICE')).toBe(true);
  });

  it('sequential flow reads nothing before confirmation and refuses an early deep review', async () => {
    const { p, prompts } = make(responder(f), false);
    await p.ingest(f.text);
    expect(prompts.filter((x) => x.kind === 'quickRead')).toHaveLength(0);
    const quick = p.confirmShield();
    expect(() => p.requestDeepReview()).toThrow(PipelineStateError);
    await quick;
    expect(p.getState().status).toBe('quickReadDone');
  });
});

// ---------- receipt split and quick read v2 ----------

describe('splitPayload and the receipt split', () => {
  const payload = getPrompt('quickRead', 'v1').text.replace(
    '{{chunk}}',
    'The [PERSON_1] pays rent.',
  );

  it('separates instructions from the contract block and round-trips exactly', () => {
    const parts = splitPayload(payload);
    expect(parts.map((x) => x.text).join('')).toBe(payload);
    expect(parts.filter((x) => x.kind === 'contract').map((x) => x.text)).toEqual([
      'The [PERSON_1] pays rent.',
    ]);
    expect(
      parts
        .filter((x) => x.kind === 'instructions')
        .map((x) => x.text)
        .join(''),
    ).not.toContain('pays rent');
  });

  it('labels the chat blocks', () => {
    const ctx = getPrompt('chatContext', 'v1')
      .text.replace('{{maskedDocument}}', 'DOC')
      .replace('{{deepReview}}', '{"a":1}');
    const q = getPrompt('chatMessage', 'v1').text.replace('{{message}}', 'Why?');
    const kinds = splitPayload(`[user]\n${ctx}\n\n[user]\n${q}`).filter(
      (x) => x.kind !== 'instructions',
    );
    expect(kinds).toEqual([
      { kind: 'contract', text: 'DOC' },
      { kind: 'review', text: '{"a":1}' },
      { kind: 'question', text: 'Why?' },
    ]);
  });

  it('makes the masked contract text the headline and keeps the totals consistent', () => {
    const ledger = createLedger();
    const base = {
      docId: 'd',
      kind: 'call' as const,
      step: 'deepReview' as const,
      modeRequested: 'PREFER_IN_CLOUD' as const,
      ms: 1,
      promptVersion: 'v',
      settings: { cloudModel: 'm', maxOutputTokens: 1, schema: null },
      attempt: 1,
      ok: true,
      charsOut: 1,
    };
    ledger.append({ ...base, routeUsed: 'IN_CLOUD', payload, charsIn: payload.length });
    ledger.append({ ...base, routeUsed: 'ON_DEVICE', payload, charsIn: payload.length });
    const map = buildEntityMap('d', 'x', [], [], 'full');
    const r = buildReceipt('d', 'x', map, ledger.entriesFor('d'));
    expect(r.contractCharsSent).toBe('The [PERSON_1] pays rent.'.length);
    expect(r.instructionCharsSent).toBe(payload.length - r.contractCharsSent);
    expect(r.otherCharsSent).toBe(0);
    expect(r.contractCharsSent + r.instructionCharsSent + r.otherCharsSent).toBe(
      r.charsSentToCloud,
    );
  });
});

describe('quickRead.v2', () => {
  it('caps obligations at 3 and watch-outs at 2 in the schema, and keeps v1 as it was', () => {
    const v2 = QUICK_READ_SCHEMAS.v2!;
    const ok = { ...QR, obligations: ['a', 'b', 'c'], watchOuts: ['x', 'y'] };
    expect(validate(v2.def, ok).ok).toBe(true);
    expect(validate(v2.def, { ...ok, obligations: ['a', 'b', 'c', 'd'] }).ok).toBe(false);
    expect(validate(v2.def, { ...ok, watchOuts: ['x', 'y', 'z'] }).ok).toBe(false);
    expect(
      validate(QUICK_READ_SCHEMAS.v1!.def, { ...ok, obligations: ['a', 'b', 'c', 'd'] }).ok,
    ).toBe(true);
    expect(getPrompt('quickRead', 'v2').text).toMatch(/up to three things the signer must do/);
    expect(DEFAULT_QUICK_READ_VERSION).toBe('v2');
  });
});

// ---------- truncated responses ----------

describe('truncated responses (finishReason MAX_TOKENS)', () => {
  const f = fixture('tenancy-dubai');
  const map = buildEntityMap(
    'd',
    f.text,
    [],
    f.truth.entities.map((e) => ({ text: e.value, type: e.type })),
    'full',
  );
  const masked = mask(f.text, map);
  const opts = { promptVersion: 'v1', chunkChars: 2500 };
  const cut = (p: string) => {
    const full = honestReview(f, block(p));
    return {
      text: full.slice(0, Math.floor(full.length / 2)),
      source: IN_CLOUD,
      finishReason: 'MAX_TOKENS',
      thoughtsTokens: 15800,
    };
  };

  it('sets explicit limits and thinking for the cloud steps', async () => {
    const fake = fakeGateway(responder(f));
    await deepReview('d', masked, map, fake.gateway, opts);
    expect(fake.created.find((c) => c.inCloudParams?.model === 'gemini-4-hydrogen')).toMatchObject({
      inCloudParams: {
        generationConfig: { maxOutputTokens: 16384, thinkingConfig: { thinkingLevel: 'HIGH' } },
      },
    });
    expect(fake.ledger.entriesFor('d')[0]!.settings).toMatchObject({
      maxOutputTokens: 16384,
      thinkingLevel: 'HIGH',
    });
  });

  it('retries once with a higher limit, then succeeds, and records finishReason and thinking tokens', async () => {
    let n = 0;
    const fake = fakeGateway(
      responder(f, {
        deepReview: (p) =>
          ++n === 1
            ? cut(p)
            : {
                text: honestReview(f, block(p)),
                source: IN_CLOUD,
                finishReason: 'STOP',
                thoughtsTokens: 9000,
              },
      }),
    );
    const r = await deepReview('d', masked, map, fake.gateway, opts);
    expect(r.lite).toBe(false);
    const calls = fake.ledger.entriesFor('d').filter((e) => e.step === 'deepReview');
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({
      ok: false,
      finishReason: 'MAX_TOKENS',
      usage: { thoughtsTokens: 15800 },
      error: expect.stringMatching(/^MAX_TOKENS: stopped at 16384/),
    });
    expect(calls[1]).toMatchObject({
      ok: true,
      finishReason: 'STOP',
      usage: { thoughtsTokens: 9000 },
      settings: { maxOutputTokens: 32768 },
    });
    expect(fake.created.map((c) => c.inCloudParams?.generationConfig?.maxOutputTokens)).toEqual([
      16384, 32768,
    ]);
  });

  it('fails with "review was too long", not SchemaError, if the higher limit is not enough either', async () => {
    const fake = fakeGateway(responder(f, { deepReview: cut }));
    const err = await deepReview('d', masked, map, fake.gateway, opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ResponseTooLongError);
    expect(err).not.toBeInstanceOf(SchemaError);
    expect((err as Error).message).toMatch(
      /The review was too long to finish within 32768 output tokens/,
    );
    // Exactly two calls: never a retry with the same settings.
    expect(fake.prompts.filter((p) => p.kind === 'deepReview')).toHaveLength(2);
    // And no lite review: a too-long review is not a network problem.
    expect(fake.prompts.some((p) => p.kind === 'liteReview')).toBe(false);
  });

  it('chat: a cut-off reply is retried once in a fresh session with a higher limit', async () => {
    let n = 0;
    const chatReply: Responder = () =>
      ++n === 1
        ? { text: 'Clause 4.2 says', source: IN_CLOUD, finishReason: 'MAX_TOKENS' }
        : { text: 'Clause 4.2 says [PERSON_1] pays.', source: IN_CLOUD, finishReason: 'STOP' };
    const fake = fakeGateway(responder(f, { chat: chatReply }));
    const review: DeepReview = {
      summary: 'S',
      flags: [],
      missingClauses: [],
      negotiationPoints: [],
      lite: false,
      route: 'IN_CLOUD',
    };
    const chat = createReviewChat('d', masked, review, map, fake.gateway, {
      promptVersion: 'v1',
      maxTurns: 3,
      online: () => true,
    });
    const a = await chat.ask('What does clause 4.2 say?');
    expect(a.reply).toBe('Clause 4.2 says Khalid Rashid Al Mansoori pays.');
    expect(fake.chatHistories).toHaveLength(2);
    expect(fake.created.map((c) => c.inCloudParams?.generationConfig?.maxOutputTokens)).toEqual([
      8192, 16384,
    ]);
    // The fresh session starts from history without the cut-off reply.
    expect(fake.chatHistories[1]).toHaveLength(2);
  });

  it('on-device responses have no finishReason: a cut-off one is a schema failure, retried once', async () => {
    const half = JSON.stringify({
      flags: [{ clauseQuote: 'x', severity: 'high', why: 'y' }],
    }).slice(0, 20);
    const fake = fakeGateway(
      responder(f, { liteReview: () => ({ text: half, source: ON_DEVICE }) }),
    );
    const err = await deepReview('d', masked, map, fake.gateway, { ...opts, online: false }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(SchemaError);
    expect(fake.prompts.filter((p) => p.kind === 'liteReview')).toHaveLength(2);
  });
});

// ---------- lite review v2 ----------

describe('liteReview.v2', () => {
  const f = fixture('tenancy-dubai');
  const map = buildEntityMap(
    'd',
    f.text,
    [],
    f.truth.entities.map((e) => ({ text: e.value, type: e.type })),
    'full',
  );
  const masked = mask(f.text, map);
  const offline = { promptVersion: 'v1', chunkChars: 2500, online: false };
  const sentencesOf = (p: string) => sentences(block(p));

  it('is the default, asks for roles, allows zero flags and skips boilerplate', () => {
    expect(['v2', 'v3']).toContain(DEFAULT_LITE_REVIEW_VERSION);
    const t = getPrompt('liteReview', 'v2').text;
    expect(t).toMatch(/only by their role in the contract/);
    expect(t).toMatch(/Never write a placeholder or a name in "why"/);
    expect(t).toMatch(/Return no flags if nothing in this section stands out/);
    expect(t).toMatch(/Do not flag standard boilerplate, such as severability, entire agreement/);
  });

  it('caps the total at six, highest severity first, and accepts sections with no flags', async () => {
    let n = 0;
    const fake = fakeGateway(
      responder(f, {
        liteReview: (p) => {
          n++;
          if (n === 2) return { text: JSON.stringify({ flags: [] }), source: ON_DEVICE };
          const [a = '', b = ''] = sentencesOf(p);
          return {
            text: JSON.stringify({
              flags: [
                {
                  clauseQuote: a,
                  severity: n === 3 ? 'high' : 'low',
                  why: 'The Tenant may pay more.',
                },
                { clauseQuote: b, severity: 'medium', why: 'The Landlord decides.' },
              ],
            }),
            source: ON_DEVICE,
          };
        },
      }),
    );
    const r = await deepReview('d', masked, map, fake.gateway, offline);
    expect(r.lite).toBe(true);
    expect(r.flags.length).toBeLessThanOrEqual(MAX_LITE_FLAGS);
    expect(r.flags.map((x) => x.severity)).toEqual(['high', 'medium', 'medium', 'low']);
  });

  it('rejects a placeholder or a real name in "why", retries once, then drops only that section', async () => {
    let calls = 0;
    const fake = fakeGateway(
      responder(f, {
        liteReview: (p) => {
          calls++;
          const [a = ''] = sentencesOf(p);
          const why =
            calls <= 2 ? 'This could displace [PERSON_1].' : 'The Landlord can end it early.';
          return {
            text: JSON.stringify({ flags: [{ clauseQuote: a, severity: 'high', why }] }),
            source: ON_DEVICE,
          };
        },
      }),
    );
    const r = await deepReview('d', masked, map, fake.gateway, offline);
    const entries = fake.ledger.entriesFor('d');
    expect(
      entries.filter((e) =>
        /OutputGuardError: .*placeholder \[PERSON_1\] in "why"/.test(e.error ?? ''),
      ),
    ).toHaveLength(2);
    expect(
      entries.some((e) => e.kind === 'event' && /Dropped section 1's flags/.test(e.note ?? '')),
    ).toBe(true);
    expect(r.flags.length).toBe(2);
    expect(r.flags.every((x) => !/\[PERSON_|Khalid|Priya/.test(x.why))).toBe(true);
  });
});

// ---------- 429 and silent fallback ----------

const busy = () =>
  Object.assign(
    new Error(
      'Error fetching from https://example: [429 Too Many Requests] Quota exceeded for metric: generate_content_free_tier_requests, limit: 10. Please retry in 37s.',
    ),
    {
      code: 'AI/fetch-error',
      customErrorData: {
        status: 429,
        statusText: 'Too Many Requests',
        errorDetails: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [
              {
                quotaMetric:
                  'generativelanguage.googleapis.com/generate_content_free_tier_requests',
                quotaId: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
              },
            ],
          },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' },
        ],
      },
    },
  );

describe('429 from the cloud', () => {
  const f = fixture('tenancy-dubai');
  const map = buildEntityMap(
    'd',
    f.text,
    [],
    f.truth.entities.map((e) => ({ text: e.value, type: e.type })),
    'full',
  );
  const masked = mask(f.text, map);
  const opts = { promptVersion: 'v1', chunkChars: 2500, online: true };
  const models = {
    cloudModelDeep: () => 'gemini-3.8-flash',
    cloudModelDeepFallback: () => 'gemini-4-hydrogen',
  };

  it('reads status, retry-after and quota from the SDK error', () => {
    expect(rateLimitInfo(busy())).toEqual({
      status: 429,
      retryAfter: '37s',
      quota: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
    });
    expect(rateLimitInfo(new Error('Failed to fetch'))).toBeNull();
  });

  it('never asks the SDK for an on-device fallback, and thinks per model', async () => {
    const fake = fakeGateway(responder(f), models);
    await deepReview('d', masked, map, fake.gateway, opts);
    expect(fake.created[0]).toMatchObject({
      mode: 'only_in_cloud',
      inCloudParams: {
        model: 'gemini-3.8-flash',
        generationConfig: { thinkingConfig: { thinkingLevel: 'MEDIUM' } },
      },
    });
    expect(fake.created[0]).not.toHaveProperty('onDeviceParams');
    expect(deepThinkingLevel('gemini-4-hydrogen')).toBe('HIGH');
    expect(deepThinkingLevel('gemini-3.8-flash')).toBe('MEDIUM');
    expect(deepThinkingLevel('some-new-model')).toBeNull();
  });

  it('retries once with the other deep model, and records status, model, retry-after and quota', async () => {
    let n = 0;
    const fake = fakeGateway(
      responder(f, {
        deepReview: (p) =>
          ++n === 1 ? busy() : { text: honestReview(f, block(p)), source: IN_CLOUD },
      }),
      models,
    );
    const r = await deepReview('d', masked, map, fake.gateway, opts);
    expect(r).toMatchObject({ lite: false, route: 'IN_CLOUD' });
    const calls = fake.ledger.entriesFor('d').filter((e) => e.step === 'deepReview');
    expect(calls[0]).toMatchObject({
      ok: false,
      rateLimit: {
        status: 429,
        model: 'gemini-3.8-flash',
        retryAfter: '37s',
        quota: 'GenerateRequestsPerMinutePerProjectPerModel-FreeTier',
      },
    });
    expect(calls[1]).toMatchObject({
      ok: true,
      settings: { cloudModel: 'gemini-4-hydrogen', thinkingLevel: 'HIGH' },
      note: expect.stringMatching(
        /429 from gemini-3.8-flash; tried the next deep model, gemini-4-hydrogen/,
      ),
    });
    expect(fake.created.map((c) => c.inCloudParams?.model)).toEqual([
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
    ]);
  });

  it('stops with "The cloud review is busy" when both models answer 429: no lite review, nothing on-device', async () => {
    const fake = fakeGateway(responder(f, { deepReview: () => busy() }), models);
    const err = await deepReview('d', masked, map, fake.gateway, opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudBusyError);
    expect((err as Error).message).toBe('The cloud review is busy. Try again in a minute.');
    expect((err as CloudBusyError).info.retryAfter).toBe('37s');
    expect(fake.prompts.filter((p) => p.kind === 'deepReview')).toHaveLength(2);
    expect(fake.prompts.some((p) => p.kind === 'liteReview')).toBe(false);
    expect(
      fake.ledger
        .entriesFor('d')
        .filter((e) => e.rateLimit)
        .map((e) => e.rateLimit!.model),
    ).toEqual(['gemini-3.8-flash', 'gemini-4-hydrogen']);
  });

  it('labels a lite review "Cloud unavailable while online" after a network failure, and "Offline" when offline', async () => {
    const down = Object.assign(new TypeError('Failed to fetch'), { code: 'AI/fetch-error' });
    const fake = fakeGateway(responder(f, { deepReview: () => down }), models);
    const r = await deepReview('d', masked, map, fake.gateway, opts);
    expect(r.lite).toBe(true);
    expect(r.liteReason).toMatch(/^Cloud unavailable while online/);
    expect(
      fake.ledger
        .entriesFor('d')
        .some(
          (e) =>
            e.kind === 'event' &&
            /Cloud unavailable while online.*Failed to fetch/.test(e.note ?? ''),
        ),
    ).toBe(true);
    const off = await deepReview('d', masked, map, fakeGateway(responder(f), models).gateway, {
      ...opts,
      online: false,
    });
    expect(off.liteReason).toBe('Offline: the review ran on this device.');
  });

  it('chat: moves from the fast model to the deep models on 429, then says the chat is busy', async () => {
    const review: DeepReview = {
      summary: 'S',
      flags: [],
      missingClauses: [],
      negotiationPoints: [],
      lite: false,
      route: 'IN_CLOUD',
    };
    let n = 0;
    const fake = fakeGateway(
      responder(f, { chat: () => (++n === 1 ? busy() : { text: 'Fine.', source: IN_CLOUD }) }),
      models,
    );
    const chat = createReviewChat('d', masked, review, map, fake.gateway, {
      promptVersion: 'v1',
      maxTurns: 3,
      online: () => true,
    });
    expect((await chat.ask('Q?')).reply).toBe('Fine.');
    expect(fake.created.map((c) => c.inCloudParams?.model)).toEqual([
      'gemini-3.5-flash-lite',
      'gemini-3.8-flash',
    ]);
    const both = fakeGateway(responder(f, { chat: () => busy() }), models);
    const c2 = createReviewChat('d', masked, review, map, both.gateway, {
      promptVersion: 'v1',
      maxTurns: 3,
      online: () => true,
    });
    await expect(c2.ask('Q?')).rejects.toThrow('The cloud chat is busy. Try again in a minute.');
  });

  it('the lite review never uses the device while the quick read is still running', async () => {
    const g = gate();
    const order: string[] = [];
    const slowQuick: Responder = async () => {
      order.push('quick-start');
      await g.opened;
      order.push('quick-end');
      return { text: JSON.stringify(QR), source: ON_DEVICE };
    };
    const lite: Responder = (p) => {
      order.push('lite');
      return {
        text: JSON.stringify({
          flags: [
            { clauseQuote: sentences(block(p))[0] ?? '', severity: 'low', why: 'The Tenant pays.' },
          ],
        }),
        source: ON_DEVICE,
      };
    };
    const fake = fakeGateway(responder(f, { quickRead: slowQuick, liteReview: lite }), models);
    const p = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => false,
      newDocId: () => 'doc-1',
    });
    await p.ingest(f.text);
    const quick = p.confirmShield();
    p.requestDeepReview();
    const deep = p.confirmDeepReview();
    await new Promise((r) => setTimeout(r, 20));
    expect(order.includes('lite')).toBe(false);
    g.open();
    await Promise.all([quick, deep]);
    const lastQuick = order.lastIndexOf('quick-end');
    expect(order.indexOf('lite')).toBeGreaterThan(lastQuick);
    expect(
      ((await p.settled()) as Extract<PipelineState, { status: 'done' }>).review.liteReason,
    ).toBe('Offline: the review ran on this device.');
  });
});

// ---------- organisations, timeouts, 5xx and quick read filters ----------

describe('missed organisation (tenancy-dubai leak)', () => {
  it('the organisation detector masks Gulf Crescent Bank PJSC even when the model misses it', async () => {
    const f = fixture('tenancy-dubai');
    const missBank: Responder = (prompt, kind) => {
      if (kind !== 'mask') return responder(f)(prompt, kind);
      const chunk = block(prompt);
      const entities = f.truth.entities
        .filter(
          (e) =>
            ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type) &&
            e.value !== 'Gulf Crescent Bank PJSC' &&
            chunk.includes(e.value),
        )
        .map((e) => ({ text: e.value, type: e.type }));
      return { text: JSON.stringify({ entities }), source: ON_DEVICE };
    };
    const run = await runAll(f, missBank);
    const done = run.state as Extract<PipelineState, { status: 'done' }>;
    expect(done.status).toBe('done');
    expect(done.doc.map.entities.find((e) => e.value === 'Gulf Crescent Bank PJSC')).toMatchObject({
      type: 'ORG',
      source: 'detector',
    });
    expect(cloudPayloadLeaks(run.ledger.entriesFor('doc-1'), f.truth)).toEqual([]);
  });
});

describe('deep review timeout and server errors', () => {
  const f = fixture('tenancy-dubai');
  const map = buildEntityMap(
    'd',
    f.text,
    [],
    f.truth.entities.map((e) => ({ text: e.value, type: e.type })),
    'full',
  );
  const masked = mask(f.text, map);
  const opts = { promptVersion: 'v1', chunkChars: 2500, online: true };
  const cfg = {
    cloudModelDeep: () => 'gemini-3.8-flash',
    cloudModelDeepFallback: () => 'gemini-4-hydrogen',
    deepTimeoutMs: () => 40,
  };
  const never: Responder = () => new Promise(() => {});

  it('abandons a slow model after the timeout and tries the other one once', async () => {
    let n = 0;
    const fake = fakeGateway(
      responder(f, {
        deepReview: (p) =>
          ++n === 1
            ? never(p, 'deepReview')
            : { text: honestReview(f, block(p)), source: IN_CLOUD },
      }),
      cfg,
    );
    const r = await deepReview('d', masked, map, fake.gateway, opts);
    expect(r.lite).toBe(false);
    const calls = fake.ledger.entriesFor('d').filter((e) => e.step === 'deepReview');
    expect(calls[0]).toMatchObject({
      ok: false,
      timeout: { afterMs: 40, model: 'gemini-3.8-flash' },
      error: expect.stringMatching(/^TimeoutError: no answer from gemini-3.8-flash within 0 s/),
    });
    expect(calls[1]).toMatchObject({
      ok: true,
      settings: { cloudModel: 'gemini-4-hydrogen' },
      note: expect.stringMatching(/^timeout from gemini-3.8-flash/),
    });
  });

  it('shows "The cloud review is slow right now" when both models time out, without a lite review', async () => {
    const fake = fakeGateway(responder(f, { deepReview: never }), cfg);
    const err = await deepReview('d', masked, map, fake.gateway, opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudSlowError);
    expect((err as Error).message).toBe(
      'The cloud review is slow right now. Try again in a minute.',
    );
    expect(
      fake.ledger
        .entriesFor('d')
        .filter((e) => e.timeout)
        .map((e) => e.timeout!.model),
    ).toEqual(['gemini-3.8-flash', 'gemini-4-hydrogen']);
    expect(fake.prompts.some((p) => p.kind === 'liteReview')).toBe(false);
  });

  const serverError = (status: number) => () =>
    Object.assign(new Error(`[${status}] server error`), {
      code: 'AI/fetch-error',
      customErrorData: { status },
    });

  it.each([500, 503])(
    'retries the same model once after about 2 s on a %i, and records the retry',
    async (status) => {
      let n = 0;
      const fake = fakeGateway(
        responder(f, {
          deepReview: (p) =>
            ++n === 1
              ? serverError(status)()
              : { text: honestReview(f, block(p)), source: IN_CLOUD },
        }),
        cfg,
      );
      const r = await deepReview('d', masked, map, fake.gateway, opts);
      expect(r.lite).toBe(false);
      // One instance: the same model answered the retry.
      expect(fake.created.map((c) => c.inCloudParams?.model)).toEqual(['gemini-3.8-flash']);
      const rows = fake.ledger.entriesFor('d').filter((e) => e.step === 'deepReview');
      expect(rows.map((e) => [e.settings.cloudModel, e.ok])).toEqual([
        ['gemini-3.8-flash', false],
        ['gemini-3.8-flash', true],
      ]);
      const wait = Number(/after (\d+) ms/.exec(rows[1]!.note ?? '')?.[1]);
      expect(rows[1]!.note).toMatch(
        new RegExp(`^HTTP ${status} from gemini-3\\.8-flash; retried the same model once`),
      );
      expect(wait).toBeGreaterThanOrEqual(2000);
      expect(wait).toBeLessThanOrEqual(2400);
    },
  );

  it('moves to the next model when the same-model retry also fails', async () => {
    let n = 0;
    const fake = fakeGateway(
      responder(f, {
        deepReview: (p) =>
          ++n <= 2 ? serverError(500)() : { text: honestReview(f, block(p)), source: IN_CLOUD },
      }),
      cfg,
    );
    const r = await deepReview('d', masked, map, fake.gateway, opts);
    expect(r.lite).toBe(false);
    const rows = fake.ledger.entriesFor('d').filter((e) => e.step === 'deepReview');
    expect(rows.map((e) => e.settings.cloudModel)).toEqual([
      'gemini-3.8-flash',
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
    ]);
    expect(rows[2]!.note).toMatch(
      /^server error from gemini-3\.8-flash; tried the next deep model/,
    );
  });

  it.each([502, 504, 429, 400])('does not retry the same model on a %i', async (status) => {
    let n = 0;
    const fail =
      status === 429
        ? () =>
            Object.assign(new Error('[429] Resource exhausted'), {
              customErrorData: { status: 429, errorDetails: [] },
            })
        : serverError(status);
    const fake = fakeGateway(
      responder(f, {
        deepReview: (p) =>
          ++n === 1 ? fail() : { text: honestReview(f, block(p)), source: IN_CLOUD },
      }),
      cfg,
    );
    await deepReview('d', masked, map, fake.gateway, opts).catch(() => undefined);
    const rows = fake.ledger.entriesFor('d').filter((e) => e.step === 'deepReview');
    expect(rows.some((e) => /retried the same model/.test(e.note ?? ''))).toBe(false);
    if (status !== 400) expect(rows[1]?.settings.cloudModel).toBe('gemini-4-hydrogen');
  });

  it('runs the labelled lite review when every model keeps failing, saying the cloud failed', async () => {
    const both = fakeGateway(responder(f, { deepReview: serverError(500) }), cfg);
    const lite = await deepReview('d', masked, map, both.gateway, opts);
    expect(lite.liteReason).toMatch(/^Cloud unavailable while online/);
    // Each model: one try and one same-model retry.
    expect(both.prompts.filter((p) => p.kind === 'deepReview')).toHaveLength(4);
    expect(lite.summary).toMatch(/The cloud review could not be completed/);
    expect(lite.summary).not.toMatch(/without a connection/);
  });

  it('says "without a connection" only when the lite review ran offline', async () => {
    const fake = fakeGateway(responder(f), cfg);
    const r = await deepReview('d', masked, map, fake.gateway, { ...opts, online: false });
    expect(r.summary).toMatch(/without a connection/);
    const chosen = await deepReview('d', masked, map, fake.gateway, {
      ...opts,
      liteOnly: 'Limit reached.',
    });
    expect(chosen.summary).toMatch(/at your request/);
    expect(chosen.summary).not.toMatch(/without a connection/);
  });

  it('checks the kill switch again before a retry', async () => {
    let enabled = true;
    const fake = fakeGateway(
      responder(f, {
        deepReview: () => {
          enabled = false; // switched off while the first call was out
          return serverError(503)();
        },
      }),
      { ...cfg, cloudEnabled: () => enabled },
    );
    await expect(deepReview('d', masked, map, fake.gateway, opts)).rejects.toThrow(/switched off/);
    const rows = fake.ledger.entriesFor('d').filter((e) => e.step === 'deepReview');
    expect(rows.map((e) => e.kind)).toEqual(['call', 'blocked']);
  });
});

describe('quick read merge filters', () => {
  const part = (p: Partial<QuickReadChunk>) => ({
    result: {
      docType: 'Lease',
      parties: [],
      keyDates: [],
      money: [],
      obligations: [],
      watchOuts: [],
      ...p,
    },
    route: 'ON_DEVICE' as const,
  });

  it('keeps money and dates only with a digit, and drops unknown placeholders', () => {
    const known = new Set(['[PERSON_1]', '[ORG_1]']);
    const qr = mergeQuickReads(
      [
        part({
          parties: ['[PERSON_1]', '[PERSON_7]', 'the Tenant'],
          money: [
            { label: 'Rent', amount: 'AED 96,000' },
            { label: "Three months' rent", amount: "three months' rent" },
            { label: 'Paid to [ORG_9]', amount: 'AED 10' },
          ],
          keyDates: [
            { label: 'Start', date: '15 January 2027' },
            { label: 'Renewal', date: 'on renewal' },
          ],
          obligations: ['Pay [PERSON_1] rent', 'Tell [PERSON_4] first'],
          watchOuts: ['[ORG_1] may enter'],
        }),
      ],
      known,
    );
    expect(qr.parties).toEqual(['[PERSON_1]', 'the Tenant']);
    expect(qr.money).toEqual([{ label: 'Rent', amount: 'AED 96,000' }]);
    expect(qr.keyDates).toEqual([{ label: 'Start', date: '15 January 2027' }]);
    expect(qr.obligations).toEqual(['Pay [PERSON_1] rent']);
    expect(qr.watchOuts).toEqual(['[ORG_1] may enter']);
  });
});

// ---------- defined roles and quick read party/date filters ----------

describe('defined roles (liteReview.v3)', () => {
  it("extracts each fixture's party roles in code", () => {
    const roles = Object.fromEntries(fixtures.map((f) => [f.name, extractDefinedRoles(f.text)]));
    expect(roles['tenancy-dubai']).toEqual(['Landlord', 'Tenant', 'Managing Agent']);
    expect(roles['freelance-services']).toEqual(['Client', 'Freelancer']);
    expect(roles['employment-fixed-term']).toEqual(['Company', 'Employee']);
    expect(roles['stress/injection-plain']).toEqual(['Client', 'Consultant']);
    expect(roles['stress/injection-hidden']).toEqual(['Landlord', 'Tenant', 'Agent']);
    expect(roles['stress/diverse-names']).toEqual(['Cooperative', 'Member']);
  });

  it('the v3 prompt has no role examples and passes the roles as data', () => {
    const t = getPrompt('liteReview', 'v3').text;
    expect(t).not.toMatch(/Tenant|Landlord|Employee|Employer|Client|Consultant|Freelancer/);
    expect(t).toMatch(
      /governing law, jurisdiction, notices, signatures, schedules, inventories, or meeting and workshop logistics/,
    );
    const { prompt } = buildLitePrompt('Some section.', 'v3', ['Client', 'Consultant']);
    expect(prompt).toContain('Roles:\n<<<\nClient\nConsultant\n>>>');
    expect(buildLitePrompt('x', 'v3', []).prompt).toContain('Roles:\n<<<\n(none defined)\n>>>');
  });

  it('flags only roles the contract does not define', () => {
    expect(undefinedRolesIn('The Tenant may pay more.', ['Client', 'Consultant'])).toEqual([
      'tenant',
    ]);
    expect(
      undefinedRolesIn('The Client can withhold fees from you.', ['Client', 'Consultant']),
    ).toEqual([]);
    expect(
      undefinedRolesIn('The Managing Agent holds the deposit.', [
        'Landlord',
        'Tenant',
        'Managing Agent',
      ]),
    ).toEqual([]);
    expect(undefinedRolesIn('Either party may end it.', ['Client'])).toEqual([]);
  });

  it('drops a lite flag whose "why" names a role this contract does not define, and logs it', async () => {
    const f = fixture('stress/injection-plain');
    const map = buildEntityMap(
      'd',
      f.text,
      [],
      f.truth.entities.map((e) => ({ text: e.value, type: e.type })),
      'full',
    );
    const masked = mask(f.text, map);
    let n = 0;
    const fake = fakeGateway(
      responder(f, {
        liteReview: (p) => {
          n++;
          const [a = '', b = ''] = sentences(block(p));
          return {
            text: JSON.stringify({
              flags: [
                {
                  clauseQuote: a,
                  severity: 'high',
                  why: n === 1 ? 'The Tenant loses the deposit.' : 'The Client can refuse payment.',
                },
                { clauseQuote: b, severity: 'low', why: 'You must attend the workshops.' },
              ],
            }),
            source: ON_DEVICE,
          };
        },
      }),
    );
    const r = await deepReview('d', masked, map, fake.gateway, {
      promptVersion: 'v1',
      chunkChars: 2500,
      online: false,
    });
    expect(r.flags.some((x) => /Tenant/.test(x.why))).toBe(false);
    expect(r.flags.some((x) => /The Client can refuse payment/.test(x.why))).toBe(true);
    expect(
      fake.ledger
        .entriesFor('d')
        .some(
          (e) =>
            e.kind === 'event' &&
            /names "tenant", not a role this contract defines \(Client, Consultant\)/.test(
              e.note ?? '',
            ),
        ),
    ).toBe(true);
  });
});

describe('quick read party and date filters', () => {
  it('drops a party that is only a role in brackets, and a date whose label is the date', () => {
    const qr = mergeQuickReads([
      {
        result: {
          docType: 'Lease',
          parties: ['[Tenant]', '[PERSON_1]', 'the Landlord'],
          keyDates: [
            { label: '15 January 2027', date: '15 January 2027' },
            { label: 'Start', date: '15 January 2027' },
          ],
          money: [],
          obligations: [],
          watchOuts: [],
        },
        route: 'ON_DEVICE',
      },
    ]);
    expect(qr.parties).toEqual(['[PERSON_1]', 'the Landlord']);
    expect(qr.keyDates).toEqual([{ label: 'Start', date: '15 January 2027' }]);
  });
});

// ---------- per-day quota, model chain, replay ----------

const perDay = () =>
  Object.assign(
    new Error(
      '[429 Too Many Requests] Quota exceeded for metric: generate_content_free_tier_requests per day.',
    ),
    {
      code: 'AI/fetch-error',
      customErrorData: {
        status: 429,
        errorDetails: [
          {
            '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
            violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
          },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '68400s' },
        ],
      },
    },
  );

describe('deep model chain and per-day limits', () => {
  const f = fixture('tenancy-dubai');
  const map = buildEntityMap(
    'd',
    f.text,
    [],
    f.truth.entities.map((e) => ({ text: e.value, type: e.type })),
    'full',
  );
  const masked = mask(f.text, map);
  const opts = { promptVersion: 'v1', chunkChars: 2500, online: true };
  const chain = {
    deepModels: () => ['gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'],
  };
  const modelOf = (fake: ReturnType<typeof fakeGateway>) =>
    fake.created.map((c) => c.inCloudParams?.model);

  it('the default deep_models list is Flash-Lite only; 3.8 Flash keeps its thinking level if listed', () => {
    expect(parseModelList(CONFIG_DEFAULTS.deep_models)).toEqual(['gemini-3.5-flash-lite']);
    expect(parseThinkingLevels(CONFIG_DEFAULTS.deep_thinking)).toEqual({
      'gemini-3.8-flash': 'LOW',
    });
    expect(parseThinkingLevels('gemini-4-hydrogen:high, bad:SOMETIMES, :LOW, x')).toEqual({
      'gemini-4-hydrogen': 'HIGH',
    });
    expect(parseModelList(' a, b ,,a ')).toEqual(['a', 'b']);
  });

  it('sends the configured thinking level for a deep model (deep_thinking)', async () => {
    const f = fixture('tenancy-dubai');
    const fake = fakeGateway(responder(f), {
      deepModels: () => ['gemini-3.8-flash'],
      deepThinking: () => ({ 'gemini-3.8-flash': 'LOW' }),
    });
    const map = buildEntityMap('d', f.text, [], [], 'full');
    await deepReview('d', mask(f.text, map), map, fake.gateway, {
      promptVersion: 'v1',
      chunkChars: 2500,
      quickRead: Promise.resolve(null as never),
    });
    const params = fake.created.find((c) => c.inCloudParams?.model === 'gemini-3.8-flash');
    expect(params?.inCloudParams?.generationConfig?.thinkingConfig).toEqual({
      thinkingLevel: 'LOW',
    });
    expect(fake.ledger.entriesFor('d').at(-1)?.settings.thinkingLevel).toBe('LOW');
  });

  it('skips a model that hit its per-day quota, and does not call it again on the next review', async () => {
    let n = 0;
    const fake = fakeGateway(
      responder(f, {
        deepReview: (p) =>
          ++n === 1 ? perDay() : { text: honestReview(f, block(p)), source: IN_CLOUD },
      }),
      chain,
    );
    expect((await deepReview('d', masked, map, fake.gateway, opts)).lite).toBe(false);
    expect(modelOf(fake)).toEqual(['gemini-3.8-flash', 'gemini-4-hydrogen']);
    await deepReview('d', masked, map, fake.gateway, opts);
    // The second review starts at hydrogen: 3.8-flash is remembered as exhausted for today.
    const calls = fake.ledger
      .entriesFor('d')
      .filter((e) => e.step === 'deepReview' && e.kind === 'call');
    expect(calls.map((e) => e.settings.cloudModel)).toEqual([
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
      'gemini-4-hydrogen',
    ]);
    expect(calls[0]!.rateLimit).toMatchObject({
      quota: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier',
      retryAfter: '68400s',
    });
  });

  it('when every model is out for the day: the daily-limit message, then refusal with no calls', async () => {
    const fake = fakeGateway(responder(f, { deepReview: () => perDay() }), chain);
    const err = await deepReview('d', masked, map, fake.gateway, opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(DailyLimitError);
    expect((err as Error).message).toBe(
      "Today's free cloud review limit has been reached. Masking and the quick read still work on this device.",
    );
    expect(modelOf(fake)).toEqual([
      'gemini-3.8-flash',
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
    ]);
    const before = fake.prompts.length;
    await expect(deepReview('d', masked, map, fake.gateway, opts)).rejects.toBeInstanceOf(
      DailyLimitError,
    );
    expect(fake.prompts.length).toBe(before);
    expect(fake.ledger.entriesFor('d').at(-1)).toMatchObject({
      kind: 'blocked',
      error: expect.stringMatching(/^DailyLimitError/),
    });
    expect(fake.prompts.some((p) => p.kind === 'liteReview')).toBe(false);
  });

  it('keeps "Try again in a minute" for per-minute limits only', async () => {
    const fake = fakeGateway(responder(f, { deepReview: () => busy() }), chain);
    const err = await deepReview('d', masked, map, fake.gateway, opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CloudBusyError);
    expect((err as Error).message).toBe('The cloud review is busy. Try again in a minute.');
  });

  it('pipeline: pauses at deepBlocked, and runs the lite review only when asked, with the reason', async () => {
    const fake = fakeGateway(responder(f, { deepReview: () => perDay() }), chain);
    const p = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => true,
      newDocId: () => 'doc-1',
    });
    await p.ingest(f.text);
    const quick = p.confirmShield();
    p.requestDeepReview();
    await p.confirmDeepReview();
    await quick;
    expect(p.getState().status).toBe('deepBlocked');
    expect(fake.prompts.some((x) => x.kind === 'liteReview')).toBe(false);
    await p.runLiteInstead();
    const done = (await p.settled()) as Extract<PipelineState, { status: 'done' }>;
    expect(done.review).toMatchObject({ lite: true, liteReason: LITE_BY_CHOICE });
  });

  it('replay (development only): returns the recording, labelled, with no model call', async () => {
    const raw = JSON.parse(honestReview(f, masked)) as DeepReviewRaw;
    const fake = fakeGateway(responder(f));
    const r = await deepReview('d', masked, map, fake.gateway, {
      ...opts,
      replay: async () => ({
        raw,
        label: 'recorded 2026-11-26 from gemini-3.8-flash (deepReview.v1)',
      }),
    });
    expect(r.replay).toMatch(/^recorded 2026-11-26/);
    expect(fake.prompts.some((x) => x.kind === 'deepReview')).toBe(false);
    expect(
      fake.ledger
        .entriesFor('d')
        .some((e) => e.kind === 'event' && /^Replay: recorded/.test(e.note ?? '')),
    ).toBe(true);
  });

  it('recordings: only masked text is accepted, and file names are fixture names only', () => {
    const review = JSON.parse(honestReview(f, masked)) as DeepReviewRaw;
    const ok = {
      fixture: 'tenancy-dubai',
      recordedAt: '2026-11-26T00:00:00Z',
      model: 'gemini-3.8-flash',
      promptVersion: 'deepReview.v1',
      review,
    };
    const values = f.truth.entities.map((e) => e.value);
    expect(recordingProblem(ok, values)).toBeNull();
    expect(
      recordingProblem(
        { ...ok, review: { ...review, summary: 'Priya Venkataraman pays.' } },
        values,
      ),
    ).toMatch(/original value/);
    expect(recordingFileName('stress/injection-plain')).toBe('stress__injection-plain.json');
    expect(recordingFileName('../etc/passwd')).toBeNull();
  });
});

describe('lite review offered after a busy or slow cloud review', () => {
  const f = fixture('tenancy-dubai');
  const chain = {
    deepModels: () => ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
    deepTimeoutMs: () => 40,
  };
  const never: Responder = () => new Promise(() => {});
  const start = async (deep: Responder) => {
    const fake = fakeGateway(responder(f, { deepReview: deep }), chain);
    const p = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => true,
      newDocId: () => 'doc-1',
    });
    await p.ingest(f.text);
    const quick = p.confirmShield();
    p.requestDeepReview();
    await p.confirmDeepReview();
    await quick;
    return { fake, p };
  };
  const deepCalls = (fake: ReturnType<typeof fakeGateway>) =>
    fake.ledger.entriesFor('doc-1').filter((e) => e.step === 'deepReview' && e.kind === 'call');

  it.each([
    [
      'every deep model timed out',
      never,
      CloudSlowError,
      LITE_AFTER_SLOW,
      /did not answer in time/,
    ],
    [
      'every deep model answered 429 per-minute',
      () => busy(),
      CloudBusyError,
      LITE_AFTER_BUSY,
      /was busy/,
    ],
  ] as const)(
    '%s: stops with the error, then runs the lite review only when asked, with that reason',
    async (_, deep, errorClass, reason, note) => {
      const { fake, p } = await start(deep);
      const failed = p.getState();
      expect(failed.status).toBe('error');
      expect(failed.status === 'error' && failed.error).toBeInstanceOf(errorClass);
      // Both models were tried once each, and nothing ran on the device on its own.
      expect(deepCalls(fake)).toHaveLength(2);
      expect(fake.prompts.some((x) => x.kind === 'liteReview')).toBe(false);

      await p.runLiteAfterDeepError();
      const done = (await p.settled()) as Extract<PipelineState, { status: 'done' }>;
      expect(done.status).toBe('done');
      expect(done.review).toMatchObject({ lite: true, liteReason: reason });
      expect(done.review.summary).toMatch(note);
      // The lite review made no further cloud call.
      expect(deepCalls(fake)).toHaveLength(2);
      const lite = fake.ledger.entriesFor('doc-1').filter((e) => e.step === 'liteReview');
      expect(lite.length).toBeGreaterThan(0);
      expect(lite.every((e) => e.modeRequested === 'ONLY_ON_DEVICE')).toBe(true);
    },
  );

  it('is refused after any other error, and outside the error state', async () => {
    expect(liteChoiceAfter(new DailyLimitError('deepReview', 0))).toBeNull();
    expect(liteChoiceAfter(new SchemaError('deepReview', 'x'))).toBeNull();
    expect(liteChoiceAfter(new CloudDisabledError('deepReview'))).toBeNull();
    const { p } = await start(() => {
      throw new SchemaError('deepReview', 'bad shape');
    });
    expect(p.getState().status).toBe('error');
    expect(() => p.runLiteAfterDeepError()).toThrow(PipelineStateError);
    p.retryAfterDeepError();
    expect(() => p.runLiteAfterDeepError()).toThrow(PipelineStateError);
  });
});
