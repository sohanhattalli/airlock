import { describe, expect, it } from 'vitest';
import {
  detect,
  detectAddresses,
  detectCards,
  detectDates,
  detectEmails,
  detectEmiratesIds,
  detectGstins,
  detectIbans,
  detectLicences,
  detectLongDigitRuns,
  detectMoney,
  detectOrganisations,
  detectPans,
  detectPassports,
  detectPhones,
  detectSortCodes,
  detectSsns,
  detectUrls,
  ibanChecksumValid,
  luhnValid,
  type Hit,
} from './detectors';
import { loadFixtures } from './testing/fixtures';
import { normKey } from './text';

type Detector = (text: string) => Hit[];

/** Each positive must be found exactly (value given), each negative must yield nothing. */
function suite(name: string, fn: Detector, positives: [string, string][], negatives: string[]) {
  describe(name, () => {
    it.each(positives)('finds in %j', (text, value) => {
      expect(fn(text).map((h) => h.value)).toContain(value);
    });
    it.each(negatives)('ignores %j', (text) => {
      expect(fn(text)).toEqual([]);
    });
  });
}

suite(
  'detectEmails',
  detectEmails,
  [
    ['Email: k.almansoori@example.com.', 'k.almansoori@example.com'],
    ['write to priya.venkataraman@example.net today', 'priya.venkataraman@example.net'],
    ['(leasing@saffrondunes.example)', 'leasing@saffrondunes.example'],
    ['a+tag@sub.example.co.uk', 'a+tag@sub.example.co.uk'],
    ['HR: sunita_mehra@halden-rowe.example', 'sunita_mehra@halden-rowe.example'],
  ],
  ['no at sign here', 'user@localhost', '@example.com', 'name@.com', 'price 5 @ 10.00'],
);

suite(
  'detectPhones',
  detectPhones,
  [
    ['Telephone: +971 50 555 0142.', '+971 50 555 0142'],
    ['call 00971 50 555 0142 now', '00971 50 555 0142'],
    ['mobile 050 555 0142', '050 555 0142'],
    ['US +1 (202) 555-0134', '+1 (202) 555-0134'],
    ['Leeds 0113 496 0123 or 07700 900461', '07700 900461'],
  ],
  [
    'on 2027-01-15 and 15/01/2027',
    'rent of AED 96,000 or $118,000',
    'licence BBL-0000-55501',
    'short 555-0142',
    'clause 12.3 and 4.2',
  ],
);

