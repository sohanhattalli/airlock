// `npm run eval:doc`: rewrites the generated block of docs/EVAL.md from docs/proof.json. No model
// is called. eval:offline, the on-device runs (dev server) and eval:cloud call the same function.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { updatedEvalDoc } from '../src/lab/evalDoc';

const repo = fileURLToPath(new URL('../..', import.meta.url));

it('regenerates docs/EVAL.md from docs/proof.json', async () => {
  const file = `${repo}docs/EVAL.md`;
  const proof = JSON.parse(readFileSync(`${repo}docs/proof.json`, 'utf8'));
  const next = await updatedEvalDoc(readFileSync(file, 'utf8'), proof);
  writeFileSync(file, next);
  console.log(`Wrote the generated block of ${file}`);
  expect(next).toContain('END GENERATED');
});
