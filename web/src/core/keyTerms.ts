// The quick read's parties line, key dates and deadlines, built in code from the contract text and
// the entity map. Pure. No model is asked for parties, deadlines or any date arithmetic.
import { extractDefinedRoles } from './definedRoles';
import { findMatches } from './mask';
import type { EntityMap, QuickRead } from './types';

// ---------- parties ----------

export interface Party {
  /** The role in sentence case, for example "Managing agent". */
  role: string;
  /** The party's name as written in the document (local display only). */
  value: string;
  entityId: string;
}

const NOT_PARTY_LABELS = new Set([
  'witness',
  'name',
  'signature',
  'signed',
  'date',
  'email',
  'telephone',
  'phone',
  'mobile',
  'address',
  'office address',
  'title',
  'position',
  're',
  'subject',
  'attention',
]);

const PARTY_ROLE =
  /\b(landlord|tenant|lessor|lessee|employer|employee|client|freelancer|consultant|contractor|company|agent|manager|member|cooperative|licensor|licensee|buyer|seller|supplier|customer|guarantor|provider)\b/i;

const sentenceCase = (role: string) =>
  role
    .split(' ')
    .map((w, i) =>
      i === 0 ? (w[0] ?? '').toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase(),
    )
    .join(' ');

/**
 * The contract's parties as "role: name", in order of appearance, from three patterns: a line
 * label ("1.1 Landlord: Khalid…"), a definition ("Tenant" means Rosa…) and a defined term after a
 * name (Halden & Rowe Ltd, … (the "Employer")). A role counts only when a person or organisation
 * from the entity map stands right there, so bare role words never appear. Banks and witnesses
 * are never parties.
 */
export function contractParties(text: string, map: EntityMap): Party[] {
  const src = text.normalize('NFC');
  const all: EntityMap = { ...map, entities: map.entities.map((e) => ({ ...e, enabled: true })) };
  const byId = new Map(map.entities.map((e) => [e.id, e]));
  const hits = findMatches(src, all)
    .filter((m) => m.entity.type === 'PERSON' || m.entity.type === 'ORG')
    .map((m) => ({ ...m, entity: byId.get(m.entity.id) ?? m.entity }));
  const defined = new Set(extractDefinedRoles(src).map((r) => r.toLowerCase()));
  const isRole = (r: string) =>
    !NOT_PARTY_LABELS.has(r.toLowerCase()) &&
    !/witness/i.test(r) &&
    (defined.has(r.toLowerCase()) || PARTY_ROLE.test(r));
  const at = (pos: number) => {
    const skip = /^[\s"“]*/.exec(src.slice(pos))?.[0].length ?? 0;
    return hits.find((h) => h.start === pos + skip);
  };
  const firstIn = (a: number, b: number) => hits.find((h) => h.start >= a && h.end <= b);

  const found: { role: string; hit: (typeof hits)[number]; pos: number }[] = [];
  for (const m of src.matchAll(
    /^[ \t]*(?:\(?[\d.]+\)?[ \t]*)?([A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+){0,2})[ \t]*:[ \t]*/gmu,
  )) {
    const hit = at(m.index + m[0].length);
    if (hit && isRole(m[1] ?? '')) found.push({ role: m[1] ?? '', hit, pos: m.index });
  }
  for (const m of src.matchAll(/["“]([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*){0,2})["”]\s+means\s+/gu)) {
    const hit = at(m.index + m[0].length);
    if (hit && isRole(m[1] ?? '')) found.push({ role: m[1] ?? '', hit, pos: m.index });
  }
  let segmentStart = 0;
  for (const m of src.matchAll(
    /\(\s*(?:the|each|each a|an?)\s+["“]([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*){0,2})["”]\s*\)/gu,
  )) {
    const lineStart = src.lastIndexOf('\n', m.index) + 1;
    const hit = firstIn(Math.max(lineStart, segmentStart), m.index);
    segmentStart = m.index + m[0].length;
    if (hit && isRole(m[1] ?? '')) found.push({ role: m[1] ?? '', hit, pos: hit.start });
  }

  const out: Party[] = [];
  for (const f of found.sort((a, b) => a.pos - b.pos)) {
    const e = f.hit.entity;
    if (e.type === 'ORG' && /\bbank\b/i.test(e.value)) continue;
    const role = sentenceCase(f.role);
    if (out.some((p) => p.role === role || p.entityId === e.id)) continue;
    out.push({ role, value: src.slice(f.hit.start, f.hit.end), entityId: e.id });
  }
  return out;
}

// ---------- dates ----------

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];
const MONTH = MONTHS.join('|');
const DATE_SOURCE = `(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${MONTH})\\s+\\d{4}|(?:${MONTH})\\s+\\d{1,2}(?:st|nd|rd|th)?,?\\s+\\d{4})`;

