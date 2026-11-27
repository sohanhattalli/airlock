// Fails the build if development-only test code reached the production bundle (AGENTS.md R1).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = new URL('../dist/assets/', import.meta.url).pathname;
const FORBIDDEN = ['airlock-e2e', 'Scripted model for end-to-end tests', '__airlock/recordings'];
const hits = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  const text = readFileSync(join(dir, file), 'utf8');
  for (const word of FORBIDDEN) if (text.includes(word)) hits.push(`${file}: ${word}`);
}
if (hits.length > 0) {
  console.error(`Development-only code in the production build:\n  ${hits.join('\n  ')}`);
  process.exit(1);
}
console.log('check-build: no development-only test code in dist.');
