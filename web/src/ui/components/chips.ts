import type { EntityType } from '../../core/types';
import type { ChipKind } from '../theme/palette';

const KIND_OF: Record<EntityType, ChipKind | null> = {
  PERSON: 'person',
  ORG: 'org',
  ADDRESS: 'address',
  ID: 'id',
  EMAIL: 'contact',
  PHONE: 'contact',
  URL: 'contact',
  ACCOUNT: 'account',
  DATE: null,
  MONEY: null,
};

/** Maps an entity type to its chip family; dates and money have none (they stay visible). */
export function chipKind(type: EntityType): ChipKind | null {
  return KIND_OF[type];
}

/**
 * Accessibility props for a placeholder chip. The chip is an image named "Person hidden as
 * PERSON_1", so a screen reader hears that label and not the chip's text, and the label is not
 * in the DOM text, so copying a passage gives "[PERSON_1]", never "Person hidden as".
 */
export function chipA11y(typeLabel: string, text: string): { role: 'img'; 'aria-label': string } {
  return { role: 'img', 'aria-label': `${typeLabel} hidden as ${text}` };
}

/** "[PERSON_1]" → "PERSON_1": the placeholder as it is sent, without the brackets. */
export function chipText(placeholder: string): string {
  return placeholder.replace(/^\[|\]$/g, '');
}
