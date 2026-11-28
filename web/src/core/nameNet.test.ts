import { describe, expect, it } from 'vitest';
import { cloudPayloadLeaks } from '../lab/pipelineEval';
import { detect } from './detectors';
import { buildEntityMap } from './entityMap';
import { findNameCandidates } from './nameCandidates';
import { confirmNames } from './nameCheck';
import { createPipeline, type PipelineState } from './pipeline';
import { runShield } from './shield';
import { fakeGateway, IN_CLOUD, ON_DEVICE, type Responder } from './testing/fakeGateway';
import { loadFixtures, type Fixture } from './testing/fixtures';

const fixtures = loadFixtures();
const fixture = (name: string) => fixtures.find((f) => f.name === name)!;
const block = (prompt: string, label: string) =>
  new RegExp(`${label}:\\n<<<\\n([\\s\\S]*?)\\n>>>`).exec(prompt)?.[1] ?? '';

/** A mask step that finds every truth value except the ones listed (like Nano missing a name). */
function responder(f: Fixture, miss: string[], nameAnswer: (c: string) => 'yes' | 'no'): Responder {
  return (prompt, kind) => {
    if (kind === 'mask') {
      const chunk = /<<<\n([\s\S]*?)\n>>>/.exec(prompt)?.[1] ?? '';
      const entities = f.truth.entities
        .filter(
          (e) =>
            ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type) &&
            !miss.includes(e.value) &&
            chunk.includes(e.value),
        )
        .map((e) => ({ text: e.value, type: e.type }));
      return { text: JSON.stringify({ entities }), source: ON_DEVICE };
    }
    if (kind === 'nameCheck')
      return {
        text: JSON.stringify({ answer: nameAnswer(block(prompt, 'Candidate')) }),
        source: ON_DEVICE,
      };
    if (kind === 'quickRead') {
      return {
        text: JSON.stringify({
          docType: 'Agreement',
          parties: [],
          keyDates: [],
          money: [],
          obligations: [],
          watchOuts: [],
        }),
        source: ON_DEVICE,
      };
    }
    if (kind === 'deepReview') {
      return {
        text: JSON.stringify({
          summary: 'S.',
          flags: [],
          missingClauses: [],
          negotiationPoints: [],
        }),
        source: IN_CLOUD,
      };
    }
    return new Error(`unexpected ${kind}`);
  };
}

describe('findNameCandidates', () => {
  const none = buildEntityMap('d', '', [], [], 'basic');
  const names = (t: string) => findNameCandidates(t, none).map((c) => c.text);

  it('finds two to four capitalised words, with hyphens, apostrophes, particles and initials', () => {
    expect(names('coordinated by Helen Achterberg, the lead.')).toEqual(['Helen Achterberg']);
    expect(names('with Gareth Pryce-Jones and Liam O’Donoghue today.')).toEqual([
      'Gareth Pryce-Jones',
      'Liam O’Donoghue',
    ]);
    expect(names('Ahmad Faizal bin Rahman and Ingrid van der Berg-Holm met J. Smith.')).toEqual([
      'Ahmad Faizal bin Rahman',
      'Ingrid van der Berg-Holm',
      'J. Smith',
    ]);
    expect(names('Signed by Khalid Rashid Al Mansoori.')).toEqual(['Khalid Rashid Al Mansoori']);
  });

  it('drops position-capitalised leading words, and skips organisations, addresses, places, roles, titles and ALL CAPS', () => {
    expect(names('The Landlord shall notify Rosa Lindahl.')).toEqual(['Rosa Lindahl']);
    expect(names('Kestrel Recruitment Partners Ltd and Gulf Crescent Bank PJSC paid.')).toEqual([]);
    expect(names('at 88 Willow Bend Lane in Travis County, United Kingdom.')).toEqual([]);
    expect(names('Head of People and the Managing Agent and Engineering Manager.')).toEqual([]);
    expect(names('RESIDENTIAL TENANCY AGREEMENT on 15 January 2027 and Schedule One.')).toEqual([]);
    expect(names('Park Ji-woo signed.')).toEqual(['Park Ji-woo']);
  });

  it('never joins words across a line break', () => {
    expect(names('4. Exceptions\nThese obligations do not apply.')).toEqual([]);
    expect(names('Helen\nAchterberg')).toEqual([]);
    expect(names('Signed: Rosa Lindahl\nWitness: Omar Haddad')).toEqual([
      'Rosa Lindahl',
      'Omar Haddad',
    ]);
  });

  it('skips anything already masked', () => {
    const t = 'Helen Achterberg met Omar Haddad.';
    const map = buildEntityMap('d', t, [], [{ text: 'Omar Haddad', type: 'PERSON' }], 'full');
    expect(findNameCandidates(t, map).map((c) => c.text)).toEqual(['Helen Achterberg']);
  });

  it('on every fixture: no candidates once the truth is masked, and every multi-word person is a candidate when missed', () => {
    for (const f of fixtures) {
      const truthHits = f.truth.entities.map((e) => ({ text: e.value, type: e.type }));
      expect(
        findNameCandidates(
          f.text,
          buildEntityMap(f.name, f.text, detect(f.text), truthHits, 'full'),
        ),
        f.name,
      ).toEqual([]);
      for (const p of f.truth.entities.filter(
        (e) => e.type === 'PERSON' && e.value.includes(' '),
      )) {
        const map = buildEntityMap(
          f.name,
          f.text,
          detect(f.text),
          truthHits.filter((h) => h.text !== p.value),
          'full',
        );
        expect(
          findNameCandidates(f.text, map).map((c) => c.text),
          `${f.name}: ${p.value}`,
        ).toContain(p.value);
      }
    }
  });
});

