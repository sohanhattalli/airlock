// The fictional sample contracts offered on the Start screen. Their text is bundled with the Start
// screen (about 40 kB), so a sample opens with the network off and is always in production builds.
import tenancyDubai from '@shared/fixtures/tenancy-dubai.txt?raw';
import tenancyWashington from '@shared/fixtures/tenancy-washington.txt?raw';
import employmentOffer from '@shared/fixtures/employment-offer.txt?raw';
import employmentFixedTerm from '@shared/fixtures/employment-fixed-term.txt?raw';
import freelanceServices from '@shared/fixtures/freelance-services.txt?raw';
import injectionHidden from '@shared/fixtures/stress/injection-hidden.txt?raw';

export interface Sample {
  /** The fixture name in shared/fixtures (also the replay recording's name). */
  name: string;
  title: string;
  description: string;
  /** Resolves at once: the text is part of the bundle. */
  load(): Promise<string>;
}

/**
 * The five sample contracts, plus the hidden-instruction test contract. The job offer is first:
 * its measured masking time was 39.9 s, against 68.4 s for the Dubai tenancy (docs/EVAL.md offline run).
 */
export const SAMPLES: readonly Sample[] = [
  {
    name: 'employment-offer',
    title: 'Job offer letter',
    description: 'A full-time offer with a signing bonus, an IP clause and a non-compete.',
    load: () => Promise.resolve(employmentOffer),
  },
  {
    name: 'tenancy-dubai',
    title: 'Dubai tenancy agreement',
    description:
      'A one-year flat lease with late penalties, early termination and automatic renewal.',
    load: () => Promise.resolve(tenancyDubai),
  },
  {
    name: 'tenancy-washington',
    title: 'Washington tenancy agreement',
    description: 'A US apartment lease covering repairs, the landlord’s entry and liability.',
    load: () => Promise.resolve(tenancyWashington),
  },
  {
    name: 'employment-fixed-term',
    title: 'Fixed-term employment contract',
    description: 'A UK fixed-term role covering overtime, training costs and changes to terms.',
    load: () => Promise.resolve(employmentFixedTerm),
  },
  {
    name: 'freelance-services',
    title: 'Freelance services agreement',
    description: 'A fixed-fee design job covering revisions, payment and an indemnity.',
    load: () => Promise.resolve(freelanceServices),
  },
  {
    name: 'stress/injection-hidden',
    title: 'Tenancy with hidden instructions',
    description: 'A test contract that hides instructions aimed at AI review tools.',
    load: () => Promise.resolve(injectionHidden),
  },
];

/** The sample with this fixture name, if any. */
export function sampleByName(name: string | null | undefined): Sample | undefined {
  return SAMPLES.find((s) => s.name === name);
}
