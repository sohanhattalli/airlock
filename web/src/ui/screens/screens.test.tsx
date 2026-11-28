// The product screens against the real pipeline and gateway, with a scripted model (jsdom).
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../../App';
import { LITE_AFTER_BUSY, LITE_AFTER_SLOW, type PipelineState } from '../../core/pipeline';
import { buildReceipt } from '../../core/receipt';
import { fakeGateway, IN_CLOUD, ON_DEVICE, type Responder } from '../../core/testing/fakeGateway';
import { loadFixtures } from '../../core/testing/fixtures';
import { detailsKeptOnDevice } from '../../core/shieldView';
import { REVIEW_FIELDS, type CloudStore } from '../../core/cloudStore';
import { createLocalStore, type LocalStore } from '../../core/localStore';
import { memoryCloudStore } from '../../core/testing/memoryCloudStore';
import { archiveOver, memoryIdentity, type Identity } from '../session/archive';
import { CLOUD_OFF } from '../session/errors';
import { provideAppServicesForTests, type AppServices } from '../session/services';
import { getSaveState, getSession, resetSessions, startSession } from '../session/store';
import { NAMES_ELSEWHERE } from './ReviewScreen';

const f = loadFixtures().find((x) => x.name === 'tenancy-dubai')!;
const block = (p: string) => /<<<\n([\s\S]*?)\n>>>/.exec(p)?.[1] ?? '';
const MISSED = 'Omar Haddad'; // left out by the scripted model, so the safety net offers it

const QR = {
  docType: 'Tenancy agreement',
  parties: ['[PERSON_1]'],
  keyDates: [{ label: 'Start', date: '15 January 2027' }],
  money: [{ label: 'Rent', amount: 'AED 96,000' }],
  obligations: ['Pay the rent'],
  watchOuts: ['Short notice for the landlord'],
};
const REVIEW = JSON.stringify({
  summary: 'A one-year lease between [PERSON_1] and [PERSON_2].',
  flags: [],
  missingClauses: ['Deposit return'],
  negotiationPoints: ['Equal notice periods'],
});

const quota = (perDay: boolean) =>
  Object.assign(new Error('[429] Resource exhausted'), {
    customErrorData: {
      status: 429,
      errorDetails: perDay
        ? [
            {
              '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
              violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }],
            },
          ]
        : [],
    },
  });

function responder(deep: () => string | Error = () => REVIEW): Responder {
  return (prompt, kind) => {
    if (kind === 'mask') {
      const chunk = block(prompt);
      const entities = f.truth.entities
        .filter(
          (e) =>
            ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type) &&
            e.value !== MISSED &&
            chunk.includes(e.value),
        )
        .map((e) => ({ text: e.value, type: e.type }));
      return { text: JSON.stringify({ entities }), source: ON_DEVICE };
    }
    if (kind === 'nameCheck') return { text: '{"answer":"no"}', source: ON_DEVICE };
    if (kind === 'quickRead') return { text: JSON.stringify(QR), source: ON_DEVICE };
    if (kind === 'deepReview') {
      const r = deep();
      return r instanceof Error ? r : { text: r, source: IN_CLOUD };
    }
    if (kind === 'liteReview') return { text: '{"flags":[]}', source: ON_DEVICE };
    return new Error(`unexpected ${kind}`);
  };
}

interface Stores {
  local?: LocalStore;
  cloud?: CloudStore;
  identity?: Identity;
  cloudEnabled?: boolean;
  /** Deep review deadline per model, in milliseconds (the gateway's default otherwise). */
  deepTimeoutMs?: number;
}

const newLocal = () =>
  createLocalStore({ dbName: `screens-${crypto.randomUUID()}`, onUnavailable: () => {} });

