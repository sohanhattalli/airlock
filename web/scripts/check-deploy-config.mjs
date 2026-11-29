// Refuses to deploy a production build that has no Firebase settings in it.
// Vite inlines the VITE_ settings at build time (src/firebase/viteEnv.ts). A build made without
// web/.env.local still passes the type check, the tests and check-build.mjs, and its landing page
// still renders, but every screen that starts Firebase fails with MissingConfigError. CI builds
// without settings on purpose, so this check runs only in the deploy script.
// Usage: node scripts/check-deploy-config.mjs [distDir]   (default: web/dist)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const web = new URL('..', import.meta.url).pathname;
const dist = process.argv[2] ?? join(web, 'dist');

const REQUIRED = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_RECAPTCHA_ENTERPRISE_SITE_KEY',
];

const assets = join(dist, 'assets');
const chunks = readdirSync(assets)
  .filter((f) => f.endsWith('.js'))
  .map((f) => [f, readFileSync(join(assets, f), 'utf8')]);

// The publicEnv object literal: every key followed by its inlined value.
const holder = chunks.find(([, text]) => REQUIRED.every((k) => text.includes(`${k}:`)));
if (!holder) {
  console.error(
    `check-deploy-config: no chunk in ${assets} holds the Firebase settings object; cannot verify.`,
  );
  process.exit(1);
}

const [file, text] = holder;
const missing = REQUIRED.filter((k) =>
  new RegExp(`${k}:\\s*(void 0|undefined|""|''|\`\`)`).test(text),
);
if (missing.length > 0) {
  console.error(
    `check-deploy-config: ${file} was built without ${missing.join(', ')}.\n` +
      'Fill in web/.env.local (see web/.env.example) and build again. Nothing was deployed.',
  );
  process.exit(1);
}
console.log(`check-deploy-config: ${file} carries all ${REQUIRED.length} Firebase settings.`);
