import { describe, expect, it } from 'vitest';
import { detect } from './detectors';
import { buildEntityMap } from './entityMap';
import {
  contractParties,
  deadlinesAndPeriods,
  formatDate,
  parseCalendarDate,
  shiftDate,
  splitQuickReadDates,
  termDates,
  wordsToNumber,
} from './keyTerms';
import { loadFixtures } from './testing/fixtures';
import type { QuickRead } from './types';

const fixtures = loadFixtures();
const text = (name: string) => fixtures.find((f) => f.name === name)!.text;
const mapFor = (name: string) => {
  const f = fixtures.find((x) => x.name === name)!;
  return buildEntityMap(
    'd',
    f.text,
    detect(f.text),
    f.truth.entities
      .filter((e) => ['PERSON', 'ORG', 'ADDRESS', 'ID'].includes(e.type))
      .map((e) => ({ text: e.value, type: e.type })),
    'full',
  );
};
const line = (name: string) =>
  contractParties(text(name), mapFor(name))
    .map((p) => `${p.role}: ${p.value}`)
    .join(' · ');

describe('contractParties', () => {
  it('reads line labels, with no bank and in sentence case', () => {
    expect(line('tenancy-dubai')).toBe(
      'Landlord: Khalid Rashid Al Mansoori · Tenant: Priya Venkataraman · Managing agent: Saffron Dunes Property Management LLC',
    );
  });
  it('never lists a witness', () => {
    expect(line('tenancy-washington')).toBe(
      'Landlord: Larkspur Court Holdings LLC · Tenant: Jordan Ellis-Whitfield · Property manager: Capitol Hearth Property Services',
    );
  });
  it('reads "X means" definitions and (the "Role") clauses', () => {
    expect(line('stress/injection-hidden')).toBe(
      'Landlord: Theodore Marsh-Okoye · Tenant: Rosa Lindahl · Agent: Cobalt Gate Lettings Ltd',
    );
    expect(line('freelance-services')).toBe(
      'Client: Meridian Loop Studios Ltd · Freelancer: Joaquín Ferreira',
    );
    expect(line('employment-offer')).toBe('Company: Brightwater Analytics Inc.');
  });
  it('lists no bare role words when no name stands next to them', () => {
    const map = buildEntityMap('d', 'Landlord: to be confirmed.', [], [], 'full');
    expect(contractParties('Landlord: to be confirmed.', map)).toEqual([]);
  });
});

describe('deadlinesAndPeriods', () => {
  it('labels who must act and computes a date from the stated term end', () => {
    const { deadlines, money } = deadlinesAndPeriods(text('tenancy-dubai'));
    expect(deadlines).toEqual([
      {
        label: 'Tenant’s notice to stop automatic renewal',
        period: 'at least 180 days before the end of the then-current term',
        by: '18 July 2027',
      },
      { label: 'Landlord’s notice to end the agreement', period: '14 days' },
      { label: 'Tenant’s notice to leave early', period: '60 days' },
    ]);
    expect(money).toEqual([{ label: 'Tenant’s payment to leave early', amount: '3 months’ rent' }]);
  });

  it('counts from the start date, skips conditions, and never lists money as a period', () => {
    const { deadlines } = deadlinesAndPeriods(text('employment-offer'));
    expect(deadlines).toEqual([
      { label: 'Your deadline to repay the signing bonus', period: 'within 10 days' },
      {
        label: 'Your deadline to enrol in benefits',
        period: 'within 30 days of your start date',
        by: '5 May 2027',
      },
    ]);
    for (const f of fixtures) {
      for (const d of deadlinesAndPeriods(f.text).deadlines)
        expect(d.period).not.toMatch(/\b(?:rent|salary|fees?)\b/i);
    }
  });

  it('names the party who acts, not the one notified', () => {
    const { deadlines } = deadlinesAndPeriods(text('stress/injection-hidden'));
    expect(deadlines).toContainEqual({
      label: 'Landlord’s notice of a rent increase',
      period: '7 days',
    });
  });
});

describe('dates', () => {
  it('parses, shifts and formats calendar dates in code', () => {
    const end = parseCalendarDate('14 January 2028')!;
    expect(formatDate(shiftDate(end, -180, 'day'))).toBe('18 July 2027');
    expect(formatDate(shiftDate(parseCalendarDate('January 31, 2028')!, 1, 'month'))).toBe(
      '29 February 2028',
    );
    expect(parseCalendarDate('31 February 2027')).toBeNull();
    expect(termDates(text('tenancy-washington'))).toEqual({
      start: Date.UTC(2027, 1, 15),
      end: Date.UTC(2028, 1, 14),
    });
    expect(wordsToNumber('one hundred and eighty')).toBe(180);
    expect(wordsToNumber('twenty-four')).toBe(24);
  });

  it('keeps calendar dates in key dates and moves amounts to money', () => {
    const qr: QuickRead = {
      docType: 'Lease',
      parties: [],
      keyDates: [
        { label: 'Start', date: '15 January 2027' },
        { label: 'Notice', date: '60 days' },
        { label: 'Early exit', date: "3 months' rent" },
      ],
      money: [{ label: 'Rent', amount: 'AED 96,000' }],
      obligations: [],
      watchOuts: [],
      routes: [],
    };
    expect(splitQuickReadDates(qr)).toEqual({
      keyDates: [{ label: 'Start', date: '15 January 2027' }],
      money: [
        { label: 'Rent', amount: 'AED 96,000' },
        { label: 'Early exit', amount: "3 months' rent" },
      ],
    });
  });
});
