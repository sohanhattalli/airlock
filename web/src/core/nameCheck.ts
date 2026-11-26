// Missed-name safety net, model half: the on-device model confirms or rejects each candidate.
import nameCheckV1 from '@shared/prompts/nameCheck.v1.txt?raw';
import { nameCheckSchema, type NameCheckResult } from '@shared/schemas/nameCheck';
import type { Gateway } from './gateway';
import type { NameCandidate } from './nameCandidates';
import { fillTemplate } from './prompts';
import type { EntityMap } from './types';

export const NAME_CHECK_PROMPT_VERSION = 'nameCheck.v1';

/** Builds the yes/no prompt; the sentence and candidate go only inside data blocks. */
export function buildNameCheckPrompt(c: NameCandidate): string {
  return fillTemplate(nameCheckV1, { sentence: c.sentence, candidate: c.text });
}

export interface NameCheckOutcome {
  /** The model said yes: mask these as PERSON. */
  confirmed: NameCandidate[];
  /** The model said no, or could not answer: show these as "possible name" on the Shield screen. */
  possible: NameCandidate[];
  /** Calls that failed; the candidate is then shown as a possible name. */
  errors: unknown[];
}

const EMPTY_MAP = (docId: string): EntityMap => ({ docId, entities: [], shieldLevel: 'basic' });

/**
 * Asks the on-device model about each candidate, one at a time. This runs on raw text, so it is
 * part of the mask step: ONLY_ON_DEVICE, and refused if it would run anywhere else (AGENTS.md R4d).
 * If the on-device model is unavailable, every remaining candidate becomes a possible name.
 */
export async function confirmNames(
  candidates: NameCandidate[],
  docId: string,
  gateway: Gateway,
  onProgress?: (done: number, total: number) => void,
): Promise<NameCheckOutcome> {
  const out: NameCheckOutcome = { confirmed: [], possible: [], errors: [] };
  for (const [i, c] of candidates.entries()) {
    try {
      const res = await gateway.runModel({
        docId,
        step: 'mask',
        prompt: buildNameCheckPrompt(c),
        entityMap: EMPTY_MAP(docId),
        allowRaw: true,
        promptVersion: NAME_CHECK_PROMPT_VERSION,
        schema: nameCheckSchema,
      });
      ((res.json as NameCheckResult).answer === 'yes' ? out.confirmed : out.possible).push(c);
    } catch (error) {
      out.errors.push(error);
      out.possible.push(c);
      // No on-device model: do not keep asking.
      if (/unsupported/i.test(String((error as { code?: unknown }).code ?? ''))) {
        out.possible.push(...candidates.slice(i + 1));
        break;
      }
    }
    onProgress?.(i + 1, candidates.length);
  }
  return out;
}
