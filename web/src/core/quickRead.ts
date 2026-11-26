// Quick read (docs/SPEC.md step 4): per chunk, PREFER_ON_DEVICE, then a deterministic merge.
import { QUICK_READ_SCHEMAS, type QuickReadChunk } from '@shared/schemas/review';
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

/**
 * Merges per-chunk results in document order. docType is the most frequent value other than
 * "unknown" (earliest wins a tie); dates and money are de-duplicated by normalised value; parties,
 * obligations and watch-outs by lower-cased text, capped at 5 obligations and 3 watch-outs.
 */
export function mergeQuickReads(
  parts: { result: QuickReadChunk; route: Route | null }[],
): QuickRead {
  const counts = new Map<string, { n: number; first: number; display: string }>();
  parts.forEach(({ result }, i) => {
    const key = normKey(result.docType);
    if (key === '' || key === 'unknown') return;
    const c = counts.get(key) ?? { n: 0, first: i, display: result.docType.trim() };
    c.n++;
    counts.set(key, c);
  });
  const best = [...counts.values()].sort((a, b) => b.n - a.n || a.first - b.first)[0];
  const all = parts.map((p) => p.result);
  return {
    docType: best?.display ?? 'unknown',
    parties: dedupe(
      all.flatMap((r) => r.parties.map((p) => p.trim())),
      normKey,
    ),
    keyDates: dedupe(
      all.flatMap((r) => r.keyDates),
      (d) => normKey(d.date),
    ),
    money: dedupe(
      all.flatMap((r) => r.money),
      (m) => normKey(m.amount),
    ),
    obligations: dedupe(
      all.flatMap((r) => r.obligations.map((o) => o.trim())),
      (o) => o.toLowerCase(),
    ).slice(0, MAX_OBLIGATIONS),
    watchOuts: dedupe(
      all.flatMap((r) => r.watchOuts.map((w) => w.trim())),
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
      partial: mergeQuickReads(parts),
    });
  }
  return mergeQuickReads(parts);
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
