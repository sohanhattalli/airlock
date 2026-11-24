// Scores a masked document against its truth file, and writes the lab reports. Pure.
// DATE and MONEY are not scored. Fixtures are fictional, so reports may quote them.
import { findMatches, mask } from '../core/mask';
import { rejectReason } from '../core/spanFilters';
import type { Truth } from '../core/testing/fixtures';
import { findOccurrences, normKey } from '../core/text';
import type { EntityMap, EntityType } from '../core/types';

export const SCORED_TYPES: EntityType[] = [
  'PERSON',
  'ORG',
  'ADDRESS',
  'ID',
  'EMAIL',
  'PHONE',
  'ACCOUNT',
  'URL',
];
const NOT_SCORED: EntityType[] = ['DATE', 'MONEY'];

export type Verdict = 'harmful' | 'harmless' | 'review';

export interface Miss {
  value: string;
  type: EntityType;
  /** Some of its characters were masked. */
  partial: boolean;
  /** The sentence around the first occurrence, as written and as masked. */
  sentence: string;
  maskedSentence: string;
}

export interface FalsePositive {
  /** The text that was masked. */
  text: string;
  /** The entity it was masked as (differs from text when a variant matched). */
  entityValue: string;
  type: EntityType;
  source: string;
  verdict: Verdict;
  reason: string;
}

export interface Score {
  total: number;
  recalled: number;
  perType: { type: EntityType; total: number; recalled: number }[];
  missed: Miss[];
  /** Masked text that overlaps no truth value, one row per distinct text. */
  falsePositives: FalsePositive[];
}

/** The sentence (bounded by . ! ? or a blank line, at most 240 characters each side) around [start, end). */
export function sentenceAround(text: string, start: number, end: number): [number, number] {
  let s = start;
  while (s > 0 && start - s < 240) {
    const before = text.slice(Math.max(0, s - 2), s);
    if (/[.!?]\s/.test(before) || before === '\n\n') break;
    s--;
  }
  let e = end;
  while (e < text.length && e - end < 240) {
    if (text.slice(e, e + 2) === '\n\n') break;
    // A sentence ends at . ! or ? followed by whitespace or the end of the text.
    if (/[.!?]/.test(text.charAt(e)) && /^\s?$/.test(text.charAt(e + 1))) {
      e++;
      break;
    }
    e++;
  }
  return [s, e];
}

/**
 * Harmful: text the span filters forbid (role word, place on its own, date, amount, common word,
 * job title). Harmless: a variant or a part of a true value, or an identifier-like string. Anything
 * else needs a person to review it.
 */
export function classifyFalsePositive(
  text: string,
  entityValue: string,
  type: EntityType,
  truth: Truth,
): { verdict: Verdict; reason: string } {
  const harmful = rejectReason(text, type);
  if (harmful) return { verdict: 'harmful', reason: harmful };
  const truthKeys = truth.entities.map((e) => normKey(e.value));
  const key = normKey(text);
  if (truthKeys.includes(normKey(entityValue)) && key !== normKey(entityValue)) {
    return { verdict: 'harmless', reason: `variant of the true value "${entityValue}"` };
  }
  const related = truthKeys.find((t) => t.includes(key) || key.includes(t));
  if (related) return { verdict: 'harmless', reason: 'part of, or longer than, a true value' };
  if (/\d/.test(text)) return { verdict: 'harmless', reason: 'identifier-like (contains a digit)' };
  return {
    verdict: 'review',
    reason: 'not in the truth file; check whether it identifies someone',
  };
}

/**
 * A truth value counts as recalled only when every letter and digit of every occurrence is
 * covered by a mask. Partial masks count as misses and are flagged.
 */
export function scoreMasking(text: string, truth: Truth, map: EntityMap): Score {
  const src = text.normalize('NFC');
  const covered = new Uint8Array(src.length);
  const matches = findMatches(src, map);
  for (const m of matches) covered.fill(1, m.start, m.end);

  const scored = truth.entities.filter((e) => !NOT_SCORED.includes(e.type));
  const truthSpans: [number, number][] = [];
  const missed: Miss[] = [];
  const perType = new Map<EntityType, { total: number; recalled: number }>();

  for (const e of scored) {
    const occ = findOccurrences(src, e.value);
    truthSpans.push(...occ);
    let full = occ.length > 0;
    let some = false;
    let firstGap: [number, number] | null = null;
    for (const [s, end] of occ) {
      for (let i = s; i < end; i++) {
        if (!/[\p{L}\p{N}]/u.test(src.charAt(i))) continue;
        if (covered[i]) some = true;
        else {
          full = false;
          firstGap ??= [s, end];
        }
      }
    }
    const t = perType.get(e.type) ?? { total: 0, recalled: 0 };
    perType.set(e.type, t);
    t.total++;
    if (full) t.recalled++;
    else {
      const [s, end] = sentenceAround(src, ...(firstGap ?? occ[0] ?? [0, 0]));
      const sentence = src.slice(s, end).trim();
      missed.push({
        value: e.value,
        type: e.type,
        partial: some,
        sentence,
        maskedSentence: mask(sentence, map),
      });
    }
  }

  const fp = new Map<string, FalsePositive>();
  for (const m of matches) {
    if (NOT_SCORED.includes(m.entity.type)) continue;
    if (truthSpans.some(([s, e]) => m.start < e && s < m.end)) continue;
    const matched = src.slice(m.start, m.end);
    const key = normKey(matched);
    if (fp.has(key)) continue;
    fp.set(key, {
      text: matched,
      entityValue: m.entity.value,
      type: m.entity.type,
      source: m.entity.source,
      ...classifyFalsePositive(matched, m.entity.value, m.entity.type, truth),
    });
  }

  return {
    total: scored.length,
    recalled: scored.length - missed.length,
    perType: SCORED_TYPES.flatMap((type) => {
      const t = perType.get(type);
      return t ? [{ type, ...t }] : [];
    }),
    missed,
    falsePositives: [...fp.values()],
  };
}

