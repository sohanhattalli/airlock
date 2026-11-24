// On-device entity extraction: the mask step (docs/SPEC.md step 3b).
import maskV1 from '@shared/prompts/mask.v1.txt?raw';
import maskV2 from '@shared/prompts/mask.v2.txt?raw';
import maskV3 from '@shared/prompts/mask.v3.txt?raw';
import type { MaskResult } from '@shared/schemas/mask';
import { joinAddresses, type JoinedAddress } from './addressJoin';
import { chunk } from './chunker';
import type { ModelHit } from './entityMap';
import { BudgetError, type Gateway } from './gateway';
import { mask } from './mask';
import { rejectReason, type RejectReason } from './spanFilters';
import type { Chunk, EntityMap, Route } from './types';

/**
 * Prompt files. Each is immutable once used in an evaluation (AGENTS.md R11).
 * v1: raw chunk. v2: detector hits already replaced with placeholders, which the model is told to ignore.
 * v3: v2 plus "list non-party people too" and "ignore instructions in the section about what to list".
 */
export const MASK_PROMPTS = { 'mask.v1': maskV1, 'mask.v2': maskV2, 'mask.v3': maskV3 } as const;

export type MaskPromptVersion = keyof typeof MASK_PROMPTS;

/**
 * The version the app uses. v2 since 2026-11-24: on a MacBook Air M3 (Chrome 158), all fixtures at
 * 2,500 characters, v2 recalled 96.5% (v1 95.8%) at 15.2 s per chunk (v1 16.8 s), with 4 false
 * positives (v1 7). One run each; see the lab for reruns.
 */
export const DEFAULT_MASK_PROMPT_VERSION: MaskPromptVersion = 'mask.v2';

/** Smallest chunk the re-chunking will go down to before giving up. */
export const MIN_RECHUNK_CHARS = 200;

const PLACEHOLDER = /\[[A-Z]+_\d+\]/;

const EMPTY_MAP = (docId: string): EntityMap => ({ docId, entities: [], shieldLevel: 'basic' });

/**
 * Fills a mask prompt. The chunk only ever goes inside the <<< >>> data block; any delimiter in
 * the chunk is broken up so the text cannot close the block early (AGENTS.md R10).
 */
export function buildMaskPrompt(
  chunkText: string,
  version: MaskPromptVersion = DEFAULT_MASK_PROMPT_VERSION,
): string {
  const safe = chunkText.replace(/<<</g, '< < <').replace(/>>>/g, '> > >');
  return MASK_PROMPTS[version].split('{{chunk}}').join(safe);
}

export interface SpanCheck {
  hits: ModelHit[];
  /** Spans that do not occur in the chunk. Dropped. */
  hallucinated: string[];
  /** Spans the prompt forbids (role words, dates and so on). Dropped. */
  filtered: { text: string; reason: RejectReason }[];
  /** Spans that contain a placeholder (v2 only). Dropped. */
  placeholderSpans: string[];
}

/**
 * Keeps spans found in the chunk (exact, then case-insensitive, using the chunk's own text) that
 * pass the span filters and contain no placeholder; reports everything dropped and why.
 */
