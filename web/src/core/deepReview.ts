// Deep review (docs/SPEC.md step 5): whole masked document, PREFER_IN_CLOUD, with an output guard.
import { DEEP_REVIEW_SCHEMAS, type DeepReviewRaw } from '@shared/schemas/review';
import { detectEmails, detectUrls } from './detectors';
import { CloudDisabledError, DeviceUnavailableError, isTransient, type Gateway } from './gateway';
import { liteReview, MAX_FLAGS, orderFlags, verifyFlag, type LiteCause } from './liteReview';
import { findInjections, injectionConfirmed, whyClaimsInjection } from './injection';
import { findLeaks } from './mask';
import { fillTemplate, getPrompt } from './prompts';
import type { DeepReview, EntityMap, Flag, QuickRead } from './types';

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
  /**
   * Development only: returns a recorded deep review (masked) to use instead of calling the cloud.
   * Ignored in production builds.
   */
  replay?: () => Promise<{ raw: DeepReviewRaw; label: string } | null>;
  /** Run the lite review straight away, with this reason in its banner (the person chose it). */
  liteOnly?: string;
  /** Why the person chose the lite review (for its summary); defaults to the daily limit. */
  liteCause?: Extract<LiteCause, 'choice' | 'busy' | 'slow'>;
  /** When false, skip the cloud attempt and go straight to the lite review. */
  online?: boolean;
}

/**
 * Reviews the whole masked document in the cloud (ONLY_IN_CLOUD, so the SDK cannot silently fall
 * back to the device). Offline, or on a network failure, a lite review runs on this device instead,
 * with its reason. A busy cloud (429 on every deep model), a slow one (every deep model timed out)
 * and the kill switch stop with their own clear message: they never turn into a lite review on
 * their own. After busy or slow, the person may ask for one (pipeline runLiteAfterDeepError).
 */
async function reviewUnchecked(
  docId: string,
  maskedText: string,
  entityMap: EntityMap,
  gateway: Gateway,
  options: DeepReviewOptions,
): Promise<DeepReview> {
  const lite = async (reason: string, cause: LiteCause, detail?: string) => {
    gateway.recordEvent({
      docId,
      step: 'deepReview',
      promptVersion: `deepReview.${options.promptVersion}`,
      note: detail ? `${reason} ${detail}` : reason,
    });
    return {
      ...(await liteReview(docId, maskedText, entityMap, gateway, { ...options, cause })),
      liteReason: reason,
    };
  };
  if (options.liteOnly) return lite(options.liteOnly, options.liteCause ?? 'choice');
  if (import.meta.env.DEV && options.replay) {
    const recorded = await options.replay();
    if (recorded) {
      gateway.recordEvent({
        docId,
        step: 'deepReview',
        promptVersion: `deepReview.${options.promptVersion}`,
        note: `Replay: ${recorded.label}. No model was called.`,
      });
      return {
        summary: recorded.raw.summary,
        flags: orderFlags(recorded.raw.flags.map((f) => verifyFlag(f, maskedText))),
        missingClauses: recorded.raw.missingClauses,
        negotiationPoints: recorded.raw.negotiationPoints,
        lite: false,
        route: 'IN_CLOUD',
        replay: recorded.label,
      };
    }
  }
  if (options.online === false) return lite('Offline: the review ran on this device.', 'offline');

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
    // A busy cloud (CloudBusyError), the kill switch and every other GatewayError stop here with
    // their own message. Only network-level failures fall back to the on-device lite review.
    if (!(error instanceof CloudDisabledError) && isTransient(error)) {
      const what = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
      try {
        return await lite(
          'Cloud unavailable while online: the review ran on this device.',
          'cloud',
          `(${what})`,
        );
      } catch (liteError) {
        // No on-device model either (another browser): report the cloud failure that happened,
        // not the lite review that could not start.
        if (liteError instanceof DeviceUnavailableError) throw error;
        throw liteError;
      }
    }
    throw error;
  }
  // The deep review is ONLY_IN_CLOUD, so this should not happen; if the SDK ever does it, say so.
  if (res.route === 'ON_DEVICE') {
    return lite(
      'Cloud unavailable while online: the SDK answered on this device, so a lite review ran instead.',
      'cloud',
    );
  }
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

/**
 * Applies the deterministic injection check to a review's flags: a flag that points at a sentence
 * findInjections also found is marked injection; a flag whose explanation claims a hidden
 * instruction the detector did not find is dropped (and the drop is ledgered); others are kept.
 * Model output alone never raises the "hidden instruction" warning.
 */
export function checkInjectionFlags(
  review: DeepReview,
  maskedText: string,
  onDropped?: (count: number) => void,
): DeepReview {
  const hits = findInjections(maskedText);
  let dropped = 0;
  const flags = review.flags.flatMap((f) => {
    if (injectionConfirmed(f, hits)) return [{ ...f, injection: true }];
    if (whyClaimsInjection(f.why)) {
      dropped++;
      return [];
    }
    // A model cannot set the injection mark itself.
    const rest: Flag = { ...f };
    delete rest.injection;
    return [rest];
  });
  if (dropped > 0) onDropped?.(dropped);
  return { ...review, flags };
}

/**
 * Reviews the whole masked document in the cloud (ONLY_IN_CLOUD, so the SDK cannot silently fall
 * back to the device). Offline, or on a network failure, a lite review runs on this device instead,
 * with its reason. Every result passes the deterministic injection check (checkInjectionFlags).
 */
export async function deepReview(
  docId: string,
  maskedText: string,
  entityMap: EntityMap,
  gateway: Gateway,
  options: DeepReviewOptions,
): Promise<DeepReview> {
  const review = await reviewUnchecked(docId, maskedText, entityMap, gateway, options);
  return checkInjectionFlags(review, maskedText, (n) =>
    gateway.recordEvent({
      docId,
      step: review.lite ? 'liteReview' : 'deepReview',
      promptVersion: `deepReview.${options.promptVersion}`,
      note: `Dropped ${n} ${n === 1 ? 'flag' : 'flags'} reporting instructions aimed at AI: the deterministic check found no such text there.`,
    }),
  );
}
