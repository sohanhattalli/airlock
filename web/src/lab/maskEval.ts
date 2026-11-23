// Scores a masked document against its truth file. Pure. DATE and MONEY are not scored.
import { findMatches } from '../core/mask';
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

export interface Score {
  total: number;
  recalled: number;
  perType: { type: EntityType; total: number; recalled: number }[];
  /** Truth values not fully masked. partial = some of their characters were masked. */
  missed: { value: string; type: EntityType; partial: boolean }[];
  /** Masked values that overlap no truth value. */
  falsePositives: { value: string; type: EntityType; source: string }[];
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
  const missed: Score['missed'] = [];
  const perType = new Map<EntityType, { total: number; recalled: number }>(
    SCORED_TYPES.map((t) => [t, { total: 0, recalled: 0 }]),
  );

  for (const e of scored) {
    const occ = findOccurrences(src, e.value);
    truthSpans.push(...occ);
    let full = occ.length > 0;
    let some = false;
    for (const [s, end] of occ) {
      for (let i = s; i < end; i++) {
        if (!/[\p{L}\p{N}]/u.test(src.charAt(i))) continue;
        if (covered[i]) some = true;
        else full = false;
      }
    }
    const t = perType.get(e.type) ?? { total: 0, recalled: 0 };
    perType.set(e.type, t);
    t.total++;
    if (full) t.recalled++;
    else missed.push({ value: e.value, type: e.type, partial: some });
  }

  const fp = new Map<string, Score['falsePositives'][number]>();
  for (const m of matches) {
    if (NOT_SCORED.includes(m.entity.type)) continue;
    if (truthSpans.some(([s, e]) => m.start < e && s < m.end)) continue;
    fp.set(normKey(m.entity.value), {
      value: m.entity.value,
      type: m.entity.type,
      source: m.entity.source,
    });
  }

  const recalled = scored.length - missed.length;
  return {
    total: scored.length,
    recalled,
    perType: SCORED_TYPES.map((type) => ({
      type,
      ...(perType.get(type) ?? { total: 0, recalled: 0 }),
    })).filter((t) => t.total > 0),
    missed,
    falsePositives: [...fp.values()],
  };
}

export interface EvalRow {
  fixture: string;
  score: Score;
  hallucinated: number;
  chunkMs: number[];
  totalMs: number;
  shieldLevel: string;
  chunkErrors: number;
}

const pct = (r: number, t: number) => (t === 0 ? '—' : `${((100 * r) / t).toFixed(1)}%`);

/** A Markdown table with one row per fixture and an overall row (micro-averaged recall). */
export function summaryTable(rows: EvalRow[]): string {
  const head = [
    'Fixture',
    'Recall',
    ...SCORED_TYPES,
    'Missed',
    'False pos.',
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
      t.reduce((a, b) => a + b.recalled, 0),
      t.reduce((a, b) => a + b.total, 0),
    );
  };
  const row = (label: string, rs: EvalRow[]) => {
    const total = rs.reduce((a, r) => a + r.score.total, 0);
    const recalled = rs.reduce((a, r) => a + r.score.recalled, 0);
    const chunks = rs.flatMap((r) => r.chunkMs);
    const avg = chunks.length ? chunks.reduce((a, b) => a + b, 0) / chunks.length / 1000 : 0;
    return `| ${[
      label,
      `${pct(recalled, total)} (${recalled}/${total})`,
      ...SCORED_TYPES.map((t) => typeCell(rs, t)),
      rs.reduce((a, r) => a + r.score.missed.length, 0),
      rs.reduce((a, r) => a + r.score.falsePositives.length, 0),
      rs.reduce((a, r) => a + r.hallucinated, 0),
      chunks.length,
      avg.toFixed(1),
      (rs.reduce((a, r) => a + r.totalMs, 0) / 1000).toFixed(1),
      [...new Set(rs.map((r) => r.shieldLevel))].join('/'),
    ].join(' | ')} |`;
  };
  for (const r of rows) lines.push(row(r.fixture, [r]));
  if (rows.length > 1) lines.push(row('**All**', rows));
  return lines.join('\n');
}
