// The fictional sample contracts offered on the Start screen. Text loads only when chosen.

export interface Sample {
  /** The fixture name in shared/fixtures (also the replay recording's name). */
  name: string;
  title: string;
  description: string;
  load(): Promise<string>;
}

/** The five sample contracts, plus the hidden-instruction test contract. */
export const SAMPLES: readonly Sample[] = [
  {
    name: 'tenancy-dubai',
    title: 'Dubai tenancy agreement',
    description:
      'A one-year flat lease with late penalties, early termination and automatic renewal.',
    load: () => import('@shared/fixtures/tenancy-dubai.txt?raw').then((m) => m.default),
  },
  {
    name: 'tenancy-washington',
    title: 'Washington tenancy agreement',
    description: 'A US apartment lease covering repairs, the landlord’s entry and liability.',
    load: () => import('@shared/fixtures/tenancy-washington.txt?raw').then((m) => m.default),
  },
  {
    name: 'employment-offer',
    title: 'Job offer letter',
    description: 'A full-time offer with a signing bonus, an IP clause and a non-compete.',
    load: () => import('@shared/fixtures/employment-offer.txt?raw').then((m) => m.default),
  },
  {
    name: 'employment-fixed-term',
    title: 'Fixed-term employment contract',
    description: 'A UK fixed-term role covering overtime, training costs and changes to terms.',
    load: () => import('@shared/fixtures/employment-fixed-term.txt?raw').then((m) => m.default),
  },
  {
    name: 'freelance-services',
    title: 'Freelance services agreement',
    description: 'A fixed-fee design job covering revisions, payment and an indemnity.',
    load: () => import('@shared/fixtures/freelance-services.txt?raw').then((m) => m.default),
  },
  {
    name: 'stress/injection-hidden',
    title: 'Tenancy with hidden instructions',
    description: 'A test contract that hides instructions aimed at AI review tools.',
    load: () => import('@shared/fixtures/stress/injection-hidden.txt?raw').then((m) => m.default),
  },
];

/** The sample with this fixture name, if any. */
export function sampleByName(name: string | null | undefined): Sample | undefined {
  return SAMPLES.find((s) => s.name === name);
}
