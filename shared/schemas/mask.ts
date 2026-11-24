import type { NamedSchema } from './def';

/** The entity types the on-device model extracts. Detectors cover the rest. */
export const MASK_MODEL_TYPES = ['PERSON', 'ORG', 'ADDRESS', 'ID'] as const;

export type MaskModelType = (typeof MASK_MODEL_TYPES)[number];

export interface MaskResult {
  entities: { text: string; type: MaskModelType }[];
}

/** Output schema for the mask step: { entities: [{ text, type }] }. */
export const maskSchema: NamedSchema = {
  name: 'maskEntities.v1',
  def: {
    kind: 'object',
    properties: {
      entities: {
        kind: 'array',
        items: {
          kind: 'object',
          properties: {
            text: { kind: 'string' },
            type: { kind: 'enum', values: MASK_MODEL_TYPES },
          },
        },
      },
    },
  },
};
