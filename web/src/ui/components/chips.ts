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

/** "[PERSON_1]" → "PERSON_1": the placeholder as it is sent, without the brackets. */
export function chipText(placeholder: string): string {
  return placeholder.replace(/^\[|\]$/g, '');
}
