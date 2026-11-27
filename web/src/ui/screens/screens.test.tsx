// The product screens against the real pipeline and gateway, with a scripted model (jsdom).
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../../App';
import type { PipelineState } from '../../core/pipeline';
import { buildReceipt } from '../../core/receipt';
import { fakeGateway, IN_CLOUD, ON_DEVICE, type Responder } from '../../core/testing/fakeGateway';
import { loadFixtures } from '../../core/testing/fixtures';
import { detailsKeptOnDevice } from '../../core/shieldView';
import type { AppServices } from '../session/services';
import { getSession, resetSessions, startSession } from '../session/store';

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

function services(r: Responder): AppServices {
  const fake = fakeGateway(r, { deepModels: () => ['model-a', 'model-b'] });
  return {
    gateway: fake.gateway,
    ledger: fake.ledger,
    config: {
      chunkChars: () => 2500,
      maxDocChars: () => 60000,
      promptVersion: () => 'v1',
      maxChatTurns: () => 10,
      cloudEnabled: () => true,
    },
    online: () => true,
    scripted: null,
  };
}

async function until(id: string, ok: (s: PipelineState) => boolean) {
  await waitFor(() => expect(ok(getSession(id)!.pipeline.getState())).toBe(true), {
    timeout: 5000,
  });
}

/** A masked sample, waiting on the Shield screen's review step. */
async function masked(r: Responder = responder()) {
  const id = startSession(services(r), { text: f.text, title: 'Sample', source: 'sample' });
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
afterEach(() => resetSessions());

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

  it('masks or ignores a possible name in one click', async () => {
    const { id } = await masked();
    const user = userEvent.setup();
    renderAt(`/shield/${id}`);
    expect(doc(id).possibleNames.map((c) => c.text)).toContain(MISSED);
    const list = await screen.findByRole('complementary', { name: 'Masking details' });
    const row = within(list).getByText(MISSED).closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Ignore' }));
    expect(within(list).queryByText(MISSED)).toBeNull();
    expect(doc(id).map.entities.some((e) => e.value === MISSED)).toBe(false);
  });

  it('masks a possible name from the panel', async () => {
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
async function confirmed(r?: Responder) {
  const m = await masked(r);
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
