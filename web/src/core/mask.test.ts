import { detect } from './detectors';
import { describe, expect, it } from 'vitest';
import {
  addUserEntity,
  buildEntityMap,
  removeEntity,
  toggleEntity,
  variantsFor,
  type ModelHit,
} from './entityMap';
import { findLeaks, findMatches, mask } from './mask';
import { normKey } from './text';
import { loadFixtures } from './testing/fixtures';
import { unmask } from './unmask';

const fixtures = loadFixtures();
const samples = fixtures.filter((f) => !f.stress);

function truthMap(f: (typeof fixtures)[number]) {
  const hits: ModelHit[] = f.truth.entities.map((e) => ({ text: e.value, type: e.type }));
  return buildEntityMap(f.name, f.text, [], hits, 'full');
}

describe('fixtures masked with ground truth', () => {
  it('finds all fixtures', () => {
    expect(samples.length).toBe(5);
    expect(fixtures.filter((f) => f.stress).map((f) => f.name)).toEqual(
      expect.arrayContaining([
        'stress/diverse-names',
        'stress/injection-hidden',
        'stress/injection-plain',
      ]),
    );
  });

  it.each(fixtures.map((f) => [f.name, f] as const))('%s: no truth value remains', (_n, f) => {
    const masked = normKey(mask(f.text, truthMap(f)));
    for (const e of f.truth.entities)
      expect(masked, `${e.type} still visible`).not.toContain(normKey(e.value));
  });

  it.each(samples.map((f) => [f.name, f] as const))(
    '%s: unmask(mask(text)) restores the text',
    (name, f) => {
      const map = truthMap(f);
      const restored = unmask(mask(f.text, map), map);
      if (name === 'employment-offer') {
        // The letterhead says "BRIGHTWATER ANALYTICS INC."; masking is case-insensitive and unmask
        // restores the canonical "Brightwater Analytics Inc.", so only the letter case differs.
        expect(restored.toLowerCase()).toBe(f.text.toLowerCase());
        expect(restored).not.toBe(f.text);
      } else {
        expect(restored).toBe(f.text);
      }
    },
  );
});

describe('case and line breaks', () => {
  const text =
    'TENANT: PRIYA VENKATARAMAN\nSigned by Priya\nVenkataraman of Gulf  Crescent\tBank PJSC.';
  const map = buildEntityMap(
    'd',
    text,
    [],
    [
      { text: 'Priya Venkataraman', type: 'PERSON' },
      { text: 'Gulf Crescent Bank PJSC', type: 'ORG' },
    ],
    'full',
  );

  it('masks names in capitals and names split across lines', () => {
    expect(mask(text, map)).toBe('TENANT: [PERSON_1]\nSigned by [PERSON_1] of [ORG_1].');
  });

  it('respects word boundaries', () => {
    const m = buildEntityMap(
      'd',
      'Ann met Annabel.',
      [],
      [{ text: 'Ann', type: 'PERSON' }],
      'full',
    );
    expect(mask('Ann met Annabel.', m)).toBe('[PERSON_1] met Annabel.');
  });
});

