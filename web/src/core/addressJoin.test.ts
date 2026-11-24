import { describe, expect, it } from 'vitest';
import { joinAddresses } from './addressJoin';
import { buildEntityMap } from './entityMap';
import { mask } from './mask';
import { isPlaceOrPostcode } from './spanFilters';
import { loadFixtures } from './testing/fixtures';

const DUBAI =
  '11.2 Notices to the Managing Agent must be sent to Saffron Dunes Property Management LLC, Office 305, Dune Gate Business Centre, 2 Falcon Way, Dubai, or by email to [EMAIL_3], with a copy by telephone to [PHONE_3].';
const UNIT4 =
  '2.1 The Cooperative grants each Member a non-exclusive licence to use the shared workshop at Unit 4, Kiln Street Arches, 88 Kiln Street, Bristol BS98 2ZZ (the "Workspace") during opening hours.';

describe('joinAddresses', () => {
  it('Dubai: joins three pieces and the trailing city, keeps the organisation', () => {
    const r = joinAddresses(DUBAI, [
      { text: 'Saffron Dunes Property Management LLC', type: 'ORG' },
      { text: 'Office 305', type: 'ADDRESS' },
      { text: 'Dune Gate Business Centre', type: 'ADDRESS' },
      { text: '2 Falcon Way', type: 'ADDRESS' },
    ]);
    expect(r.hits).toEqual([
      { text: 'Saffron Dunes Property Management LLC', type: 'ORG' },
      { text: 'Office 305, Dune Gate Business Centre, 2 Falcon Way, Dubai', type: 'ADDRESS' },
    ]);
    expect(r.joined).toEqual([
      {
        from: ['Office 305', 'Dune Gate Business Centre', '2 Falcon Way'],
        to: 'Office 305, Dune Gate Business Centre, 2 Falcon Way, Dubai',
      },
    ]);
  });

  it('Unit 4: joins the pieces and the leading unit designator the model left out', () => {
    const r = joinAddresses(UNIT4, [
      { text: 'Kiln Street Arches', type: 'ADDRESS' },
      { text: '88 Kiln Street', type: 'ADDRESS' },
      { text: 'Bristol BS98 2ZZ', type: 'ADDRESS' },
    ]);
    expect(r.hits).toEqual([
      { text: 'Unit 4, Kiln Street Arches, 88 Kiln Street, Bristol BS98 2ZZ', type: 'ADDRESS' },
    ]);
  });

  it('adds a trailing city to a single complete street address', () => {
    const t =
      'Landlord of Villa 9, 44 Palm Shade Road, Al Noor Gardens, Dubai, United Arab Emirates. Email';
    const r = joinAddresses(t, [
      { text: 'Villa 9, 44 Palm Shade Road, Al Noor Gardens', type: 'ADDRESS' },
    ]);
    expect(r.hits).toEqual([
      {
        text: 'Villa 9, 44 Palm Shade Road, Al Noor Gardens, Dubai, United Arab Emirates',
        type: 'ADDRESS',
      },
    ]);
  });

  it('does not join across other words, and does not swallow non-place text', () => {
    const t = 'Send to 2 Falcon Way and 9 Coral Road, or by email to the agent.';
    const hits = [
      { text: '2 Falcon Way', type: 'ADDRESS' as const },
      { text: '9 Coral Road', type: 'ADDRESS' as const },
    ];
    expect(joinAddresses(t, hits)).toEqual({ hits, joined: [] });
  });

  it('keeps a piece that also appears on its own elsewhere in the chunk', () => {
    const t = 'Office 305, Dune Gate, Dubai. Later: deliver to Dune Gate.';
    const r = joinAddresses(t, [
      { text: 'Office 305', type: 'ADDRESS' },
      { text: 'Dune Gate', type: 'ADDRESS' },
    ]);
    expect(r.hits).toEqual([
      { text: 'Dune Gate', type: 'ADDRESS' },
      { text: 'Office 305, Dune Gate, Dubai', type: 'ADDRESS' },
    ]);
  });

  it('recognises places and postcodes', () => {
    for (const p of [
      'Dubai',
      'Bristol BS98 2ZZ',
      'LS99 4ZZ',
      'D99 X1Y2',
      'DC 20098',
      'United Arab Emirates',
    ])
      expect(isPlaceOrPostcode(p), p).toBe(true);
    for (const p of ['or by email', 'the Premises', '2 Falcon Way'])
      expect(isPlaceOrPostcode(p), p).toBe(false);
  });

  it('end to end: the Dubai notices address is fully masked', () => {
    const dubai = loadFixtures().find((f) => f.name === 'tenancy-dubai')!;
    const start = dubai.text.indexOf('11.2 Notices');
    const chunk = dubai.text.slice(start, dubai.text.indexOf('\n', start));
    const { hits } = joinAddresses(chunk, [
      { text: 'Office 305', type: 'ADDRESS' },
      { text: 'Dune Gate Business Centre', type: 'ADDRESS' },
      { text: '2 Falcon Way', type: 'ADDRESS' },
    ]);
    const map = buildEntityMap('d', dubai.text, [], hits, 'full');
    expect(mask(chunk, map)).toContain(
      'Saffron Dunes Property Management LLC, [ADDRESS_1], or by email',
    );
  });
});
