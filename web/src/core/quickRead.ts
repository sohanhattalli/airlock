// Quick read (docs/SPEC.md step 4): per chunk, PREFER_ON_DEVICE, then a deterministic merge.
import { QUICK_READ_SCHEMAS, type QuickReadChunk } from '@shared/schemas/review';
import { INJECTION_WATCH_OUT, isInjectionWatchOut } from './injection';
import type { Gateway } from './gateway';
import { fillTemplate, getPrompt } from './prompts';
import { normKey } from './text';
import type { Chunk, EntityMap, QuickRead, Route } from './types';

export const MAX_OBLIGATIONS = 5;
export const MAX_WATCH_OUTS = 3;

/**
 * The quick read prompt the app uses. v2 since 2026-11-26: on a MacBook Air M3 (Chrome 158),
 * tenancy-dubai's three sections took 38.4 s on-device with v2 against 122.6 s with v1. The merged
 * result keeps the same caps (5 obligations, 3 watch-outs), which three v2 sections still fill.
 */
export const DEFAULT_QUICK_READ_VERSION = 'v2';

/** The schema for a prompt version; throws if none exists. */
export function quickReadSchema(version: string) {
  const schema = QUICK_READ_SCHEMAS[version];
  if (!schema) throw new Error(`No quick read schema for prompt_version "${version}".`);
  return schema;
}

function dedupe<T>(items: T[], key: (t: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((t) => {
    const k = key(t);
    if (k === '' || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

const PLACEHOLDERS = /\[[A-Z]+_\d+\]/g;

/**
 * Merges per-chunk results in document order. docType is the most frequent value other than
 * "unknown" (earliest wins a tie); dates and money are de-duplicated by normalised value; parties,
 * obligations and watch-outs by lower-cased text, capped at 5 obligations and 3 watch-outs.
 * Filters: a money amount or a date must contain a digit; a date whose label just repeats the
 * date is dropped; a party that is only a role in brackets ("[Tenant]") is dropped; and when the
 * entity map's placeholders are given, any item naming a placeholder not in the map is dropped.
 */
export function mergeQuickReads(
  parts: { result: QuickReadChunk; route: Route | null }[],
  knownPlaceholders?: ReadonlySet<string>,
  /**
   * Whether the deterministic detector (findInjections) found text aimed at AI in the document.
   * A model's watch-out saying so is kept only when it did; when it did, the warning is always shown.
   */
  injectionFound = false,
): QuickRead {
  const ok = (...texts: string[]) =>
    !knownPlaceholders ||
    texts.every((t) => [...t.matchAll(PLACEHOLDERS)].every((m) => knownPlaceholders.has(m[0])));
  const hasDigit = (t: string) => /\d/.test(t);
  const counts = new Map<string, { n: number; first: number; display: string }>();
  parts.forEach(({ result }, i) => {
    const key = normKey(result.docType);
    if (key === '' || key === 'unknown' || !ok(result.docType)) return;
    const c = counts.get(key) ?? { n: 0, first: i, display: result.docType.trim() };
    c.n++;
    counts.set(key, c);
  });
  const best = [...counts.values()].sort((a, b) => b.n - a.n || a.first - b.first)[0];
  const all = parts.map((p) => p.result);
  return {
    docType: best?.display ?? 'unknown',
    parties: dedupe(
      all
        .flatMap((r) => r.parties.map((p) => p.trim()))
        .filter((p) => ok(p) && !(/^\[[^\]]+\]$/.test(p) && !/^\[[A-Z]+_\d+\]$/.test(p))),
      normKey,
    ),
    keyDates: dedupe(
      all
        .flatMap((r) => r.keyDates)
        .filter(
          (d) => hasDigit(d.date) && normKey(d.label) !== normKey(d.date) && ok(d.label, d.date),
        ),
      (d) => normKey(d.date),
    ),
    money: dedupe(
      all.flatMap((r) => r.money).filter((m) => hasDigit(m.amount) && ok(m.label, m.amount)),
      (m) => normKey(m.amount),
    ),
    obligations: dedupe(
      all.flatMap((r) => r.obligations.map((o) => o.trim())).filter((o) => ok(o)),
      (o) => o.toLowerCase(),
    ).slice(0, MAX_OBLIGATIONS),
    watchOuts: dedupe(
      [
        ...(injectionFound ? [INJECTION_WATCH_OUT] : []),
        ...all
          .flatMap((r) => r.watchOuts.map((w) => w.trim()))
          .filter((w) => ok(w) && !isInjectionWatchOut(w)),
      ],
      (w) => w.toLowerCase(),
    ).slice(0, MAX_WATCH_OUTS),
    routes: parts.flatMap((p) => (p.route ? [p.route] : [])),
  };
}

/** Builds the quick read prompt for one masked chunk. */
export function buildQuickReadPrompt(
  chunkText: string,
  version: string,
): { id: string; prompt: string } {
  const { id, text } = getPrompt('quickRead', version);
  return { id, prompt: fillTemplate(text, { chunk: chunkText }) };
}

export interface QuickReadProgress {
  done: number;
  total: number;
  /** The merge of every chunk finished so far. */
  partial: QuickRead;
}

/**
 * Reads masked chunks one at a time (the on-device model takes one request at a time) and reports
 * the merged result after each, so the UI can fill in as results arrive.
 */
export async function quickRead(
  docId: string,
  maskedChunks: Chunk[],
  entityMap: EntityMap,
  gateway: Gateway,
  options: { promptVersion: string; onProgress?: (p: QuickReadProgress) => void },
): Promise<QuickRead> {
  const schema = quickReadSchema(options.promptVersion);
  const known = new Set(entityMap.entities.map((e) => e.placeholder));
  const parts: { result: QuickReadChunk; route: Route | null }[] = [];
  for (const c of maskedChunks) {
    const { id, prompt } = buildQuickReadPrompt(c.text, options.promptVersion);
    const res = await gateway.runModel({
      docId,
      step: 'quickRead',
      prompt,
      entityMap,
      promptVersion: id,
      schema,
    });
    parts.push({ result: res.json as QuickReadChunk, route: res.route });
    options.onProgress?.({
      done: parts.length,
      total: maskedChunks.length,
      partial: mergeQuickReads(parts, known),
    });
  }
  return mergeQuickReads(parts, known);
}

export interface SectionResult {
  result: QuickReadChunk;
  route: Route | null;
}

/**
 * Quick-reads one masked section. With onDeviceOnly it never uses the cloud; that is how it runs
 * before the person has confirmed the masking.
 */
export async function quickReadSection(
  docId: string,
  maskedSection: string,
  entityMap: EntityMap,
  gateway: Gateway,
  options: { promptVersion: string; onDeviceOnly?: boolean },
): Promise<SectionResult> {
  const schema = quickReadSchema(options.promptVersion);
  const { id, prompt } = buildQuickReadPrompt(maskedSection, options.promptVersion);
  const res = await gateway.runModel({
    docId,
    step: 'quickRead',
    prompt,
    entityMap,
    promptVersion: id,
    schema,
    ...(options.onDeviceOnly ? { onDeviceOnly: true } : {}),
  });
  return { result: res.json as QuickReadChunk, route: res.route };
}