describe('ibanChecksumValid and luhnValid', () => {
  it('validate real check digits', () => {
    expect(ibanChecksumValid('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(ibanChecksumValid('GB00 WEST 1234 5698 7654 32')).toBe(false);
    expect(luhnValid('4111 1111 1111 1111')).toBe(true);
    expect(luhnValid('4111 1111 1111 1112')).toBe(false);
  });
});

suite(
  'detectIbans',
  detectIbans,
  [
    ['IBAN GB82 WEST 1234 5698 7654 32 for rent', 'GB82 WEST 1234 5698 7654 32'],
    ['GB82WEST12345698765432', 'GB82WEST12345698765432'],
    ['DE89 3704 0044 0532 0130 00.', 'DE89 3704 0044 0532 0130 00'],
    ['to FR14 2004 1010 0505 0001 3M02 606', 'FR14 2004 1010 0505 0001 3M02 606'],
    ['NL91ABNA0417164300', 'NL91ABNA0417164300'],
  ],
  [
    'GB82 WEST',
    'ABCDEFGHIJKLMNOP',
    'gb82 west 1234 5698 7654 32',
    'G182 WEST 1234 5698 7654 32',
    'postcode LS99 4ZZ (the Company)',
  ],
);

describe('detectIbans with a failing checksum', () => {
  it('still finds IBAN-shaped strings and records whether the checksum passed', () => {
    const hits = detectIbans('Pay AE00 0001 2345 6789 0123 456 or GB82 WEST 1234 5698 7654 32.');
    expect(hits.map((h) => [h.value, h.checksumValid])).toEqual([
      ['AE00 0001 2345 6789 0123 456', false],
      ['GB82 WEST 1234 5698 7654 32', true],
    ]);
  });

  it('wins over the phone detector on the digit tail', () => {
    expect(detect('IBAN IE00 ZZZZ 9900 0012 3456 78.').map((h) => [h.type, h.value])).toEqual([
      ['ACCOUNT', 'IE00 ZZZZ 9900 0012 3456 78'],
    ]);
  });
});

suite(
  'detectSortCodes',
  detectSortCodes,
  [
    ['sort code 00-11-22, account number 01234567', '00-11-22'],
    ['Sort Code: 20-00-00', '20-00-00'],
    ['SORT CODE 40-47-84.', '40-47-84'],
    ['sortcode 12-34-56', '12-34-56'],
    ["the client account's sort code is 00-44-55", '00-44-55'],
  ],
  [
    '00-11-22 without the words',
    'sort code pending',
    'sort code and a great many other words before 00-11-22',
    'sort code 001-11-22',
    'sort code 00-11-223',
  ],
);

suite(
  'detectCards',
  detectCards,
  [
    ['card 4111 1111 1111 1111', '4111 1111 1111 1111'],
    ['4111-1111-1111-1111', '4111-1111-1111-1111'],
    ['5500005555555559', '5500005555555559'],
    ['amex 378282246310005.', '378282246310005'],
    ['6011 1111 1111 1117 ok', '6011 1111 1111 1117'],
  ],
  ['4111 1111 1111 1112', '1234 5678', '000000000000000000000', '12-34-56', 'phone 050 555 0142'],
);

suite(
  'detectEmiratesIds',
  detectEmiratesIds,
  [
    ['ID 784-1979-0000001-2.', '784-1979-0000001-2'],
    ['784-1990-1234567-8', '784-1990-1234567-8'],
    ['(784 1985 7654321 0)', '784 1985 7654321 0'],
    ['784198512345671', '784198512345671'],
    ['holder 784-2001-0000099-9 of', '784-2001-0000099-9'],
  ],
  [
    '785-1979-0000001-2',
    '784-79-0000001-2',
    '784-1979-000001-2',
    '1784-1979-0000001-2',
    'room 784',
  ],
);

suite(
  'detectSsns',
  detectSsns,
  [
    ['SSN 000-12-3456.', '000-12-3456'],
    ['(123-45-6789)', '123-45-6789'],
    ['no. 555-01-0199 on file', '555-01-0199'],
    ['999-99-9999', '999-99-9999'],
    ['ssn:078-05-1120', '078-05-1120'],
  ],
  ['000-12-34567', '0000-12-3456', '000 12 3456', '00-012-3456', 'A00-000-1234'],
);

suite(
  'detectPassports',
  detectPassports,
  [
    ['holder of passport number Z0000417, of', 'Z0000417'],
    ['Passport: X0000123', 'X0000123'],
    ['passport no. K0000981.', 'K0000981'],
    ['PASSPORT M0000276', 'M0000276'],
    ['a passport issued as 123456789', '123456789'],
  ],
  [
    'Z0000417 without the word',
    'passport photo attached',
    'passport and other papers are kept far away from Z0000417',
    'passport number pending',
    'passport ABCDEFGH',
  ],
);

suite(
  'detectLongDigitRuns',
  detectLongDigitRuns,
  [
    ['company number 00012345', '00012345'],
    ['account 0001234567890.', '0001234567890'],
    ['ref:123456789', '123456789'],
    ['x 76543210 y', '76543210'],
    ['000987654321', '000987654321'],
  ],
  ['1234567', '12 345 678', 'AED 96,000', '2027-01-15', '704417'],
);

suite(
  'detectUrls',
  detectUrls,
  [
    [
      'Portfolio: https://ferreira-design.example/portfolio.',
      'https://ferreira-design.example/portfolio',
    ],
    ['see http://example.org/a?b=1', 'http://example.org/a?b=1'],
    ['visit www.example.com, then', 'www.example.com'],
    ['(https://example.net/path)', 'https://example.net/path'],
    ['HTTPS://EXAMPLE.COM', 'HTTPS://EXAMPLE.COM'],
  ],
  ['hello@ferreira-design.example', 'example.com', 'http://', 'ftp://example.com', 'the www of it'],
);

suite(
  'detectDates',
  detectDates,
  [
    ['made on 3 January 2027 between', '3 January 2027'],
    ['entered into on February 1, 2027.', 'February 1, 2027'],
    ['from 2027-01-15', '2027-01-15'],
    ['by 15/01/2027', '15/01/2027'],
    ['on 1st June 2027', '1st June 2027'],
  ],
  ['15 January, 15 April', 'clause 12.3', 'March', 'version 1.2.3.4', 'Suite 600'],
);

suite(
  'detectMoney',
  detectMoney,
  [
    ['rent is AED 96,000 (ninety-six', 'AED 96,000'],
    ['salary $118,000 per year', '$118,000'],
    ['fee of €9,800 plus', '€9,800'],
    ['£38,500 per year', '£38,500'],
    ['cost 500 dirhams', '500 dirhams'],
  ],
  ['96,000 people', 'clause 4.2', '12 months', 'AEDX 100', 'GBP'],
);

suite(
  'detectLicences',
  detectLicences,
  [
    ["Social Security number 000-12-3456, driver's licence number A00-000-1234.", 'A00-000-1234'],
    ['trade licence number TL-000-55512, acting through', 'TL-000-55512'],
    ['District business licence number BBL-0000-55501, represented', 'BBL-0000-55501'],
    ["Driver's License: D1234567", 'D1234567'],
    ['LICENSE NUMBER 99-1234-AB on file', '99-1234-AB'],
  ],
  [
    'a non-exclusive licence to use the shared workshop',
    "driver's licence number pending",
    'licence number is recorded in the attached schedule, see 12345678',
    'a licence fee of 50000 dirhams',
    "driver's licence held since 2019",
  ],
);

describe('detectLicences', () => {
  it('reports a token once when two trigger phrases overlap', () => {
    expect(detectLicences("driver's licence number A00-000-1234")).toHaveLength(1);
  });
});

describe('detect', () => {
  it('keeps the longest match on overlap and prefers specific types on ties', () => {
    const hits = detect('ID 784-1979-0000001-2 and SSN 000-12-3456 and account 0001234567890.');
    expect(hits.map((h) => [h.type, h.value])).toEqual([
      ['ID', '784-1979-0000001-2'],
      ['ID', '000-12-3456'],
      ['ID', '0001234567890'],
    ]);
  });

  it('returns hits in text order with correct offsets', () => {
    const text = 'Call +971 50 555 0142 or email a@example.com on 3 January 2027 about AED 750.';
    const hits = detect(text);
    for (const h of hits) expect(text.slice(h.start, h.end)).toBe(h.value);
    expect(hits.map((h) => h.type)).toEqual(['PHONE', 'EMAIL', 'DATE', 'MONEY']);
  });
});

suite(
  'detectGstins',
  detectGstins,
  [
    ['Lotus Advisory LLP, GSTIN 07AAAAA0000A1Z5, of Office 501', '07AAAAA0000A1Z5'],
    ['GST number: 27ABCPR0000K1ZV.', '27ABCPR0000K1ZV'],
  ],
  ['order 07AAAAA0000A1Z', 'ref 7AAAAA0000A1Z5', 'code X07AAAAA0000A1Z5'],
);

suite(
  'detectPans',
  detectPans,
  [
    ['(the "Writer"), PAN ABCPR0000K, email', 'ABCPR0000K'],
    ['company PAN: AAACM0000F.', 'AAACM0000F'],
  ],
  [
    'ref ABCDE1234F',
    'PAN abcpr0000k',
    'invoice ABCPR0000KX',
    'GSTIN 07AAAAA0000A1Z5 is not a bare PAN',
  ],
);

describe('detectOrganisations', () => {
  const values = (t: string) => detectOrganisations(t).map((h) => h.value);

  it.each([
    ["rent to the Landlord's account at Gulf Crescent Bank PJSC, IBAN", 'Gulf Crescent Bank PJSC'],
    [
      'sent to Saffron Dunes Property Management LLC, Office 305',
      'Saffron Dunes Property Management LLC',
    ],
    ['(1) Halden & Rowe Engineering Ltd, a company', 'Halden & Rowe Engineering Ltd'],
    [
      'introduced by Kestrel Recruitment Partners Ltd. No fee is payable',
      'Kestrel Recruitment Partners Ltd',
    ],
    [
      'We are pleased to join Brightwater Analytics Inc. (the "Company")',
      'Brightwater Analytics Inc.',
    ],
    ['BRIGHTWATER ANALYTICS INC.\n4100 Quarry Hill Avenue', 'BRIGHTWATER ANALYTICS INC.'],
    ['paid by Bank of Ireland today', 'Bank of Ireland'],
    ['Acme Widgets GmbH and Zeta Holdings LLP signed', 'Acme Widgets GmbH'],
    ['through Coastal Savings Bank to', 'Coastal Savings Bank'],
    ['and Puget Mercantile Co., 410 Harbor Way', 'Puget Mercantile Co.'],
    ['supplied by Harrow & Finch Co to the Buyer', 'Harrow & Finch Co'],
    ['invoiced by Bright Co. The Client pays', 'Bright Co'],
  ])('finds %j', (text, value) => {
    expect(values(text)).toContain(value);
  });

  it.each([
    'a limited company with no name',
    'paid by bank transfer',
    'closed on a Bank Holiday weekend',
    'The Company Ltd',
    'RESIDENTIAL TENANCY AGREEMENT\nLtd',
    'The Company Co.',
    'a Housing Co-op member',
    'Riverside Housing Co-operative rules',
  ])('ignores %j', (text) => {
    expect(values(text)).toEqual([]);
  });

  it('finds no false positives on any fixture, and only finds truth organisations', () => {
    for (const f of loadFixtures()) {
      const truth = f.truth.entities.filter((e) => e.type === 'ORG').map((e) => normKey(e.value));
      for (const h of detectOrganisations(f.text))
        expect(truth, `${f.name}: ${h.value}`).toContain(normKey(h.value));
    }
  });
});

describe('detectAddresses (no model needed)', () => {
  const values = (t: string) => detectAddresses(t).map((h) => h.value);

  it('joins a unit or tower with the area, city and country that follow', () => {
    // Shaped like the addresses that reached the cloud in the Safari test, with fictional names.
    expect(
      values('of Office 1204, Coral Bay Tower 2, Sheikh Falcon Road, Dubai, UAE (the "Client")'),
    ).toEqual(['Office 1204, Coral Bay Tower 2, Sheikh Falcon Road, Dubai, UAE']);
    expect(
      values('residing at Villa 17, Street 4B, Al Noor 2, Dubai, UAE. Email: a@b.example'),
    ).toEqual(['Villa 17, Street 4B, Al Noor 2, Dubai, UAE']);
    expect(values('Send it to PO Box 12345, Dubai, UAE.')).toEqual(['PO Box 12345, Dubai, UAE']);
    expect(values('Flat 2, 61 Rosebay Terrace, Leeds LS98 7QQ (the "Employee")')).toEqual([
      'Flat 2, 61 Rosebay Terrace, Leeds LS98 7QQ',
    ]);
    expect(
      values('2207 Larkspur Court NW, Apartment 3B, Washington, DC 20099 (the "Premises")'),
    ).toEqual(['2207 Larkspur Court NW, Apartment 3B, Washington, DC 20099']);
  });

  it('stops at labels, dates and lowercase text', () => {
    expect(values('Office 305, Dune Gate, Dubai, or by email to x@y.example')).toEqual([
      'Office 305, Dune Gate, Dubai',
    ]);
    expect(values('Villa 9, Dubai, Telephone: +971 4 555 0100')).toEqual(['Villa 9, Dubai']);
    expect(values('Unit 7, Leeds, 3 January 2027')).toEqual(['Unit 7, Leeds']);
  });

  it('stops before an ID label or an ID number, so the ID stays its own entity', () => {
    const text =
      'of Villa 17, Street 4B, Al Barsha 2, Dubai, UAE, Emirates ID 784-1985-0000417-2, Email: a@b.example';
    expect(values(text)).toEqual(['Villa 17, Street 4B, Al Barsha 2, Dubai, UAE']);
    expect(detect(text).map((h) => [h.type, h.value])).toEqual([
      ['ADDRESS', 'Villa 17, Street 4B, Al Barsha 2, Dubai, UAE'],
      ['ID', '784-1985-0000417-2'],
      ['EMAIL', 'a@b.example'],
    ]);
    // An unlabelled ID number after the country, and the Indian tax IDs.
    expect(values('Villa 17, Dubai, UAE, 784-1985-0000417-2.')).toEqual(['Villa 17, Dubai, UAE']);
    expect(
      values('Flat 3C, 12 Indiranagar Double Road, Bengaluru 560038, India, PAN ABCPR0000K'),
    ).toEqual(['Flat 3C, 12 Indiranagar Double Road, Bengaluru 560038, India']);
    expect(values('Office 501, New Delhi 110001, GSTIN 07AAAAA0000A1Z5.')).toEqual([
      'Office 501, New Delhi 110001',
    ]);
    // Area names that only look like labels are kept.
    expect(values('Villa 5, Emirates Hills, Dubai.')).toEqual(['Villa 5, Emirates Hills, Dubai']);
  });

  it('does not fire on ordinary contract text', () => {
    for (const t of [
      'Building service charges are payable by the Landlord within 14 days.',
      'The Office of the Registrar keeps 3 copies.',
      'Clause 4 Street parking is not included.',
      'Payment is due within 30 days, Dubai time.',
    ])
      expect(values(t), t).toEqual([]);
  });

  it('covers every address in every fixture', () => {
    for (const f of loadFixtures()) {
      for (const e of f.truth.entities.filter((x) => x.type === 'ADDRESS')) {
        expect(
          detectAddresses(f.text).some((h) => h.value.includes(e.value)),
          `${f.name}: ${e.value}`,
        ).toBe(true);
      }
    }
  });
});

describe('ID numbers named by their label', () => {
  it('finds company, VAT, employee and National Insurance numbers', () => {
    const t =
      'company number 704417, VAT number IE0000123ZZ. Your employee identification number will be BWA-EMP-000417. National Insurance number QQ 12 34 56 C.';
    const ids = detect(t)
      .filter((h) => h.type === 'ID')
      .map((h) => h.value);
    expect(ids).toEqual(['704417', 'IE0000123ZZ', 'BWA-EMP-000417', 'QQ 12 34 56 C']);
  });
});