function services(r: Responder, stores: Stores = {}): AppServices {
  const cloudEnabled = stores.cloudEnabled ?? true;
  const fake = fakeGateway(r, {
    deepModels: () => ['model-a', 'model-b'],
    cloudEnabled: () => cloudEnabled,
    ...(stores.deepTimeoutMs !== undefined
      ? { deepTimeoutMs: () => stores.deepTimeoutMs ?? 0 }
      : {}),
  });
  return {
    gateway: fake.gateway,
    ledger: fake.ledger,
    config: {
      chunkChars: () => 2500,
      maxDocChars: () => 60000,
      promptVersion: () => 'v1',
      maxChatTurns: () => 10,
      cloudEnabled: () => cloudEnabled,
    },
    online: () => true,
    local: stores.local ?? newLocal(),
    reviews: archiveOver(stores.cloud ?? memoryCloudStore(), stores.identity ?? memoryIdentity()),
    scripted: null,
  };
}

async function until(id: string, ok: (s: PipelineState) => boolean) {
  await waitFor(() => expect(ok(getSession(id)!.pipeline.getState())).toBe(true), {
    timeout: 5000,
  });
}

/** A masked sample, waiting on the Shield screen's review step. */
async function masked(r: Responder = responder(), stores: Stores = {}) {
  const id = startSession(services(r, stores), { text: f.text, title: 'Sample', source: 'sample' });
  await until(id, (s) => s.status === 'awaitingShieldReview');
  return { id, session: getSession(id)! };
}

const doc = (id: string) => {
  const s = getSession(id)!.pipeline.getState();
  if (!('doc' in s) || !s.doc) throw new Error('no document');
  return s.doc;
};

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

beforeAll(() => {
  // jsdom has no layout: give ranges a box so "Mask this" can position itself.
  Range.prototype.getBoundingClientRect ??= () => new DOMRect(10, 10, 40, 16);
});
afterEach(() => {
  resetSessions();
  provideAppServicesForTests(null);
});

describe('Shield screen', () => {
  it('unmasks a chip from its popover', async () => {
    const { id } = await masked();
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    const chip = (
      await screen.findAllByRole('button', { name: /hidden as PERSON_1\. Options/ })
    )[0]!;
    await user.click(chip);
    await user.click(await screen.findByRole('button', { name: 'Unmask' }));
    const person = doc(id).map.entities.find((e) => e.id === 'PERSON_1')!;
    expect(person.enabled).toBe(false);
    expect(doc(id).maskedText).toContain(person.value);
  });

  it('masks a selection with the type picked in the "Mask as" toolbar', async () => {
    const { id } = await masked();
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    const sheet = await screen.findByRole('region', { name: /masked$/ }, { timeout: 5000 });
    const node = [...sheet.querySelectorAll('span')]
      .map((s) => s.firstChild)
      .find((n): n is Text => n instanceof Text && n.data.includes('Premises described'))!;
    const at = node.data.indexOf('Premises');
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + 'Premises'.length);
    window.getSelection()!.removeAllRanges();
    window.getSelection()!.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    const bar = await screen.findByRole('toolbar', { name: 'Mask the selected text' });
    await user.click(within(bar).getByRole('button', { name: 'Choose another type' }));
    await user.click(within(bar).getByRole('button', { name: 'Address' }));
    const added = doc(id).map.entities.find((e) => e.value === 'Premises');
    expect(added).toMatchObject({ source: 'user', enabled: true, type: 'ADDRESS' });
    expect(doc(id).maskedText).not.toMatch(/\bPremises\b/);
  });

  it('masks or ignores a possible name in one click (Full shield)', async () => {
    const { id } = await masked();
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    expect(doc(id).map.shieldLevel).toBe('full');
    expect(doc(id).possibleNames.map((c) => c.text)).toContain(MISSED);
    // The on-device model said no, so it is shown, not masked.
    expect(doc(id).maskedText).toContain(MISSED);
    const list = await screen.findByRole('complementary', { name: 'Masking details' });
    const row = within(list).getByText(MISSED).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Ignore' }));
    expect(within(list).queryByText(MISSED)).toBeNull();
    expect(doc(id).map.entities.some((e) => e.value === MISSED)).toBe(false);
  });

  it('masks a possible name from the panel (Full shield)', async () => {
    const { id } = await masked();
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    const list = await screen.findByRole('complementary', { name: 'Masking details' });
    const row = within(list).getByText(MISSED).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Mask' }));
    expect(doc(id).map.entities.find((e) => e.value === MISSED)).toMatchObject({ type: 'PERSON' });
    expect(doc(id).possibleNames.some((c) => c.text === MISSED)).toBe(false);
  });

  it('shows the same details-kept count as the receipt function', async () => {
    const { id } = await masked();
    renderAt(`/shield/${id}`);
    const panel = await screen.findByRole('complementary', { name: 'Masking details' });
    const n = detailsKeptOnDevice(doc(id).map);
    expect(
      within(panel).getByText(
        (_, el) =>
          el?.tagName === 'P' && el.textContent === `${n} details will stay on this device`,
      ),
    ).toBeInTheDocument();
  });

  it('switches a whole type on: "Mask dates"', async () => {
    const { id } = await masked();
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    const before = doc(id).map.entities.filter((e) => e.enabled).length;
    const dates = doc(id).map.entities.filter((e) => e.type === 'DATE').length;
    expect(dates).toBeGreaterThan(0);
    await user.click(await screen.findByRole('switch', { name: 'Mask dates' }));
    expect(
      doc(id)
        .map.entities.filter((e) => e.type === 'DATE')
        .every((e) => e.enabled),
    ).toBe(true);
    expect(doc(id).map.entities.filter((e) => e.enabled).length).toBe(before + dates);
  });
});

