// The receipt (docs/SPEC.md step 8): what left the device, built from the ledger and entity map.
import { normKey } from './text';
import type { EntityMap, EntityType, LedgerEntry, Receipt, Route, Step } from './types';

export type PayloadPartKind = 'instructions' | 'contract' | 'review' | 'question';

export interface PayloadPart {
  kind: PayloadPartKind;
  text: string;
}

const BLOCK = /<<<\n([\s\S]*?)\n>>>/g;

function blockKind(before: string): PayloadPartKind {
  const lines = before.trimEnd().split('\n');
  const label = (lines[lines.length - 1] ?? '').toLowerCase();
  if (label.includes('question')) return 'question';
  if (label.includes('review')) return 'review';
  return 'contract';
}

/**
 * Splits a prompt payload into Airlock's instructions (everything outside the data blocks) and
 * the data blocks, each labelled by the line before it: the masked contract, the earlier review,
 * or the person's question. Joining the parts' text gives back the payload exactly.
 */
export function splitPayload(payload: string): PayloadPart[] {
  const parts: PayloadPart[] = [];
  let last = 0;
  for (const m of payload.matchAll(BLOCK)) {
    const open = m.index + '<<<\n'.length;
    const body = m[1] ?? '';
    parts.push({ kind: 'instructions', text: payload.slice(last, open) });
    parts.push({ kind: blockKind(payload.slice(last, m.index)), text: body });
    last = open + body.length;
  }
  parts.push({ kind: 'instructions', text: payload.slice(last) });
  return parts.filter((p) => p.text.length > 0);
}

function sentByKind(cloud: LedgerEntry[]) {
  let contract = 0;
  let instructions = 0;
  let other = 0;
  for (const e of cloud) {
    for (const p of splitPayload(e.payload)) {
      if (p.kind === 'contract') contract += p.text.length;
      else if (p.kind === 'instructions') instructions += p.text.length;
      else other += p.text.length;
    }
  }
  return {
    contractCharsSent: contract,
    instructionCharsSent: instructions,
    otherCharsSent: other,
    charsSentToCloud: cloud.reduce((a, e) => a + e.charsIn, 0),
  };
}

/**
 * withheldByType counts enabled entities. For entries whose route was IN_CLOUD, the characters
 * sent are split into masked contract text (the headline), instructions and other data; for a
 * payload recorded in full their sum equals charsSentToCloud. routes counts model calls by step
 * and route.
 */
export function buildReceipt(
  docId: string,
  originalText: string,
  entityMap: EntityMap,
  entries: readonly LedgerEntry[],
): Receipt {
  const mine = entries.filter((e) => e.docId === docId);
  const withheldByType: Partial<Record<EntityType, number>> = {};
  for (const e of entityMap.entities)
    if (e.enabled) withheldByType[e.type] = (withheldByType[e.type] ?? 0) + 1;
  const groups = new Map<string, { step: Step; route: Route; count: number }>();
  for (const e of mine) {
    if (e.kind !== 'call' || e.routeUsed === null) continue;
    const key = `${e.step}|${e.routeUsed}`;
    const g = groups.get(key) ?? { step: e.step, route: e.routeUsed, count: 0 };
    g.count++;
    groups.set(key, g);
  }
  const cloud = mine.filter((e) => e.routeUsed === 'IN_CLOUD');
  return {
    shieldLevel: entityMap.shieldLevel,
    withheldByType,
    charsDocument: originalText.length,
    ...sentByKind(cloud),
    unmaskedByChoice: unmaskedByChoice(entityMap, mine, cloud),
    routes: [...groups.values()],
    entries: [...mine],
  };
}

/** Types left visible by default (not by the person's choice), so never counted as unmasked by choice. */
const VISIBLE_BY_DEFAULT: readonly EntityType[] = ['DATE', 'MONEY'];

/**
 * Items the person chose to send unmasked that really reached the cloud: entities they unmasked
 * whose value appears in a cloud payload, plus the "Send anyway" counts in the ledger's events
 * (counted only if anything reached the cloud).
 */
function unmaskedByChoice(
  map: EntityMap,
  entries: readonly LedgerEntry[],
  cloud: readonly LedgerEntry[],
): number {
  if (cloud.length === 0) return 0;
  const sent = normKey(cloud.map((e) => e.payload).join('\n'));
  const unmasked = map.entities.filter(
    (e) =>
      !e.enabled &&
      !VISIBLE_BY_DEFAULT.includes(e.type) &&
      [e.value, ...e.variants].some((v) => normKey(v) !== '' && sent.includes(normKey(v))),
  ).length;
  const chosen = entries.reduce(
    (n, e) => n + (e.kind === 'event' ? (e.unmaskedByChoice ?? 0) : 0),
    0,
  );
  return unmasked + chosen;
}

/** The receipt's label for the masked contract text: "masked", or "masked, except N items you chose to send". */
export function maskedLabel(unmasked: number): string {
  return unmasked === 0
    ? 'masked'
    : `masked, except ${unmasked} ${unmasked === 1 ? 'item' : 'items'} you chose to send`;
}

export interface ReceiptSummary {
  shieldLevel: Receipt['shieldLevel'];
  withheldByType: Receipt['withheldByType'];
  charsDocument: number;
  contractCharsSent: number;
  instructionCharsSent: number;
  otherCharsSent: number;
  charsSentToCloud: number;
  /** Absent in reviews saved before this count existed; read as 0. */
  unmaskedByChoice?: number;
  routes: Receipt['routes'];
  calls: number;
  blocked: number;
}

/** Counts only, safe for Firestore: no payloads, no values, no text (AGENTS.md R4a). */
export function receiptSummary(r: Receipt): ReceiptSummary {
  return {
    shieldLevel: r.shieldLevel,
    withheldByType: { ...r.withheldByType },
    charsDocument: r.charsDocument,
    contractCharsSent: r.contractCharsSent,
    instructionCharsSent: r.instructionCharsSent,
    otherCharsSent: r.otherCharsSent,
    charsSentToCloud: r.charsSentToCloud,
    unmaskedByChoice: r.unmaskedByChoice,
    routes: r.routes.map((g) => ({ ...g })),
    calls: r.entries.filter((e) => e.kind === 'call').length,
    blocked: r.entries.filter((e) => e.kind === 'blocked').length,
  };
}

/** Distinct prompt versions of the model calls (refusals included), in the order first used. */
export function promptVersionsUsed(entries: readonly LedgerEntry[]): string[] {
  return [
    ...new Set(
      entries
        .filter((e) => e.kind !== 'event' && e.promptVersion !== '')
        .map((e) => e.promptVersion),
    ),
  ];
}

/** How many details were kept on the device, from a summary (same count as detailsKeptOnDevice). */
export function detailsKeptFromSummary(s: ReceiptSummary): number {
  return Object.values(s.withheldByType).reduce<number>((a, n) => a + (n ?? 0), 0);
}