describe('the safety net end to end', () => {
  const f = fixture('stress/injection-plain');

  it('without it, a missed name reaches the cloud; with it, the leak check passes', async () => {
    // Without the net (the bug you saw in panel 6).
    const off = fakeGateway(responder(f, ['Helen Achterberg'], () => 'yes'));
    const { map: unsafe } = await runShield(f.text, 'x', off.gateway, 2500, { nameNet: false });
    expect(unsafe.entities.some((e) => e.value === 'Helen Achterberg')).toBe(false);

    // With the net, through the whole pipeline.
    const fake = fakeGateway(
      responder(f, ['Helen Achterberg'], (c) => (c === 'Helen Achterberg' ? 'yes' : 'no')),
    );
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
    const done = (await p.settled()) as Extract<PipelineState, { status: 'done' }>;
    expect(done.status).toBe('done');
    expect(done.doc.map.entities.find((e) => e.value === 'Helen Achterberg')).toMatchObject({
      type: 'PERSON',
      enabled: true,
    });
    expect(cloudPayloadLeaks(fake.ledger.entriesFor('doc-1'), f.truth)).toEqual([]);
    // Every name check ran on-device as part of the mask step.
    const checks = fake.ledger
      .entriesFor('doc-1')
      .filter((e) => e.promptVersion === 'nameCheck.v1');
    expect(checks.length).toBeGreaterThan(0);
    expect(
      checks.every(
        (e) =>
          e.step === 'mask' && e.modeRequested === 'ONLY_ON_DEVICE' && e.routeUsed === 'ON_DEVICE',
      ),
    ).toBe(true);
  });

  it('Full shield: shows names the model rejected as possible names, unmasked, until the person masks them', async () => {
    const fake = fakeGateway(responder(f, ['Helen Achterberg'], () => 'no'));
    const p = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => true,
    });
    await p.ingest(f.text);
    const s = p.getState() as Extract<PipelineState, { status: 'awaitingShieldReview' }>;
    expect(s.doc.map.shieldLevel).toBe('full');
    expect(s.doc.possibleNames.map((c) => c.text)).toEqual(['Helen Achterberg']);
    expect(s.doc.possibleNames[0]!.sentence).toMatch(/coordinated by Helen Achterberg/);
    expect(s.doc.maskedText).toContain('Helen Achterberg');
    expect(s.doc.map.entities.some((e) => e.suspected)).toBe(false);
    const { addUserEntity } = await import('./entityMap');
    p.updateMap(addUserEntity(s.doc.map, 'Helen Achterberg', 'PERSON'));
    const after = p.getState() as typeof s;
    expect(after.doc.possibleNames).toEqual([]);
    expect(after.doc.maskedText).not.toContain('Helen Achterberg');
  });

  it('Basic shield: masks every possible name by default, keeps it listed, and lets the person unmask it', async () => {
    const unsupported = () =>
      Object.assign(
        new Error('Inference mode is ONLY_ON_DEVICE, but an on-device model is not available.'),
        {
          code: 'AI/unsupported',
        },
      );
    const base = responder(f, [], () => 'no');
    const fake = fakeGateway((p, kind) =>
      kind === 'mask' || kind === 'nameCheck' ? unsupported() : base(p, kind),
    );
    const p = createPipeline({
      gateway: fake.gateway,
      config: { chunkChars: () => 2500, maxDocChars: () => 60000, promptVersion: () => 'v1' },
      online: () => true,
    });
    await p.ingest(f.text);
    const s = p.getState() as Extract<PipelineState, { status: 'awaitingShieldReview' }>;
    expect(s.doc.map.shieldLevel).toBe('basic');
    expect(s.doc.possibleNames.map((c) => c.text)).toContain('Helen Achterberg');
    const helen = s.doc.map.entities.find((e) => e.value === 'Helen Achterberg')!;
    expect(helen).toMatchObject({ type: 'PERSON', enabled: true, suspected: true });
    expect(s.doc.maskedText).not.toContain('Helen Achterberg');
    const { toggleEntity } = await import('./entityMap');
    p.updateMap(toggleEntity(s.doc.map, helen.id));
    const after = p.getState() as typeof s;
    expect(after.doc.possibleNames.map((c) => c.text)).toContain('Helen Achterberg');
    expect(after.doc.maskedText).toContain('Helen Achterberg');
  });

  it('stops asking when the on-device model is unavailable, and keeps every candidate as possible', async () => {
    const candidates = [
      { text: 'Helen Achterberg', sentence: 's' },
      { text: 'Marcus Delaney', sentence: 's' },
    ];
    let calls = 0;
    const fake = fakeGateway((_p, kind) => {
      if (kind === 'nameCheck') calls++;
      return Object.assign(
        new Error('Inference mode is ONLY_ON_DEVICE, but an on-device model is not available.'),
        { code: 'AI/unsupported' },
      );
    });
    const out = await confirmNames(candidates, 'd', fake.gateway);
    expect(calls).toBe(1);
    expect(out.confirmed).toEqual([]);
    expect(out.possible.map((c) => c.text)).toEqual(['Helen Achterberg', 'Marcus Delaney']);
  });
});
