// Helpers shared by the product screens: labels, formatting, small hooks. No components here,
// so React Fast Refresh keeps working in the component files.
import { useEffect, useState } from 'react';
import { chipKind } from '../components/chips';
import type { PipelineState } from '../../core/pipeline';
import type { PayloadPartKind } from '../../core/receipt';
import type { DeepReview, EntityMap, EntityType, Route, ShieldLevel } from '../../core/types';
import { unmaskReview } from '../../core/unmask';
import { useToast } from '../primitives/toastContext';
import type { ChipKind } from '../theme/palette';

/** Where steps ran: On device, Cloud, or Mixed when both. */
export function routeLabel(
  routes: readonly (Route | null)[],
): 'On device' | 'Cloud' | 'Mixed' | null {
  const known = routes.filter((r): r is Route => r !== null);
  if (known.length === 0) return null;
  if (known.every((r) => r === 'ON_DEVICE')) return 'On device';
  if (known.every((r) => r === 'IN_CLOUD')) return 'Cloud';
  return 'Mixed';
}

/** Each shield level's name and its one-line explanation. */
export const SHIELD_TEXT: Record<ShieldLevel, { name: string; line: string }> = {
  full: {
    name: 'Full shield',
    line: 'Gemini Nano on this computer found names, organisations, addresses and ID numbers.',
  },
  basic: {
    name: 'Basic shield',
    line: 'The on-device model was not available, so Airlock masked by pattern: emails, phone numbers, ID and account numbers, addresses and every possible name. No model checked the names, so some may not be names, and a one-word name can slip through.',
  },
};

/** Whole seconds since `running` last became true; ticks once a second while it stays true. */
export function useElapsed(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const start = performance.now();
    const reset = window.setTimeout(() => setSeconds(0), 0);
    const tick = window.setInterval(
      () => setSeconds(Math.round((performance.now() - start) / 1000)),
      1000,
    );
    return () => {
      window.clearTimeout(reset);
      window.clearInterval(tick);
    };
  }, [running]);
  return seconds;
}

/** "12 s" or "1 min 05 s". */
export function formatSeconds(s: number): string {
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

/** Calls handler for a single-key shortcut, ignoring keys typed into fields or with modifiers. */
export function useShortcut(key: string, handler: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== key || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target)) return;
      e.preventDefault();
      handler();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, handler, enabled]);
}

/** Every type a person can choose, with its plain name. */
export const TYPE_NAMES: Record<EntityType, string> = {
  PERSON: 'Person',
  ORG: 'Organisation',
  ADDRESS: 'Address',
  ID: 'ID number',
  EMAIL: 'Email',
  PHONE: 'Phone',
  ACCOUNT: 'Account',
  URL: 'Web address',
  DATE: 'Date',
  MONEY: 'Amount',
};

/** The chip colour family for a type; dates and amounts borrow the ID tint when masked. */
export const kindOf = (t: EntityType): ChipKind => chipKind(t) ?? 'id';

/** The type a selected value most likely is, for "Mask this"; the chip lets the person change it. */
export function guessType(text: string): EntityType {
  if (/@/.test(text)) return 'EMAIL';
  if (/^https?:\/\//i.test(text) || /^www\./i.test(text)) return 'URL';
  const digits = text.replace(/\D/g, '').length;
  if (digits >= 5 && digits / text.replace(/\s/g, '').length > 0.5) return 'ID';
  if (/\b(street|st\.|road|rd\.|avenue|ave|lane|close|flat|unit|apartment|apt)\b/i.test(text))
    return 'ADDRESS';
  if (/\b(ltd|llc|inc|plc|gmbh|limited|corp)\b\.?/i.test(text)) return 'ORG';
  return 'PERSON';
}

/** The plain name of each part of a cloud payload. */
export const PART_LABEL: Record<PayloadPartKind, string> = {
  instructions: 'Airlock’s instructions',
  contract: 'Contract text, masked',
  review: 'Earlier review',
  question: 'Your question, masked',
};

/** The colour coding (left border and text) of each payload part. */
export const PART_STYLE: Record<PayloadPartKind, string> = {
  instructions: 'border-line-strong text-fg-2',
  contract: 'border-accent-ink text-fg',
  review: 'border-cloud-ink text-fg',
  question: 'border-sev-medium text-fg',
};

/** The first enabled person (or any entity) for the restored-name moment. */
export function samplePair(map: EntityMap): { placeholder: string; value: string } | null {
  const e =
    map.entities.find((x) => x.enabled && x.type === 'PERSON') ??
    map.entities.find((x) => x.enabled);
  return e ? { placeholder: e.placeholder, value: e.value } : null;
}

/** Copies text and confirms with a toast; never throws. */
export function useCopy() {
  const toast = useToast();
  return async (text: string, done = 'Copied') => {
    try {
      await navigator.clipboard.writeText(text);
      toast(done);
    } catch {
      toast('Copy failed: select the text and copy it instead');
    }
  };
}

/** Every question worth asking: each flag's "Ask before signing", then the points to raise. */
export function allQuestions(review: DeepReview): string {
  const asks = review.flags.map((f) => f.askBeforeSigning).filter((q) => q.trim() !== '');
  return [...asks, ...review.negotiationPoints].map((q) => `- ${q}`).join('\n');
}

/** Seconds to wait from a CloudBusyError's retry hint ("37s"), 60 when unknown. */
export function busyWait(error: unknown): number {
  const raw = (error as { info?: { retryAfter?: string } } | null)?.info?.retryAfter;
  const n = raw ? Math.ceil(parseFloat(raw)) : NaN;
  return Number.isFinite(n) && n > 0 && n < 600 ? n : 60;
}

/** The review the screen shows, if one is back, with original details restored. */
export function reviewOf(state: PipelineState, map: EntityMap | null): DeepReview | null {
  const r =
    state.status === 'done' ? state.review : state.status === 'reviewing' ? state.review : null;
  return r && map ? unmaskReview(r, map) : null;
}
