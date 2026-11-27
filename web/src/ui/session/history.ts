// The History list, kept in this browser. Only safe fields: a title chosen by Airlock (a sample's
// name or "Pasted contract"), the document type from the quick read, dates, the shield level and
// flag counts. No contract text, names or values (AGENTS.md R4a).
import type { ShieldLevel } from '../../core/types';

export interface HistoryItem {
  id: string;
  title: string;
  docType: string;
  createdAt: number;
  shieldLevel: ShieldLevel;
  flags: { high: number; medium: number; low: number };
  lite: boolean;
}

const KEY = 'airlock-history';
const listeners = new Set<() => void>();
let cache: HistoryItem[] | null = null;

function read(): HistoryItem[] {
  if (cache) return cache;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    cache = Array.isArray(raw) ? (raw as HistoryItem[]) : [];
  } catch {
    cache = [];
  }
  return cache;
}

function write(items: HistoryItem[]) {
  cache = items;
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // Storage blocked: the list still works for this tab.
  }
  for (const l of listeners) l();
}

/** Past reviews, newest first. */
export function listHistory(): HistoryItem[] {
  return read();
}

/** Adds or replaces an item, keeping the 50 newest. */
export function addHistory(item: HistoryItem): void {
  write([item, ...read().filter((i) => i.id !== item.id)].slice(0, 50));
}

/** Removes every item from this browser. */
export function clearHistory(): void {
  write([]);
}

/** Calls the listener on every change; returns an unsubscribe function. */
export function subscribeHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