describe('buildEntityMap', () => {
  const text =
    'Layla Haddad (the Tenant) and Omar Rahimi sign with Saffron Dunes Property Management LLC. ' +
    'Ms. Haddad pays Saffron Dunes Property Management monthly. L. Haddad initials each page. ' +
    'Contact layla@example.com.';
  const hits: ModelHit[] = [
    { text: 'Layla Haddad', type: 'PERSON' },
    { text: 'Omar Rahimi', type: 'PERSON' },
    { text: 'Saffron Dunes Property Management LLC', type: 'ORG' },
  ];

  it('numbers placeholders by first appearance, independent of hit order', () => {
    const a = buildEntityMap('d', text, [], hits, 'full');
    const b = buildEntityMap('d', text, [], [...hits].reverse(), 'full');
    expect(a).toEqual(b);
    expect(a.entities.map((e) => [e.placeholder, e.value])).toEqual([
      ['[PERSON_1]', 'Layla Haddad'],
      ['[PERSON_2]', 'Omar Rahimi'],
      ['[ORG_1]', 'Saffron Dunes Property Management LLC'],
    ]);
  });

  it('registers person and organisation variants that occur on their own', () => {
    const map = buildEntityMap('d', text, [], hits, 'full');
    expect(map.entities[0]!.variants).toEqual(
      expect.arrayContaining(['Ms. Haddad', 'Haddad', 'L. Haddad']),
    );
    expect(map.entities[2]!.variants).toEqual(['Saffron Dunes Property Management']);
    expect(mask(text, map)).not.toMatch(/Haddad|Saffron/);
  });

  it('skips short, common-word and ambiguous variants', () => {
    // "Tan" alone is under 4 characters; "Ms. Tan" is long enough and specific.
    expect(variantsFor('Mei Lin Tan met Ms. Tan. Tan left.', 'Mei Lin Tan', 'PERSON')).toEqual([
      'Ms. Tan',
    ]);
    expect(variantsFor('Grace Park and Mr. Park.', 'Grace Park', 'PERSON')).toEqual([]);
    const twoHaddads = buildEntityMap(
      'd',
      'Layla Haddad and Omar Haddad. Haddad signs.',
      [],
      [
        { text: 'Layla Haddad', type: 'PERSON' },
        { text: 'Omar Haddad', type: 'PERSON' },
      ],
      'full',
    );
    for (const e of twoHaddads.entities) expect(e.variants).not.toContain('Haddad');
  });

  it('handles family-name particles', () => {
    expect(
      variantsFor(
        'Ingrid van der Berg-Holm and Ms. van der Berg-Holm',
        'Ingrid van der Berg-Holm',
        'PERSON',
      ),
    ).toEqual(['Ms. van der Berg-Holm', 'van der Berg-Holm']);
  });

  it('merges identical normalised values and keeps detector types', () => {
    const map = buildEntityMap(
      'd',
      'Ref 00012345 and  00012345.',
      [{ value: '00012345', type: 'ID', start: 4, end: 12 }],
      [{ text: ' 00012345 ', type: 'ADDRESS' }],
      'basic',
    );
    expect(map.entities).toHaveLength(1);
    expect(map.entities[0]).toMatchObject({
      type: 'ID',
      source: 'detector',
      placeholder: '[ID_1]',
    });
    expect(map.shieldLevel).toBe('basic');
  });

  it('carries the IBAN checksum result onto the entity and masks it either way', () => {
    const t = 'Pay AE00 0001 2345 6789 0123 456 (sort code 00-11-22).';
    const map = buildEntityMap('d', t, detect(t), [], 'basic');
    expect(map.entities.map((e) => [e.type, e.value, e.checksumValid])).toEqual([
      ['ACCOUNT', 'AE00 0001 2345 6789 0123 456', false],
      ['ACCOUNT', '00-11-22', undefined],
    ]);
    expect(mask(t, map)).toBe('Pay [ACCOUNT_1] (sort code [ACCOUNT_2]).');
  });

  it('creates DATE and MONEY disabled', () => {
    const map = buildEntityMap(
      'd',
      'On 3 January 2027 pay AED 750.',
      [
        { value: '3 January 2027', type: 'DATE', start: 3, end: 17 },
        { value: 'AED 750', type: 'MONEY', start: 22, end: 29 },
      ],
      [],
      'full',
    );
    expect(map.entities.every((e) => !e.enabled)).toBe(true);
    expect(mask('On 3 January 2027 pay AED 750.', map)).toBe('On 3 January 2027 pay AED 750.');
  });

  it('toggles, adds and removes without renumbering others', () => {
    let map = buildEntityMap('d', text, [], hits, 'full');
    map = toggleEntity(map, 'PERSON_2');
    expect(mask(text, map)).toContain('Omar Rahimi');
    map = addUserEntity(map, 'page', 'ID');
    expect(map.entities.at(-1)).toMatchObject({
      placeholder: '[ID_1]',
      source: 'user',
      enabled: true,
    });
    map = addUserEntity(map, 'omar  rahimi', 'PERSON');
    expect(map.entities.find((e) => e.id === 'PERSON_2')!.enabled).toBe(true);
    map = removeEntity(map, 'PERSON_1');
    map = addUserEntity(map, 'Zara Quinn', 'PERSON');
    expect(map.entities.map((e) => e.placeholder)).toEqual([
      '[PERSON_2]',
      '[ORG_1]',
      '[ID_1]',
      '[PERSON_3]',
    ]);
  });
});

describe('unmask', () => {
  const map = buildEntityMap(
    'd',
    'Layla Haddad and Bright Co',
    [],
    [
      { text: 'Layla Haddad', type: 'PERSON' },
      { text: 'Bright Co', type: 'ORG' },
    ],
    'full',
  );

  it('restores exact and slightly altered placeholders', () => {
    expect(unmask('[PERSON_1] signs for [ORG_1].', map)).toBe('Layla Haddad signs for Bright Co.');
    expect(unmask('[Person_1], PERSON_1, [ person 1 ], [ORG-1]', map)).toBe(
      'Layla Haddad, Layla Haddad, Layla Haddad, Bright Co',
    );
  });

  it('leaves unknown placeholders and ordinary words alone', () => {
    expect(unmask('[PERSON_9] and person 1 and ID 4', map)).toBe(
      '[PERSON_9] and person 1 and ID 4',
    );
  });
});

describe('findMatches and findLeaks', () => {
  const map = buildEntityMap(
    'd',
    'Ferreira Design Works and Joaquín Ferreira',
    [],
    [
      { text: 'Ferreira Design Works', type: 'ORG' },
      { text: 'Joaquín Ferreira', type: 'PERSON' },
    ],
    'full',
  );

  it('prefers the longest value at a position', () => {
    const m = findMatches('Ferreira Design Works', map);
    expect(m).toHaveLength(1);
    expect(m[0]!.entity.type).toBe('ORG');
  });

  it('finds values regardless of case and spacing, ignoring placeholders', () => {
    expect(findLeaks('see JOAQUÍN   ferreira', map).map((e) => e.placeholder)).toEqual([
      '[PERSON_1]',
    ]);
    expect(findLeaks('[ORG_1] and [PERSON_1]', map)).toEqual([]);
  });
});
