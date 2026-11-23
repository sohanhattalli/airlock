// On-device entity extraction: the mask step (docs/SPEC.md step 3b).
import maskTemplate from '@shared/prompts/mask.v1.txt?raw';
import type { MaskResult } from '@shared/schemas/mask';
import { chunk } from './chunker';
import type { ModelHit } from './entityMap';
import { BudgetError, type Gateway } from './gateway';
import type { Chunk, EntityMap, Route } from './types';

/** The prompt file in use; recorded in every ledger entry for this step. */
export const MASK_PROMPT_VERSION = 'mask.v1';

/** Smallest chunk the re-chunking will go down to before giving up. */
export const MIN_RECHUNK_CHARS = 200;

const EMPTY_MAP = (docId: string): EntityMap => ({ docId, entities: [], shieldLevel: 'basic' });

/**
 * Fills the mask prompt. The chunk only ever goes inside the <<< >>> data block; any delimiter in
 * the chunk is broken up so the text cannot close the block early (AGENTS.md R10).
 */
export function buildMaskPrompt(chunkText: string): string {
  const safe = chunkText.replace(/<<</g, '< < <').replace(/>>>/g, '> > >');
  return maskTemplate.split('{{chunk}}').join(safe);
}

export interface ExtractResult {
  hits: ModelHit[];
  /** Spans the model returned that do not occur in the chunk. Dropped. */
  hallucinated: string[];
  route: Route | null;
  ms: number;
}

/** Keeps spans found in the chunk (exact, then case-insensitive, using the chunk's own text); the rest are hallucinated. */
export function checkSpans(
  chunkText: string,
  result: MaskResult,
): { hits: ModelHit[]; hallucinated: string[] } {
  const hits: ModelHit[] = [];
  const hallucinated: string[] = [];
  const seen = new Set<string>();
  const lower = chunkText.toLowerCase();
  for (const e of result.entities) {
    const span = e.text.trim();
    if (span === '') continue;
    let found: string | null = null;
    if (chunkText.includes(span)) found = span;
    else {
      const i = lower.indexOf(span.toLowerCase());
      if (i >= 0 && chunkText.slice(i, i + span.length).toLowerCase() === span.toLowerCase()) {
        found = chunkText.slice(i, i + span.length);
      }
    }
    if (found === null) {
      hallucinated.push(span);
      continue;
    }
    const key = `${e.type}:${found}`;
    if (!seen.has(key)) {
      seen.add(key);
      hits.push({ text: found, type: e.type });
    }
  }
  return { hits, hallucinated };
}

/** Runs the mask step on one chunk, on-device only, and returns spans that really occur in it. */
export async function extractEntities(
  c: Chunk,
  docId: string,
  gateway: Gateway,
): Promise<ExtractResult> {
  const res = await gateway.runModel({
    docId,
    step: 'mask',
    prompt: buildMaskPrompt(c.text),
    entityMap: EMPTY_MAP(docId),
    allowRaw: true,
    promptVersion: MASK_PROMPT_VERSION,
  });
  return { ...checkSpans(c.text, res.json as MaskResult), route: res.route, ms: res.ms };
}

export interface ChunkReport {
  index: number;
  start: number;
  end: number;
  ms: number;
  route: Route | null;
  error?: unknown;
}

export interface DocumentExtraction {
  hits: ModelHit[];
  hallucinated: string[];
  chunks: ChunkReport[];
  /** True only when every chunk was extracted on-device. */
  complete: boolean;
}

/**
 * Extracts entities from every chunk. A chunk over the on-device budget is re-chunked at half its
 * size (recorded in the ledger) and retried; other failures are reported per chunk.
 */
export async function extractDocument(
  text: string,
  docId: string,
  gateway: Gateway,
  chunkChars: number,
): Promise<DocumentExtraction> {
  const out: DocumentExtraction = { hits: [], hallucinated: [], chunks: [], complete: true };

  async function run(c: Chunk, size: number): Promise<void> {
    try {
      const r = await extractEntities(c, docId, gateway);
      out.hits.push(...r.hits);
      out.hallucinated.push(...r.hallucinated);
      out.chunks.push({
        index: out.chunks.length,
        start: c.start,
        end: c.end,
        ms: r.ms,
        route: r.route,
      });
    } catch (error) {
      const half = Math.floor(size / 2);
      if (error instanceof BudgetError && half >= MIN_RECHUNK_CHARS) {
        const parts = chunk(c.text, half).map((p) => ({
          ...p,
          start: p.start + c.start,
          end: p.end + c.start,
        }));
        gateway.recordEvent({
          docId,
          step: 'mask',
          promptVersion: MASK_PROMPT_VERSION,
          note: `Re-chunked characters ${c.start}-${c.end} (${c.text.length} chars) at ${half} chars into ${parts.length} chunks: ${error.message}`,
        });
        for (const p of parts) await run(p, half);
        return;
      }
      out.complete = false;
      out.chunks.push({
        index: out.chunks.length,
        start: c.start,
        end: c.end,
        ms: 0,
        route: null,
        error,
      });
    }
  }

  for (const c of chunk(text, chunkChars)) await run(c, chunkChars);
  return out;
}
