// The receipt (docs/SPEC.md step 8): what left the device, built from the ledger and entity map.
import type { EntityMap, EntityType, LedgerEntry, Receipt, Route, Step } from './types';

/**
 * withheldByType counts enabled entities; charsSentToCloud sums charsIn of entries whose route was
 * IN_CLOUD; routes counts model calls by step and route.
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
  return {
    shieldLevel: entityMap.shieldLevel,
    withheldByType,
    charsDocument: originalText.length,
    charsSentToCloud: mine
      .filter((e) => e.routeUsed === 'IN_CLOUD')
      .reduce((a, e) => a + e.charsIn, 0),
    routes: [...groups.values()],
    entries: [...mine],
  };
}

export interface ReceiptSummary {
  shieldLevel: Receipt['shieldLevel'];
  withheldByType: Receipt['withheldByType'];
  charsDocument: number;
  charsSentToCloud: number;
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
    charsSentToCloud: r.charsSentToCloud,
    routes: r.routes.map((g) => ({ ...g })),
    calls: r.entries.filter((e) => e.kind === 'call').length,
    blocked: r.entries.filter((e) => e.kind === 'blocked').length,
  };
}
