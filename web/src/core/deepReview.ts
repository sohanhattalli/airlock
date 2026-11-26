// Deep review (docs/SPEC.md step 5): whole masked document, PREFER_IN_CLOUD, with an output guard.
import { DEEP_REVIEW_SCHEMAS, type DeepReviewRaw } from '@shared/schemas/review';
import { detectEmails, detectUrls } from './detectors';
import { CloudDisabledError, isTransient, type Gateway } from './gateway';
import { liteReview, MAX_FLAGS, orderFlags, verifyFlag } from './liteReview';
import { findLeaks } from './mask';
import { fillTemplate, getPrompt } from './prompts';
import type { DeepReview, EntityMap, QuickRead } from './types';

/** Builds the deep review prompt: the masked document goes only inside the data block. */
export function buildDeepReviewPrompt(
  maskedText: string,
  version: string,
): { id: string; prompt: string } {
  const { id, text } = getPrompt('deepReview', version);
  return { id, prompt: fillTemplate(text, { maskedDocument: maskedText }) };
}

/**
 * Returns the first broken rule, or null: a placeholder that is not in the entity map, a URL or
 * email address that is not in the masked document, an original value from the entity map, or
 * more than ten flags.
 */
export function deepReviewGuard(maskedText: string, entityMap: EntityMap) {
  const known = new Set(entityMap.entities.map((e) => e.placeholder));
  return (json: unknown, text: string): string | null => {
    for (const m of text.matchAll(/\[[A-Z]+_\d+\]/g)) {
      if (!known.has(m[0])) return `unknown placeholder ${m[0]}`;
    }
    for (const h of [...detectUrls(text), ...detectEmails(text)]) {
      if (!maskedText.includes(h.value))
        return `${h.type === 'URL' ? 'URL' : 'email address'} not in the document`;
    }
    const leaks = findLeaks(text, entityMap);
    if (leaks.length > 0) return `original value for ${leaks.map((e) => e.placeholder).join(', ')}`;
    const flags = (json as Partial<DeepReviewRaw>).flags;
    if (Array.isArray(flags) && flags.length > MAX_FLAGS)
      return `${flags.length} flags (at most ${MAX_FLAGS})`;
    return null;
  };
}

export interface DeepReviewOptions {
  promptVersion: string;
  chunkChars: number;
  /** For the lite review's summary if the cloud review is not available. */
  /** May still be running: a lite review waits for it. */
  quickRead?: QuickRead | Promise<QuickRead>;
  /** Lite review prompt version; defaults to DEFAULT_LITE_REVIEW_VERSION. */
  liteVersion?: string;
  /** When false, skip the cloud attempt and go straight to the lite review. */
  online?: boolean;
}

/**
 * Reviews the whole masked document in the cloud. If the route used was ON_DEVICE (offline), or
 * the network fails, the result is discarded and a lite review runs instead. CloudDisabledError
 * is never turned into a lite review: the kill switch must stay visible.
 */
export async function deepReview(
  docId: string,
  maskedText: string,
  entityMap: EntityMap,
  gateway: Gateway,
  options: DeepReviewOptions,
): Promise<DeepReview> {
  const lite = (why: string) => {
    gateway.recordEvent({
      docId,
      step: 'deepReview',
      promptVersion: `deepReview.${options.promptVersion}`,
      note: why,
    });
    return liteReview(docId, maskedText, entityMap, gateway, options);
  };
  if (options.online === false)
    return lite('Offline: skipped the cloud review and ran a lite review on this device.');

  const schema = DEEP_REVIEW_SCHEMAS[options.promptVersion];
  if (!schema)
    throw new Error(`No deep review schema for prompt_version "${options.promptVersion}".`);
  const { id, prompt } = buildDeepReviewPrompt(maskedText, options.promptVersion);

  let res;
  try {
    res = await gateway.runModel({
      docId,
      step: 'deepReview',
      prompt,
      entityMap,
      promptVersion: id,
      schema,
      guard: deepReviewGuard(maskedText, entityMap),
    });
  } catch (error) {
    if (!(error instanceof CloudDisabledError) && isTransient(error)) {
      return lite(
        `Cloud review failed (${error instanceof Error ? error.message : String(error)}); ran a lite review on this device.`,
      );
    }
    throw error;
  }
  if (res.route === 'ON_DEVICE')
    return lite(
      'The review ran on-device (offline), so it was discarded and a lite review ran instead.',
    );
  if (res.route === null)
    throw new Error('The SDK did not report where the deep review ran, so it cannot be labelled.');

  const raw = res.json as DeepReviewRaw;
  return {
    summary: raw.summary,
    flags: orderFlags(raw.flags.map((f) => verifyFlag(f, maskedText))),
    missingClauses: raw.missingClauses,
    negotiationPoints: raw.negotiationPoints,
    lite: false,
    route: res.route,
  };
}
