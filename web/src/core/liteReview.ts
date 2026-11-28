// Lite review (docs/SPEC.md step 5, offline): per chunk, ONLY_ON_DEVICE, at most two flags each.
import { LITE_REVIEW_SCHEMAS, type LiteReviewRaw } from '@shared/schemas/review';
import { chunk } from './chunker';
import { extractDefinedRoles, undefinedRolesIn } from './definedRoles';
import { OutputGuardError, type Gateway } from './gateway';
import { fillTemplate, getPrompt } from './prompts';
import { findLeaks } from './mask';
import { checkQuote, normaliseQuote } from './quoteCheck';
import type { DeepReview, EntityMap, Flag, QuickRead, Severity } from './types';

export const MAX_FLAGS = 10;
/** A lite review shows at most six flags, highest severity first. */
export const MAX_LITE_FLAGS = 6;
/**
 * liteReview.v3: only the roles the contract defines (passed in a data block), "you" for an
 * unnamed signer, zero flags allowed, a wider boilerplate list. v2 stays available.
 */
export const DEFAULT_LITE_REVIEW_VERSION = 'v3';
const ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

/** Flags sorted high to low (stable), de-duplicated by normalised quote, capped at the limit (ten by default). */
export function orderFlags(flags: Flag[], limit = MAX_FLAGS): Flag[] {
  const seen = new Set<string>();
  return flags
    .filter((f) => {
      const k = normaliseQuote(f.clauseQuote).toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((f, i) => ({ f, i }))
    .sort((a, b) => ORDER[a.f.severity] - ORDER[b.f.severity] || a.i - b.i)
    .map(({ f }) => f)
    .slice(0, limit);
}

/** Runs the quote check on a flag and records the result on it. */
export function verifyFlag(
  flag: { clauseQuote: string; severity: Severity; why: string; askBeforeSigning: string },
  maskedDoc: string,
): Flag {
  const q = checkQuote(flag.clauseQuote, maskedDoc);
  return {
    ...flag,
    clauseQuote: q.quote,
    quoteVerified: q.verified,
    ...(q.repaired ? { quoteRepaired: true } : {}),
  };
}

/**
 * Why a lite review ran instead of the cloud review: "offline" (no connection), "cloud" (online,
 * but the cloud review failed), or "choice" (the daily cloud limit was reached and the person
 * asked for it).
 */
/**
 * Why a lite review ran. choice: the daily cloud limit, then the person asked for it. busy and
 * slow: every deep model answered 429 per-minute or timed out, then the person asked for it.
 */
export type LiteCause = 'offline' | 'cloud' | 'choice' | 'busy' | 'slow';

const LITE_NOTE: Record<LiteCause, string> = {
  offline:
    'This is a lite review made on this device without a connection, so it is shorter than a full review.',
  cloud:
    'The cloud review could not be completed, so this lite review was made on this device instead. It is shorter than a full review.',
  choice:
    'Today’s cloud review limit was reached, so this lite review was made on this device at your request. It is shorter than a full review.',
  busy: 'The cloud review was busy, so this lite review was made on this device at your request. It is shorter than a full review.',
  slow: 'The cloud review did not answer in time, so this lite review was made on this device at your request. It is shorter than a full review.',
};

/** A plain summary built only from the quick read; its last sentence states the lite review's actual cause. */
export function summaryFromQuickRead(qr: QuickRead | undefined, cause: LiteCause): string {
  const note = LITE_NOTE[cause];
  if (!qr) return note;
  const parts = [
    qr.docType !== 'unknown'
      ? `This looks like a ${qr.docType}.`
      : 'The type of document is unclear.',
  ];
  if (qr.parties.length > 0) parts.push(`It involves ${qr.parties.join(', ')}.`);
  if (qr.keyDates.length > 0)
    parts.push(`Key dates: ${qr.keyDates.map((d) => `${d.label} (${d.date})`).join('; ')}.`);
  if (qr.money.length > 0)
    parts.push(`Amounts: ${qr.money.map((m) => `${m.label} (${m.amount})`).join('; ')}.`);
  parts.push(note);
  return parts.join(' ');
}

/** Builds the lite review prompt for one masked chunk. */
export function buildLitePrompt(
  chunkText: string,
  version: string,
  roles: string[] = [],
): { id: string; prompt: string } {
  const { id, text } = getPrompt('liteReview', version);
  // Versions with a Roles block get the contract's own roles, one per line, as data.
  const values: Record<string, string> = { chunk: chunkText };
  if (text.includes('{{roles}}'))
    values.roles = roles.length > 0 ? roles.join('\n') : '(none defined)';
  return { id, prompt: fillTemplate(text, values) };
}

/**
 * For liteReview.v2: "why" must name people only by role, so a placeholder or an original value in
 * it breaks the rule (the gateway then retries once). Quotes may contain placeholders.
 */
export function liteWhyGuard(entityMap: EntityMap) {
  return (json: unknown): string | null => {
    for (const f of (json as LiteReviewRaw).flags ?? []) {
      const p = /\[[A-Z]+_\d+\]/.exec(f.why);
      if (p) return `placeholder ${p[0]} in "why"; roles only`;
      if (findLeaks(f.why, entityMap).length > 0)
        return 'a name or other original value in "why"; roles only';
    }
    return null;
  };
}

/** Reviews the masked document section by section on-device and returns a DeepReview with lite = true. */
export async function liteReview(
  docId: string,
  maskedText: string,
  entityMap: EntityMap,
  gateway: Gateway,
  options: {
    chunkChars: number;
    quickRead?: QuickRead | Promise<QuickRead>;
    /** Defaults to DEFAULT_LITE_REVIEW_VERSION. */
    liteVersion?: string;
    /** Why the lite review is running; sets the summary's last sentence. */
    cause: LiteCause;
  },
): Promise<DeepReview> {
  // Never use the on-device model while the quick read is still using it: wait for it first. If
  // it failed, the pipeline reports that failure itself; the summary then uses the generic note.
  const quickRead = await Promise.resolve(options.quickRead).catch(() => undefined);
  const version = options.liteVersion ?? DEFAULT_LITE_REVIEW_VERSION;
  const schema = LITE_REVIEW_SCHEMAS[version];
  if (!schema) throw new Error(`No lite review schema for version "${version}".`);
  const flags: Flag[] = [];
  const roles = extractDefinedRoles(maskedText);
  for (const c of chunk(maskedText, options.chunkChars)) {
    const { id, prompt } = buildLitePrompt(c.text, version, roles);
    let res;
    try {
      res = await gateway.runModel({
        docId,
        step: 'liteReview',
        prompt,
        entityMap,
        promptVersion: id,
        schema,
        ...(version !== 'v1' ? { guard: liteWhyGuard(entityMap) } : {}),
      });
    } catch (error) {
      // Wording that breaks the roles rule twice costs that section's flags, not the whole review.
      if (!(error instanceof OutputGuardError)) throw error;
      gateway.recordEvent({
        docId,
        step: 'liteReview',
        promptVersion: id,
        note: `Dropped section ${c.index + 1}'s flags: ${error.message}`,
      });
      continue;
    }
    for (const f of (res.json as LiteReviewRaw).flags.slice(0, 2)) {
      // A "why" that names a role this contract does not define is wrong about who is who.
      const stray = version === 'v1' || version === 'v2' ? [] : undefinedRolesIn(f.why, roles);
      if (stray.length > 0) {
        gateway.recordEvent({
          docId,
          step: 'liteReview',
          promptVersion: id,
          note: `Dropped a flag in section ${c.index + 1}: "why" names ${stray.map((r) => `"${r}"`).join(', ')}, not a role this contract defines (${roles.join(', ') || 'none'}).`,
        });
        continue;
      }
      flags.push(verifyFlag({ ...f, askBeforeSigning: '' }, maskedText));
    }
  }
  return {
    summary: summaryFromQuickRead(quickRead, options.cause),
    flags: orderFlags(flags, MAX_LITE_FLAGS),
    missingClauses: [],
    negotiationPoints: [],
    lite: true,
    route: 'ON_DEVICE',
  };
}
