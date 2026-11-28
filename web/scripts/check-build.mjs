// Fails the production build if it contains anything that must exist only in development:
//   1. the end-to-end scripted model (AGENTS.md R1);
//   2. the /lab and /lab/design pages, and replay of recorded reviews (docs/SPEC.md section 7);
//   3. any App Check debug token: its env name, its value, or code that sets the debug global;
// and checks that firebase.json's Content-Security-Policy allows every inline script by hash.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const web = new URL('..', import.meta.url).pathname;
const dist = join(web, 'dist');
const problems = [];

/** Every file under dist, as [path relative to dist, text]. */
function files(dir = dist) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    if (!/\.(js|mjs|css|html|json|txt|map|svg)$/.test(name)) return [];
    return [[relative(dist, path), readFileSync(path, 'utf8')]];
  });
}
const all = files();

// 1 and 2: development-only code, found by text that only those modules contain.
const DEV_ONLY = [
  ['airlock-e2e', 'the end-to-end scripted model switch'],
  ['Scripted model for end-to-end tests', 'the end-to-end scripted model'],
  ['__airlock/recordings', 'the recording endpoint'],
  ['recordedAt', 'a replay recording'],
  ['Airlock lab', 'the /lab page'],
  ['Run one real on-device call', 'the /lab/design page'],
  ['Airlock evaluation harness', 'the /lab/eval page'],
  ['scripted stand-in for the cloud', 'the evaluation dry-run model'],
];
for (const [path, text] of all)
  for (const [marker, what] of DEV_ONLY)
    if (text.includes(marker)) problems.push(`${path}: ${what} ("${marker}")`);
for (const [path] of all)
  if (
    /(^|\/)(LabPage|DesignLab|EvalPage|deepEval|evalOffline|replay|scripted|recordingCheck)[-.]/.test(
      path,
    )
  )
    problems.push(`${path}: a development-only chunk`);

// 3: App Check debug tokens. The Firebase SDK itself reads self.FIREBASE_APPCHECK_DEBUG_TOKEN, so
// that name may appear inside the SDK's own chunk, but only as a read: nothing may assign it.
const tokenValues = new Set();
for (const name of ['.env', '.env.local', '.env.production', '.env.production.local']) {
  const file = join(web, name);
  if (!existsSync(file)) continue;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*(?:VITE_)?FIREBASE_APPCHECK_DEBUG_TOKEN\s*=\s*["']?([^"'\s#]+)/.exec(line);
    if (m) tokenValues.add(m[1]);
  }
}
for (const key of ['VITE_FIREBASE_APPCHECK_DEBUG_TOKEN', 'FIREBASE_APPCHECK_DEBUG_TOKEN'])
  if (process.env[key]) tokenValues.add(process.env[key]);
for (const [path, text] of all) {
  if (text.includes('VITE_FIREBASE_APPCHECK_DEBUG_TOKEN'))
    problems.push(`${path}: the env name VITE_FIREBASE_APPCHECK_DEBUG_TOKEN`);
  for (const v of tokenValues)
    if (v.length >= 8 && text.includes(v)) problems.push(`${path}: an App Check debug token value`);
  if (/FIREBASE_APPCHECK_DEBUG_TOKEN['"`]?\]?\s*=(?!=)/.test(text))
    problems.push(`${path}: code that sets FIREBASE_APPCHECK_DEBUG_TOKEN`);
  if (text.includes('FIREBASE_APPCHECK_DEBUG_TOKEN') && !/^assets\/firebase-[\w-]+\.js$/.test(path))
    problems.push(`${path}: FIREBASE_APPCHECK_DEBUG_TOKEN outside the Firebase SDK chunk`);
}

// 4: every inline script in index.html must be allowed by hash in the CSP in firebase.json.
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const firebaseJson = readFileSync(join(web, '..', 'firebase.json'), 'utf8');
for (const m of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
  const hash = `'sha256-${createHash('sha256').update(m[1], 'utf8').digest('base64')}'`;
  if (!firebaseJson.includes(hash))
    problems.push(`index.html: an inline script whose hash ${hash} is not in firebase.json's CSP`);
}

if (problems.length > 0) {
  console.error(`check-build failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(
  `check-build: ${all.length} files clean (no scripted model, /lab, replay or App Check debug token; inline scripts allowed by CSP hash).`,
);