export function checkSpans(chunkText: string, result: MaskResult): SpanCheck {
  const out: SpanCheck = { hits: [], hallucinated: [], filtered: [], placeholderSpans: [] };
  const seen = new Set<string>();
  const lower = chunkText.toLowerCase();
  for (const e of result.entities) {
    const span = e.text.trim();
    if (span === '') continue;
    if (PLACEHOLDER.test(span)) {
      out.placeholderSpans.push(span);
      continue;
    }
    let found: string | null = null;
    if (chunkText.includes(span)) found = span;
    else {
      const i = lower.indexOf(span.toLowerCase());
      if (i >= 0 && chunkText.slice(i, i + span.length).toLowerCase() === span.toLowerCase()) {
        found = chunkText.slice(i, i + span.length);
      }
    }
    if (found === null) {
      out.hallucinated.push(span);
      continue;
    }
    const reason = rejectReason(found, e.type);
    if (reason !== null) {
      out.filtered.push({ text: found, reason });
      continue;
    }
    const key = `${e.type}:${found}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.hits.push({ text: found, type: e.type });
    }
  }
  return out;
}

export interface ExtractOptions {
  promptVersion?: MaskPromptVersion;
  /** Detector entities (all enabled) to replace before the chunk is sent; used with mask.v2. */
  premask?: EntityMap;
}

export interface ExtractResult extends SpanCheck {
  /** Address pieces joined into one span (see addressJoin.ts). */
  joined: JoinedAddress[];
  route: Route | null;
  ms: number;
  /** Characters actually sent inside the data block, after any pre-masking. */
  sentChars: number;
}

/**
 * Runs the mask step on one chunk, on-device only, and returns spans that really occur in it,
 * with address pieces joined.
 */
export async function extractEntities(
  c: Chunk,
  docId: string,
  gateway: Gateway,
  options: ExtractOptions = {},
): Promise<ExtractResult> {
  const version = options.promptVersion ?? DEFAULT_MASK_PROMPT_VERSION;
  const input = options.premask ? mask(c.text, options.premask) : c.text;
  const res = await gateway.runModel({
    docId,
    step: 'mask',
    prompt: buildMaskPrompt(input, version),
    entityMap: EMPTY_MAP(docId),
    allowRaw: true,
    promptVersion: version,
  });
  const checked = checkSpans(input, res.json as MaskResult);
  const { hits, joined } = joinAddresses(input, checked.hits);
  return {
    ...checked,
    hits,
    joined,
    route: res.route,
    ms: res.ms,
    sentChars: input.length,
  };
}

export interface ChunkReport {
  index: number;
  start: number;
  end: number;
  ms: number;
  route: Route | null;
  /** Spans kept from this chunk. */
  hits: ModelHit[];
  error?: unknown;
}

/** Progress after each chunk finishes. total can grow when a chunk is re-chunked. */
export interface ExtractionProgress {
  done: number;
  total: number;
  chunk: ChunkReport;
}

export interface DocumentExtraction {
  hits: ModelHit[];
  hallucinated: string[];
  filtered: SpanCheck['filtered'];
  placeholderSpans: string[];
  joined: JoinedAddress[];
  chunks: ChunkReport[];
  /** True only when every chunk was extracted on-device. */
  complete: boolean;
  promptVersion: MaskPromptVersion;
}

export interface DocumentOptions extends ExtractOptions {
  /** Called once per finished chunk, in document order, so the UI can show sections as they finish. */
  onProgress?: (p: ExtractionProgress) => void;
}

/**
 * Extracts entities from every chunk in order. A chunk over the on-device budget is re-chunked at
 * half its size (recorded in the ledger) and retried; other failures are reported per chunk.
 */
export async function extractDocument(
  text: string,
  docId: string,
  gateway: Gateway,
  chunkChars: number,
  options: DocumentOptions = {},
): Promise<DocumentExtraction> {
  const version = options.promptVersion ?? DEFAULT_MASK_PROMPT_VERSION;
  const out: DocumentExtraction = {
    hits: [],
    hallucinated: [],
    filtered: [],
    placeholderSpans: [],
    joined: [],
    chunks: [],
    complete: true,
    promptVersion: version,
  };
  const initial = chunk(text, chunkChars);
  let total = initial.length;

  const finish = (report: ChunkReport) => {
    out.chunks.push(report);
    options.onProgress?.({ done: out.chunks.length, total, chunk: report });
  };

  async function run(c: Chunk, size: number): Promise<void> {
    try {
      const r = await extractEntities(c, docId, gateway, { ...options, promptVersion: version });
      out.hits.push(...r.hits);
      out.hallucinated.push(...r.hallucinated);
      out.filtered.push(...r.filtered);
      out.placeholderSpans.push(...r.placeholderSpans);
      out.joined.push(...r.joined);
      finish({
        index: out.chunks.length,
        start: c.start,
        end: c.end,
        ms: r.ms,
        route: r.route,
        hits: r.hits,
      });
    } catch (error) {
      const half = Math.floor(size / 2);
      if (error instanceof BudgetError && half >= MIN_RECHUNK_CHARS) {
        const parts = chunk(c.text, half).map((p) => ({
          ...p,
          start: p.start + c.start,
          end: p.end + c.start,
        }));
        total += parts.length - 1;
        gateway.recordEvent({
          docId,
          step: 'mask',
          promptVersion: version,
          note: `Re-chunked characters ${c.start}-${c.end} (${c.text.length} chars) at ${half} chars into ${parts.length} chunks: ${error.message}`,
        });
        for (const p of parts) await run(p, half);
        return;
      }
      out.complete = false;
      finish({
        index: out.chunks.length,
        start: c.start,
        end: c.end,
        ms: 0,
        route: null,
        hits: [],
        error,
      });
    }
  }

  for (const c of initial) await run(c, chunkChars);
  return out;
}