/** A calendar date ("15 January 2027", "February 1, 2027") as UTC midnight ms, or null. */
export function parseCalendarDate(s: string): number | null {
  const a = new RegExp(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH})\\s+(\\d{4})`, 'i').exec(s);
  const b = new RegExp(`(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})`, 'i').exec(s);
  const [day, month, year] = a
    ? [Number(a[1]), a[2] ?? '', Number(a[3])]
    : b
      ? [Number(b[2]), b[1] ?? '', Number(b[3])]
      : [0, '', 0];
  const m = MONTHS.indexOf(month.toLowerCase());
  if (m < 0 || day < 1 || day > 31) return null;
  const t = Date.UTC(year, m, day);
  return new Date(t).getUTCDate() === day ? t : null;
}

/** "18 July 2027". */
export function formatDate(ms: number): string {
  const d = new Date(ms);
  const name = MONTHS[d.getUTCMonth()] ?? '';
  return `${d.getUTCDate()} ${(name[0] ?? '').toUpperCase()}${name.slice(1)} ${d.getUTCFullYear()}`;
}

type Unit = 'day' | 'week' | 'month' | 'year';

/** ms shifted by n units (calendar months and years; a month end is clamped, 31 Jan + 1 month = 28/29 Feb). */
export function shiftDate(ms: number, n: number, unit: Unit): number {
  const d = new Date(ms);
  if (unit === 'day') return ms + n * 86_400_000;
  if (unit === 'week') return ms + n * 7 * 86_400_000;
  const months = unit === 'month' ? n : n * 12;
  const y = d.getUTCFullYear();
  const target = d.getUTCMonth() + months;
  const last = new Date(Date.UTC(y, target + 1, 0)).getUTCDate();
  return Date.UTC(y, target, Math.min(d.getUTCDate(), last));
}

/** The term's start and end dates, when the contract states them ("begins on …", "ends on …"). */
export function termDates(text: string): { start: number | null; end: number | null } {
  const start = new RegExp(
    `\\b(?:begins?|commences?|starts?|will begin|beginning)\\s+on\\s+(${DATE_SOURCE})`,
    'i',
  ).exec(text);
  const end = new RegExp(
    `\\b(?:ends?|expires?|terminates?)(?:\\s+automatically)?\\s+on\\s+(${DATE_SOURCE})`,
    'i',
  ).exec(text);
  return {
    start: start ? parseCalendarDate(start[1] ?? '') : null,
    end: end ? parseCalendarDate(end[1] ?? '') : null,
  };
}

// ---------- deadlines and notice periods ----------

export interface Deadline {
  /** Who must act and what for, for example "Tenant's notice to leave early". */
  label: string;
  /** The period as the contract states it, digits only: "at least 180 days before the end of the term". */
  period: string;
  /** The deadline date when it counts from a date the contract states, computed here: "18 July 2027". */
  by?: string;
}

export interface MoneyTerm {
  label: string;
  amount: string;
}

const NUMWORD =
  'a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred';
const WORDS: Record<string, number> = Object.fromEntries(
  NUMWORD.split('|').map((w, i) => [w, i < 2 ? 1 : 0]),
);
Object.assign(WORDS, {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
});

/** "one hundred and eighty" → 180, "twenty-four" → 24; null if a word is not a number word. */
export function wordsToNumber(words: string): number | null {
  let total = 0;
  let current = 0;
  for (const w of words
    .toLowerCase()
    .split(/[\s-]+/)
    .filter((x) => x !== 'and')) {
    if (w === 'hundred') current = (current || 1) * 100;
    else if (WORDS[w] !== undefined) current += WORDS[w] ?? 0;
    else return null;
  }
  total += current;
  return total > 0 ? total : null;
}

const DURATION = new RegExp(
  `\\b(?:((?:${NUMWORD})(?:[ -](?:and )?(?:${NUMWORD}))*)\\s*\\((\\d+)\\)|(\\d+)|((?:${NUMWORD})(?:[ -](?:and )?(?:${NUMWORD}))*))\\s+((?:business|working|calendar|clear)\\s+)?(day|week|month|year)s?(['’]s?)?`,
  'gi',
);

const PAYMENT_AFTER = /^\s*(?:of\s+)?(?:rent|salary|base salary|pay|wages|fees?|deposit)\b/i;
const NOTICE_AFTER = /^\s*(?:(?:written|prior|advance)\s+)*notice\b/i;
const TRIGGER_BEFORE =
  /\b(?:within|at least|not less than|no less than|no later than|not later than|giving|providing|by|on|gives?)\s*$/i;
const NOT_DEADLINE_BEFORE =
  /\b(?:for(?: a(?: further)?)?(?: period of)?|for the first|the last|per|every|each|up to|successive)\s*$/i;
const ANCHOR =
  /^\s*(?:(?:written|prior|advance)\s+)*(?:notice\s+(?:of\s+[\w-]+\s+)?)?\b(before|prior to|after|from|of|following)\b\s+([^.;,(]+)/i;

const ACTORS_EXTRA: [RegExp, string][] = [
  [/\bthe other party\b/i, 'the other party'],
  [/\b(?:either|each) party\b/i, 'either party'],
  [/\byour?\b/i, 'you'],
];

function possessive(actor: string | null): string {
  if (actor === null) return '';
  if (actor === 'you') return 'Your';
  if (actor === 'either party') return 'Either party’s';
  if (actor === 'the other party') return 'The other party’s';
  return `${sentenceCase(actor)}’s`;
}

const LEAVERS = /tenant|employee|freelancer|consultant|contractor|member|you/i;

/** What the period is for, from the clause wording; null when it is not recognisably a deadline. */
function purposeOf(clause: string, actor: string | null): string | null {
  const c = clause.toLowerCase();
  if (/\b(remedy|cure)\b/.test(c)) return 'to fix a breach';
  if (/renew/.test(c)) return 'to stop automatic renewal';
  if (/deposit/.test(c) && /(protect|scheme|prescribed information)/.test(c))
    return 'to protect the deposit';
  if (/deposit/.test(c) && /(return|refund|repay)/.test(c)) return 'to return the deposit';
  if (/repay/.test(c)) return /signing bonus/.test(c) ? 'to repay the signing bonus' : 'to repay';
  if (/increase[^.]*rent|rent[^.]*increase/.test(c)) return 'of a rent increase';
  if (/\bpayment is due|\bpay(?:ment)?\b|invoice/.test(c) && !/terminat/.test(c)) return 'to pay';
  if (/terminat|\bend (?:this|the|it)\b|\bcancel|\bleave\b/.test(c)) {
    if (/\bearly\b|before the end of the (?:initial |fixed |then-current )?term/.test(c))
      return actor && LEAVERS.test(actor) ? 'to leave early' : 'to end early';
    return 'to end the agreement';
  }
  if (/\b(enter|entry|access|inspect)\b/.test(c)) return 'before entering the property';
  if (/inventory|comments to/.test(c)) return 'to comment on the inventory';
  if (/receipts|expenses/.test(c)) return 'to submit expense receipts';
  if (/enrol/.test(c)) return 'to enrol in benefits';
  if (/\bdeliver\b|final versions|drafts/.test(c)) return 'to deliver the work';
  return null;
}

// A role right after one of these words receives the action ("giving the Tenant"), so it is not
// the one who must act.
const RECIPIENT_BEFORE =
  /\b(?:giving|give|gives|given|to|notify|notifying|paying|pay|pays|providing|provide|inform|through|with|from|by|of|against)\s+(?:the\s+|your\s+)?$/i;

/** Who must act on the period at `at`: the nearest acting party named before it, else the first after. */
function actorOf(clause: string, roles: string[], at: number): string | null {
  const mentions: { at: number; name: string }[] = [];
  for (const r of roles) {
    const re = new RegExp(`\\b${r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    for (const m of clause.matchAll(re)) mentions.push({ at: m.index, name: r });
  }
  for (const [re, name] of ACTORS_EXTRA) {
    for (const m of clause.matchAll(new RegExp(re.source, 'gi')))
      mentions.push({ at: m.index, name });
  }
  const acting = mentions
    .filter((m) => !RECIPIENT_BEFORE.test(clause.slice(Math.max(0, m.at - 30), m.at)))
    .sort((a, b) => a.at - b.at);
  const before = acting.filter((m) => m.at < at);
  return (before[before.length - 1] ?? acting.find((m) => m.at > at))?.name ?? null;
}

const capitalise = (s: string) => (s[0] ?? '').toUpperCase() + s.slice(1);

/**
 * Deadlines and notice periods, in document order, each labelled with who must act and what for;
 * plus amounts written as periods ("three months' rent"), which belong with money, not dates.
 * A period counting from the term's stated start or end gets its date computed here.
 */
export function deadlinesAndPeriods(text: string): { deadlines: Deadline[]; money: MoneyTerm[] } {
  const src = text.normalize('NFC');
  const roles = extractDefinedRoles(src).filter((r) => PARTY_ROLE.test(r));
  const { start, end } = termDates(src);
  const deadlines: Deadline[] = [];
  const money: MoneyTerm[] = [];
  const sentences = src.split(/(?<=[.;])\s+|\n+/);
  for (const sentence of sentences) {
    for (const clause of sentence.split(/,\s+(?:while|whereas|but)\s+/i)) {
      for (const m of clause.matchAll(DURATION)) {
        const n =
          m[2] !== undefined
            ? Number(m[2])
            : m[3] !== undefined
              ? Number(m[3])
              : wordsToNumber(m[4] ?? m[1] ?? '');
        if (!n) continue;
        const unit = (m[6] ?? '').toLowerCase() as Unit;
        const kind = m[5] ? `${m[5].trim().toLowerCase()} ` : '';
        const amount = `${n} ${kind}${unit}${n === 1 ? '' : 's'}`;
        const before = clause.slice(Math.max(0, m.index - 40), m.index);
        const after = clause.slice(m.index + m[0].length);
        const actor = actorOf(clause, roles, m.index);
        const purpose = purposeOf(clause, actor);
        if (PAYMENT_AFTER.test(after)) {
          const what =
            /^\s*(?:of\s+)?([a-z ]+?)\b(?=[\s,.;]|$)/i.exec(after)?.[1]?.trim() ?? 'rent';
          const who = possessive(actor);
          money.push({
            label: `${who ? `${who} payment` : 'Payment'}${purpose ? ` ${purpose}` : ''}`,
            amount: `${n} ${unit}${n === 1 ? '' : 's'}’ ${what.split(' ')[0]}`,
          });
          continue;
        }
        const notice =
          NOTICE_AFTER.test(after) || /\bnotice\b[^.;]{0,60}$/i.test(clause.slice(0, m.index));
        if (!notice && (!TRIGGER_BEFORE.test(before) || NOT_DEADLINE_BEFORE.test(before))) continue;
        // A period inside an "if …" condition describes when something applies, not a deadline.
        const upTo = clause.slice(0, m.index);
        const ifAt = upTo.search(/\bif\b(?![^,]*,)/i);
        if (ifAt >= 0) continue;
        if (!purpose) continue;
        const lead = /\b(within|at least|not less than|no less than|no later than)\s*$/i.exec(
          before,
        );
        const anchor = ANCHOR.exec(after);
        const anchorText = anchor
          ? `${(anchor[1] ?? '').toLowerCase()} ${(anchor[2] ?? '').trim().split(/\s+/).slice(0, 8).join(' ')}`
          : '';
        const period = [
          lead
            ? (lead[1] ?? '')
                .toLowerCase()
                .replace(/^no less than$/, 'at least')
                .replace(/^not less than$/, 'at least')
            : '',
          amount,
          anchorText,
        ]
          .filter(Boolean)
          .join(' ');
        let by: string | undefined;
        if (anchor && !kind) {
          const target = (anchor[2] ?? '').toLowerCase();
          const sign = /before|prior/i.test(anchor[1] ?? '') ? -1 : 1;
          const base =
            /\b(end|expiry|expiration)\b/.test(target) &&
            /(term|tenancy|lease|agreement|employment|contract)/.test(target)
              ? end
              : /\bstart|commencement|begin/.test(target)
                ? start
                : null;
          if (base !== null) by = formatDate(shiftDate(base, sign * n, unit));
        }
        const who = possessive(actor);
        const label = `${who ? `${who} ` : ''}${notice ? 'notice' : 'deadline'} ${purpose}`;
        const item: Deadline = { label: capitalise(label), period, ...(by ? { by } : {}) };
        if (!deadlines.some((d) => d.label === item.label && d.period === item.period))
          deadlines.push(item);
      }
    }
  }
  return { deadlines, money };
}

/** True when the text is a calendar date the person can put in a diary. */
export function isCalendarDate(s: string): boolean {
  return (
    parseCalendarDate(s) !== null ||
    /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{4}-\d{2}-\d{2}\b/.test(s)
  );
}

/**
 * The quick read's dates split for display: key dates keep calendar dates only; anything that is
 * really an amount ("3 months' rent") moves to money; durations are dropped here, because the
 * deadlines list is built from the contract in code (deadlinesAndPeriods).
 */
export function splitQuickReadDates(qr: QuickRead): Pick<QuickRead, 'keyDates' | 'money'> {
  const keyDates = qr.keyDates.filter(
    (d) => isCalendarDate(d.date) && !/\b(?:rent|salary|fees?|pay)\b/i.test(d.date),
  );
  const moved = qr.keyDates
    .filter((d) => !isCalendarDate(d.date) && /\b(?:rent|salary|fees?|pay)\b/i.test(d.date))
    .map((d) => ({ label: d.label, amount: d.date }));
  return { keyDates, money: [...qr.money, ...moved] };
}
