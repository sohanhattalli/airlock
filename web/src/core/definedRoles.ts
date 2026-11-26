// The roles a contract defines for its parties, found in code (no model). Pure.
import { DEFINED_TERMS, ROLE_WORDS } from './spanFilters';

// Defined terms that name things, not parties.
const NOT_A_PARTY = new Set([
  ...DEFINED_TERMS,
  'lease',
  'contract',
  'services',
  'deliverables',
  'project',
  'report',
  'workspace',
  'summary',
  'review output',
  'fixed term',
  'initial term',
  'term',
  'premises',
  'property',
  'agreement',
  'schedule',
  'inventory',
]);

// (the "Client"), (each a "Member"), (together the "Parties")
const QUOTED =
  /\(\s*(?:the|each|each a|an?|together the)\s+["“]([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*){0,2})["”]\s*\)/gu;
// "Landlord" means ...
const MEANS = /["“]([A-Z][A-Za-z]*(?: [A-Z][A-Za-z]*){0,2})["”]\s+means\b/gu;
// "1.1 Landlord:" or "Managing Agent:" at the start of a line
const LABEL = /^[ \t]*(?:\(?[\d.]+\)?[ \t]*)?([A-Z][a-z]+(?: [A-Z][a-z]+)?):/gmu;

/**
 * The party roles the contract defines, in order of first appearance: quoted defined terms and
 * "X means" definitions that do not name a thing (Premises, Agreement, Services...), plus line
 * labels such as "Landlord:" when they are known role words.
 */
export function extractDefinedRoles(text: string): string[] {
  const found: { role: string; at: number }[] = [];
  const add = (role: string, at: number) => {
    if (!found.some((f) => f.role.toLowerCase() === role.toLowerCase())) found.push({ role, at });
  };
  for (const re of [QUOTED, MEANS]) {
    for (const m of text.matchAll(re)) {
      const role = m[1] ?? '';
      if (role && !NOT_A_PARTY.has(role.toLowerCase())) add(role, m.index);
    }
  }
  for (const m of text.matchAll(LABEL)) {
    const role = m[1] ?? '';
    if (ROLE_WORDS.has(role.toLowerCase())) add(role, m.index);
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.role);
}

// Generic words that may appear in "why" whether or not the contract defines them.
const GENERIC = new Set([
  'party',
  'parties',
  'owner',
  'occupier',
  'witness',
  'recipient',
  'provider',
]);

/**
 * Role words in the text (case-insensitive, whole words) that the contract does not define. A role
 * word inside a defined multi-word role that the text uses ("agent" in "the Managing Agent") is fine.
 */
export function undefinedRolesIn(text: string, defined: string[]): string[] {
  const allowed = new Set(defined.map((d) => d.toLowerCase()));
  const lower = text.toLowerCase();
  return [...ROLE_WORDS]
    .filter((r) => !GENERIC.has(r) && !allowed.has(r))
    .filter((r) =>
      new RegExp(`(?<![\\p{L}])${r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').test(
        lower,
      ),
    )
    .filter(
      (r) => !defined.some((d) => d.toLowerCase().includes(r) && lower.includes(d.toLowerCase())),
    );
}
