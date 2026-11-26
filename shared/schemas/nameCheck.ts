import type { NamedSchema } from './def';

/** The on-device answer to "is this exact text a person's name?". */
export const nameCheckSchema: NamedSchema = {
  name: 'nameCheck.v1',
  def: { kind: 'object', properties: { answer: { kind: 'enum', values: ['yes', 'no'] } } },
};

export interface NameCheckResult {
  answer: 'yes' | 'no';
}
