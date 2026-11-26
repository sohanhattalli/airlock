// Canned, fictional content for the landing demos. No model is called on the landing page.
// Names and numbers come from the fictional fixture shared/fixtures/tenancy-dubai.txt.
import type { ChipKind } from '../theme/palette';

export interface DemoEntity {
  label: string;
  value: string;
  kind: ChipKind;
  placeholder: string;
}

/** The parties block of the hero sheet, in reading order. */
export const HERO_ROWS: readonly DemoEntity[] = [
  {
    label: 'Landlord',
    value: 'Khalid Rashid Al Mansoori',
    kind: 'person',
    placeholder: '[PERSON_1]',
  },
  { label: 'Tenant', value: 'Priya Venkataraman', kind: 'person', placeholder: '[PERSON_2]' },
  { label: 'Passport no.', value: 'Z0000417', kind: 'id', placeholder: '[ID_1]' },
  {
    label: 'Premises',
    value: 'Apartment 1402, Lantern Tower, 17 Coral Reef Street, Dubai',
    kind: 'address',
    placeholder: '[ADDRESS_1]',
  },
  {
    label: 'Rent paid to',
    value: 'AE00 0001 2345 6789 0123 456',
    kind: 'account',
    placeholder: '[ACCOUNT_1]',
  },
];

/** The clause under the parties block: money and dates stay visible because the review needs them. */
export const HERO_CLAUSE =
  'The Tenant shall pay AED 96,000 a year in four cheques. If any instalment is late, the Tenant shall pay AED 750 for each day it remains unpaid, with no maximum.';

/** One sentence for the bento's masking card. */
export const BENTO_SENTENCE: readonly (string | DemoEntity)[] = [
  'This agreement is made between ',
  { label: '', value: 'Khalid Al Mansoori', kind: 'person', placeholder: '[PERSON_1]' },
  ' and ',
  { label: '', value: 'Priya Venkataraman', kind: 'person', placeholder: '[PERSON_2]' },
  ', managed by ',
  { label: '', value: 'Saffron Dunes LLC', kind: 'org', placeholder: '[ORG_1]' },
  '.',
];