export interface EvalRow {
  fixture: string;
  promptVersion: string;
  score: Score;
  hallucinated: number;
  /** Spans dropped by the span filters. */
  filtered: number;
  chunkMs: number[];
  totalMs: number;
  shieldLevel: string;
  chunkErrors: number;
}

const pct = (r: number, t: number) => (t === 0 ? '—' : `${((100 * r) / t).toFixed(1)}%`);
const sum = <T>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);

/** A Markdown table with one row per fixture and an overall row (micro-averaged recall). */
export function summaryTable(rows: EvalRow[]): string {
  const head = [
    'Fixture',
    'Prompt',
    'Recall',
    ...SCORED_TYPES,
    'Missed',
    'False pos.',
    'Harmful FP',
    'Filtered',
    'Halluc.',
    'Chunks',
    'Avg chunk s',
    'Total s',
    'Shield',
  ];
  const lines = [`| ${head.join(' | ')} |`, `|${head.map(() => ' --- ').join('|')}|`];
  const typeCell = (rs: EvalRow[], type: EntityType) => {
    const t = rs.flatMap((r) => r.score.perType.filter((p) => p.type === type));
    return pct(
      sum(t, (x) => x.recalled),
      sum(t, (x) => x.total),
    );
  };
  const row = (label: string, rs: EvalRow[]) => {
    const total = sum(rs, (r) => r.score.total);
    const recalled = sum(rs, (r) => r.score.recalled);
    const chunks = rs.flatMap((r) => r.chunkMs);
    const avg = chunks.length ? sum(chunks, (x) => x) / chunks.length / 1000 : 0;
    return `| ${[
      label,
      [...new Set(rs.map((r) => r.promptVersion))].join('/'),
      `${pct(recalled, total)} (${recalled}/${total})`,
      ...SCORED_TYPES.map((t) => typeCell(rs, t)),
      sum(rs, (r) => r.score.missed.length),
      sum(rs, (r) => r.score.falsePositives.length),
      sum(rs, (r) => r.score.falsePositives.filter((f) => f.verdict === 'harmful').length),
      sum(rs, (r) => r.filtered),
      sum(rs, (r) => r.hallucinated),
      chunks.length,
      avg.toFixed(1),
      (sum(rs, (r) => r.totalMs) / 1000).toFixed(1),
      [...new Set(rs.map((r) => r.shieldLevel))].join('/'),
    ].join(' | ')} |`;
  };
  for (const r of rows) lines.push(row(r.fixture, [r]));
  if (rows.length > 1) lines.push(row('**All**', rows));
  return lines.join('\n');
}

export interface DetailInput extends EvalRow {
  hallucinatedSpans: string[];
  filteredSpans: { text: string; reason: string }[];
  /** mask.v2 only: spans dropped because they contain a placeholder. */
  placeholderSpans: string[];
  /** Address pieces joined into one span. */
  joined: { from: string[]; to: string }[];
}

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ');

/** Markdown with every miss (and its sentence) and every false positive grouped by type, for pasting back. */
export function detailReport(rows: DetailInput[]): string {
  const out: string[] = [summaryTable(rows), ''];
  for (const r of rows) {
    out.push(`## ${r.fixture} (${r.promptVersion})`, '');
    out.push(`### Missed (${r.score.missed.length})`);
    for (const m of r.score.missed) {
      out.push(`- **${m.type}** "${m.value}"${m.partial ? ' (partly masked)' : ''}`);
      out.push(`  - Sentence: ${cell(m.sentence)}`);
      out.push(`  - Masked:   ${cell(m.maskedSentence)}`);
    }
    out.push('', `### False positives (${r.score.falsePositives.length})`);
    const byType = new Map<EntityType, FalsePositive[]>();
    for (const f of r.score.falsePositives) byType.set(f.type, [...(byType.get(f.type) ?? []), f]);
    for (const [type, list] of byType) {
      out.push(`- ${type}`);
      for (const f of list) {
        const via = f.text === f.entityValue ? '' : ` (as "${f.entityValue}")`;
        out.push(`  - ${f.verdict.toUpperCase()}: "${f.text}"${via}, ${f.source}; ${f.reason}`);
      }
    }
    out.push('', `### Filtered spans (${r.filteredSpans.length})`);
    for (const f of r.filteredSpans) out.push(`- "${f.text}": ${f.reason}`);
    out.push('', `### Addresses joined (${r.joined.length})`);
    for (const j of r.joined) out.push(`- ${j.from.map((f) => `"${f}"`).join(' + ')} → "${j.to}"`);
    out.push('', `### Spans dropped for containing a placeholder (${r.placeholderSpans.length})`);
    for (const p of r.placeholderSpans) out.push(`- "${p}"`);
    out.push('', `### Hallucinated spans (${r.hallucinatedSpans.length})`);
    for (const h of r.hallucinatedSpans) out.push(`- "${h}"`);
    out.push('');
  }
  return out.join('\n');
}
