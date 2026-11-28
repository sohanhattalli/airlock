// Test helper: loads fixtures and truth files through Vite's glob import. Used by tests and the lab.
import type { EntityType } from '../types';

export interface Truth {
  entities: { value: string; type: EntityType }[];
  plantedIssues: { quote: string; why: string }[];
  missing: string[];
  injections?: string[];
}

export interface Fixture {
  name: string;
  stress: boolean;
  text: string;
  truth: Truth;
}

const texts = import.meta.glob<string>('@shared/fixtures/**/*.txt', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const truths = import.meta.glob<Truth>('@shared/fixtures/**/*.truth.json', {
  import: 'default',
  eager: true,
});

function load(paths: (path: string) => boolean): Fixture[] {
  return Object.entries(texts)
    .filter(([path]) => paths(path))
    .map(([path, text]) => {
      const truth = truths[path.replace(/\.txt$/, '.truth.json')];
      if (!truth) throw new Error(`No truth file for ${path}`);
      const stress = path.includes('/stress/');
      const clean = path.includes('/clean/');
      const file = path.slice(path.lastIndexOf('/') + 1).replace(/\.txt$/, '');
      const name = (stress ? 'stress/' : clean ? 'clean/' : '') + file;
      return { name, stress, text, truth };
    })
    .sort((a, b) => Number(a.stress) - Number(b.stress) || a.name.localeCompare(b.name));
}

/** The 5 sample contracts and the 3 stress fixtures, sample contracts first, sorted by name. */
export function loadFixtures(): Fixture[] {
  return load((p) => !p.includes('/clean/'));
}

/**
 * The clean-contract set (shared/fixtures/clean): realistic contracts with no hidden
 * instructions, for measuring false positives. Kept apart from loadFixtures.
 */
export function loadCleanFixtures(): Fixture[] {
  return load((p) => p.includes('/clean/'));
}