describe('Shield screen after the review has started', () => {
  it('says the masking is locked and offers Start over', async () => {
    const { id, session } = await masked();
    void session.pipeline.confirmShield();
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Masking confirmed' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Masking is locked because the review has started\. Start over to change it\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /hidden as PERSON_1\. Options/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Start over' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Check the masking' }),
    ).toBeInTheDocument();
  });
});

/** Confirms the masking and waits until the quick read is complete. */
async function confirmed(r?: Responder, stores: Stores = {}) {
  const m = await masked(r, stores);
  void m.session.pipeline.confirmShield();
  await until(m.id, (s) => s.status === 'quickReadDone');
  return m;
}

describe('Results screen', () => {
  it('shows in the airlock dialog exactly the text the ledger records as sent', async () => {
    const { id, session } = await confirmed();
    const user = userEvent.setup();
    renderAt(`/review/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Run deep review' }));
    const state = session.pipeline.getState();
    expect(state.status).toBe('awaitingDeepConfirm');
    const dialog = await screen.findByRole('dialog');
    const shown = [...dialog.querySelectorAll('[data-part-text]')]
      .map((n) => n.textContent)
      .join('');
    expect(state.status === 'awaitingDeepConfirm' && shown).toBe(
      state.status === 'awaitingDeepConfirm' ? state.toSend.prompt : null,
    );
    await user.click(within(dialog).getByRole('button', { name: 'Send masked text' }));
    await until(id, (s) => s.status === 'done');
    const sent = session.services.ledger
      .entriesFor(id)
      .filter((e) => e.step === 'deepReview' && e.kind === 'call' && e.routeUsed === 'IN_CLOUD');
    expect(sent.map((e) => e.payload)).toEqual([shown]);
  });

  it('shows the busy state with a countdown when the cloud is rate limited', async () => {
    const { id } = await confirmed(responder(() => quota(false)));
    const user = userEvent.setup();
    renderAt(`/review/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Run deep review' }));
    await user.click(await screen.findByRole('button', { name: 'Send masked text' }));
    expect(await screen.findByText('The cloud model is busy')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try again in \d+ s/ })).toBeDisabled();
  });

  it('offers the lite review when every cloud model is busy, and runs it only when asked', async () => {
    const { id, session } = await confirmed(responder(() => quota(false)));
    const user = userEvent.setup();
    renderAt(`/review/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Run deep review' }));
    await user.click(await screen.findByRole('button', { name: 'Send masked text' }));
    expect(await screen.findByText('The cloud model is busy')).toBeInTheDocument();
    expect(session.pipeline.getState().status).toBe('error');
    await user.click(screen.getByRole('button', { name: 'Run the lite review on this device' }));
    await until(id, (s) => s.status === 'done');
    const s = session.pipeline.getState();
    expect(s.status === 'done' && s.review).toMatchObject({
      lite: true,
      liteReason: LITE_AFTER_BUSY,
    });
    expect(
      await screen.findByText((t) => t.startsWith(LITE_AFTER_BUSY), { selector: 'p' }),
    ).toBeInTheDocument();
  });

  it('offers the lite review when every cloud model is too slow', async () => {
    const base = responder();
    const slow: Responder = (prompt, kind) =>
      kind === 'deepReview' ? new Promise(() => {}) : base(prompt, kind);
    const { id, session } = await confirmed(slow, { deepTimeoutMs: 20 });
    const user = userEvent.setup();
    renderAt(`/review/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Run deep review' }));
    await user.click(await screen.findByRole('button', { name: 'Send masked text' }));
    expect(await screen.findByText('The cloud review is slow right now')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run the lite review on this device' }));
    await until(id, (s) => s.status === 'done');
    const s = session.pipeline.getState();
    expect(s.status === 'done' && s.review).toMatchObject({
      lite: true,
      liteReason: LITE_AFTER_SLOW,
    });
  });

  it('offers the lite review when today’s cloud limit is reached', async () => {
    const { id, session } = await confirmed(responder(() => quota(true)));
    const user = userEvent.setup();
    renderAt(`/review/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Run deep review' }));
    await user.click(await screen.findByRole('button', { name: 'Send masked text' }));
    expect(
      await screen.findByText('Today’s free cloud review limit has been reached'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Run the lite review on this device' }));
    await until(id, (s) => s.status === 'done');
    const s = session.pipeline.getState();
    expect(s.status === 'done' && s.review.lite).toBe(true);
    expect(await screen.findByText('Lite review on this device')).toBeInTheDocument();
  });

  it('puts the ledger’s numbers in the privacy receipt', async () => {
    const { id, session } = await confirmed();
    session.pipeline.requestDeepReview();
    await session.pipeline.confirmDeepReview();
    const user = userEvent.setup();
    renderAt(`/review/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Privacy receipt' }));
    const drawer = await screen.findByRole('dialog', { name: 'Privacy receipt' });
    const d = doc(id);
    const r = buildReceipt(d.docId, d.originalText, d.map, session.services.ledger.entriesFor(id));
    const value = (label: string) =>
      Number(within(drawer).getByText(label).nextElementSibling?.getAttribute('data-value'));
    expect(value('Details kept on this device')).toBe(detailsKeptOnDevice(d.map));
    expect(detailsKeptOnDevice(d.map)).toBe(
      Object.values(r.withheldByType).reduce((a, n) => a + (n ?? 0), 0),
    );
    expect(value('Contract characters sent, masked')).toBe(r.contractCharsSent);
    expect(value('Instruction characters sent')).toBe(r.instructionCharsSent);
    expect(r.contractCharsSent).toBeGreaterThan(0);
    expect(within(drawer).getByText('Full shield')).toBeInTheDocument();
  });
});

/** A finished review saved to the given stores; returns what the tests need. */
async function finished(stores: Required<Pick<Stores, 'local' | 'cloud' | 'identity'>>) {
  const m = await confirmed(responder(), stores);
  m.session.pipeline.requestDeepReview();
  await m.session.pipeline.confirmDeepReview();
  await waitFor(() => expect(getSaveState(m.id)?.status).toBe('saved'));
  const d = doc(m.id);
  const person = d.map.entities.find((e) => e.type === 'PERSON' && e.enabled)!;
  return { ...m, d, person, calls: m.session.services.ledger.entriesFor(m.id).length };
}

describe('Saved reviews', () => {
  it('saves only the listed fields, masked, and keeps the raw text on this device', async () => {
    const stores = { local: newLocal(), cloud: memoryCloudStore(), identity: memoryIdentity() };
    const { id, d } = await finished(stores);
    const stored = (await stores.cloud.getReview(await stores.identity.uid(), id))!;
    expect(
      Object.keys(stored)
        .filter((k) => k !== 'id')
        .sort(),
    ).toEqual([...REVIEW_FIELDS].sort());
    const json = JSON.stringify(stored);
    for (const e of d.map.entities.filter((x) => x.enabled)) expect(json).not.toContain(e.value);
    expect(stored.title).toMatch(/^Tenancy agreement · \d{1,2} [A-Z][a-z]{2} \d{4}$/);
    expect(stored.promptVersion).toMatch(/mask\.v\d/);
    expect((await stores.local.documents.load(id))?.rawText).toBe(d.originalText);
    expect((await stores.local.entityMaps.load(id))?.map).toEqual(d.map);
  });

  it('reopens on this device with real names and calls no model', async () => {
    const stores = { local: newLocal(), cloud: memoryCloudStore(), identity: memoryIdentity() };
    const { id, session, person, calls } = await finished(stores);
    resetSessions();
    provideAppServicesForTests(session.services);
    renderAt(`/review/${id}`);
    expect(await screen.findByText('Tenancy agreement · ', { exact: false })).toBeInTheDocument();
    await waitFor(() => expect(document.body.textContent).toContain(person.value));
    expect(screen.queryByText(NAMES_ELSEWHERE)).toBeNull();
    expect(session.services.ledger.entriesFor(id)).toHaveLength(calls);
  });

  it('shows placeholders and the quiet banner where the entity map is not stored', async () => {
    const identity = memoryIdentity();
    const cloud = memoryCloudStore();
    const { id, person } = await finished({ local: newLocal(), cloud, identity });
    const elsewhere = services(responder(), { local: newLocal(), cloud, identity });
    resetSessions();
    provideAppServicesForTests(elsewhere);
    renderAt(`/review/${id}`);
    expect(await screen.findByText(NAMES_ELSEWHERE)).toBeInTheDocument();
    expect(document.body.textContent).toContain('[PERSON_1]');
    expect(document.body.textContent).not.toContain(person.value);
    expect(screen.queryByText('Ask about this contract')).toBeNull();
    expect(elsewhere.ledger.entriesFor(id)).toHaveLength(0);
  });

  it('lists saved reviews in History and "Delete everything" wipes both stores and the identity', async () => {
    const stores = { local: newLocal(), cloud: memoryCloudStore(), identity: memoryIdentity() };
    const { session } = await finished(stores);
    const before = await stores.identity.uid();
    resetSessions();
    provideAppServicesForTests(session.services);
    const user = userEvent.setup();
    renderAt('/history');
    expect(await screen.findByText('Tenancy agreement')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete everything' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'delete');
    await user.click(within(dialog).getByRole('button', { name: 'Delete everything' }));
    await waitFor(() => expect(stores.cloud.docs.size).toBe(0));
    expect(await stores.local.documents.list()).toEqual([]);
    expect(await stores.local.entityMaps.list()).toEqual([]);
    expect(await stores.local.ledgers.list()).toEqual([]);
    await waitFor(async () => expect(await stores.identity.uid()).not.toBe(before));
    expect(await screen.findByText('No reviews yet')).toBeInTheDocument();
  });

  it('switches off the deep review and chat when cloud_enabled is false', async () => {
    const { id } = await confirmed(responder(), { cloudEnabled: false });
    renderAt(`/review/${id}`);
    expect(await screen.findByText(CLOUD_OFF)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run deep review' })).toBeNull();
    // The quick read still ran, on the device only.
    const qr = getSession(id)!
      .services.ledger.entriesFor(id)
      .filter((e) => e.step === 'quickRead');
    expect(qr.length).toBeGreaterThan(0);
    expect(qr.every((e) => e.modeRequested === 'ONLY_ON_DEVICE')).toBe(true);
  });
});

describe('Storage notice', () => {
  it('says so clearly when this browser blocks on-device storage', async () => {
    const { StorageNotice } = await import('../shell/StorageNotice');
    const { LOCAL_STORE_UNAVAILABLE_MESSAGE } = await import('../../core/localStore');
    const open = globalThis.indexedDB.open;
    globalThis.indexedDB.open = () => {
      throw new DOMException('blocked', 'SecurityError');
    };
    try {
      const store = newLocal();
      render(<StorageNotice store={store} />);
      expect(await screen.findByText(LOCAL_STORE_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
      expect(store.status()).toBe('unavailable');
    } finally {
      globalThis.indexedDB.open = open;
    }
  });
});

describe('Chat errors', () => {
  it('shows a Retry button after a failed question, and the failure uses no turn', async () => {
    let fail = true;
    const r = responder();
    const custom: Responder = (p, kind) =>
      kind === 'chat'
        ? fail
          ? new Error('[400] bad request')
          : { text: 'You can leave with two months notice.', source: IN_CLOUD }
        : r(p, kind);
    const { id, session } = await confirmed(custom);
    session.pipeline.requestDeepReview();
    await session.pipeline.confirmDeepReview();
    const user = userEvent.setup();
    renderAt(`/review/${id}`);
    await user.type(await screen.findByLabelText('Your question'), 'Can I leave early?');
    await user.click(screen.getByRole('button', { name: 'Send question' }));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    expect(screen.getByText(/10 of 10 questions left/)).toBeInTheDocument();
    fail = false;
    await user.click(retry);
    expect(await screen.findByText('You can leave with two months notice.')).toBeInTheDocument();
    expect(screen.getByText(/9 of 10 questions left/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});

describe('Copying masked text', () => {
  it('gives placeholders such as [PERSON_1], never the screen reader text', async () => {
    const { id } = await masked();
    renderAt(`/shield/${id}`);
    await screen.findAllByRole('button', { name: /hidden as PERSON_1\. Options/ });
    await waitFor(() => expect(document.body.textContent).toContain('[PERSON_1]'), {
      timeout: 3000,
    });
    expect(document.body.textContent).not.toMatch(/hidden as/);
  });
});

describe('Basic shield name check', () => {
  // No on-device model: masking and name checks are refused, so only the detectors run.
  const noNano = (): Responder => {
    const r = responder();
    return (p, kind) =>
      kind === 'mask' || kind === 'nameCheck' || kind === 'liteReview'
        ? Object.assign(
            new Error('Inference mode is ONLY_ON_DEVICE, but an on-device model is not available.'),
            {
              code: 'AI/unsupported',
            },
          )
        : kind === 'quickRead'
          ? { text: JSON.stringify(QR), source: IN_CLOUD }
          : r(p, kind);
  };

  async function basicWithVisibleName() {
    const { id } = await masked(noNano());
    expect(doc(id).map.shieldLevel).toBe('basic');
    // Possible names are masked by default; the person unmasks one.
    expect(doc(id).maskedText).not.toContain(MISSED);
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    const panel = await screen.findByRole('complementary', { name: 'Masking details' });
    const list = within(panel).getByRole('region', { name: /Possible names/ });
    await user.click(within(list).getByRole('button', { name: `Unmask ${MISSED}` }));
    await user.click(screen.getByRole('button', { name: 'Looks right, continue' }));
    const dialog = await screen.findByRole('dialog', { name: /look like names/ });
    expect(within(dialog).getByText(MISSED)).toBeInTheDocument();
    // Nothing has gone anywhere yet.
    expect(getSession(id)!.pipeline.getState().status).toBe('awaitingShieldReview');
    return { id, user, dialog };
  }

  it('masks possible names by default and unmasks one in one click (Basic shield)', async () => {
    const { id } = await masked(noNano());
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    expect(doc(id).maskedText).not.toContain(MISSED);
    expect(doc(id).map.entities.find((e) => e.value === MISSED)).toMatchObject({
      enabled: true,
      suspected: true,
    });
    const panel = await screen.findByRole('complementary', { name: 'Masking details' });
    const list = within(panel).getByRole('region', { name: /Possible names/ });
    await user.click(within(list).getByRole('button', { name: `Unmask ${MISSED}` }));
    expect(doc(id).maskedText).toContain(MISSED);
    // Still listed, so it can be masked again.
    await user.click(within(list).getByRole('button', { name: `Mask ${MISSED}` }));
    expect(doc(id).maskedText).not.toContain(MISSED);
  });

  it('asks before continuing, with "Mask these" as the default', async () => {
    const { id, user, dialog } = await basicWithVisibleName();
    const mask = within(dialog).getByRole('button', { name: 'Mask these' });
    expect(mask).toHaveFocus();
    await user.click(mask);
    expect(doc(id).maskedText).not.toContain(MISSED);
    expect(await screen.findByText('Your review')).toBeInTheDocument();
  });

  it('sends a visible name only after an explicit "Send anyway", and records the choice', async () => {
    const { id, user, dialog } = await basicWithVisibleName();
    await user.click(within(dialog).getByRole('button', { name: 'Send anyway' }));
    expect(doc(id).maskedText).toContain(MISSED);
    expect(await screen.findByText('Your review')).toBeInTheDocument();
    const notes = getSession(id)!
      .services.ledger.entriesFor(id)
      .map((e) => e.note ?? '');
    expect(notes.some((n) => /chose "Send anyway" for 1 name-like value/.test(n))).toBe(true);
    // The ledger note holds a count, never the name.
    expect(notes.join(' ')).not.toContain(MISSED);
    // The receipt no longer calls the sent contract text simply "masked".
    await until(id, (st) => st.status === 'quickReadDone');
    await user.click(screen.getByRole('button', { name: 'Privacy receipt' }));
    const drawer = await screen.findByRole('dialog', { name: 'Privacy receipt' });
    expect(
      within(drawer).getByText('Contract characters sent, masked, except 1 item you chose to send'),
    ).toBeInTheDocument();
  });

  it('does not ask in a Full shield', async () => {
    const { id } = await masked();
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    await user.click(await screen.findByRole('button', { name: 'Looks right, continue' }));
    expect(await screen.findByText('Your review')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /look like names/ })).toBeNull();
  });

  it('checks chat questions for unmasked names before sending', async () => {
    const r = noNano();
    let chats = 0;
    const counted: Responder = (p, kind) => {
      if (kind === 'chat') {
        chats++;
        return { text: 'They may leave early with notice.', source: IN_CLOUD };
      }
      return r(p, kind);
    };
    const { id, session } = await masked(counted);
    void session.pipeline.confirmShield();
    await until(id, (s) => s.status === 'quickReadDone');
    session.pipeline.requestDeepReview();
    await session.pipeline.confirmDeepReview();
    const user = userEvent.setup();
    renderAt(`/review/${id}`);
    await user.type(await screen.findByLabelText('Your question'), 'what if Priya Raman leaves?');
    await user.click(screen.getByRole('button', { name: 'Send question' }));
    const alert = await screen.findByText(/These look like names and are not masked: Priya Raman/);
    expect(chats).toBe(0);
    expect(screen.getByRole('button', { name: 'Edit question' })).toHaveFocus();
    await user.click(
      within(alert.closest('[role="alert"]') as HTMLElement).getByRole('button', {
        name: 'Send anyway',
      }),
    );
    expect(await screen.findByText('They may leave early with notice.')).toBeInTheDocument();
    expect(chats).toBe(1);
  });
});
