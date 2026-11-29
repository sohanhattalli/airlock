import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import { execSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { updatedEvalDoc } from './src/lab/evalDoc';
import { withSection, type Proof } from './src/lab/proof';
import { recordingFileName, recordingProblem } from './src/lab/recordingCheck';

/**
 * Development only (apply: 'serve'): POST /__airlock/recordings writes a deep review recording to
 * src/lab/recordings/, after checking that no value from the fixture's truth file is in it.
 * Production builds never contain this endpoint.
 */
function airlockRecordings(): Plugin {
  return {
    name: 'airlock-recordings',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__airlock/recordings', (req, res) => {
        const send = (status: number, body: Record<string, string>) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };
        if (req.method !== 'POST') return send(405, { error: 'POST only' });
        let raw = '';
        req.on('data', (chunk: Buffer) => {
          raw += chunk.toString('utf8');
          if (raw.length > 500_000) req.destroy();
        });
        req.on('end', () => {
          let recording: { fixture?: unknown };
          try {
            recording = JSON.parse(raw) as { fixture?: unknown };
          } catch {
            return send(400, { error: 'Not JSON.' });
          }
          const fixture = typeof recording.fixture === 'string' ? recording.fixture : '';
          const name = recordingFileName(fixture);
          if (!name) return send(400, { error: 'Unknown fixture name.' });
          let truthValues: string[];
          try {
            const truth = JSON.parse(
              readFileSync(
                new URL(`../shared/fixtures/${fixture}.truth.json`, import.meta.url),
                'utf8',
              ),
            ) as {
              entities: { value: string }[];
            };
            truthValues = truth.entities.map((e) => e.value);
          } catch {
            return send(404, { error: 'No truth file for this fixture.' });
          }
          const problem = recordingProblem(recording, truthValues);
          if (problem) return send(422, { error: `Not saved: ${problem}.` });
          const dir = new URL('./src/lab/recordings/', import.meta.url);
          mkdirSync(dir, { recursive: true });
          writeFileSync(new URL(name, dir), `${JSON.stringify(recording, null, 2)}\n`);
          return send(200, { path: `web/src/lab/recordings/${name}` });
        });
      });
    },
  };
}

/** proof.json sections written by the on-device runs in Chrome (/lab/eval?mode=...). */
const DEVICE_SECTIONS: Record<string, string> = {
  fullShieldMasking: 'mask',
  offlineRun: 'offline',
  speed: 'speed',
};

/**
 * Development only (apply: 'serve'): POST /__airlock/proof writes one on-device evaluation section
 * of docs/proof.json. The server, not the page, stamps the time, commit and command, and
 * withSection refuses a section without a model and fixture list.
 */
function airlockProof(): Plugin {
  const repo = fileURLToPath(new URL('..', import.meta.url));
  const git = (cmd: string) => execSync(`git ${cmd}`, { cwd: repo, encoding: 'utf8' }).trim();
  return {
    name: 'airlock-proof',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__airlock/proof', (req, res) => {
        const send = (status: number, body: Record<string, string>) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };
        if (req.method !== 'POST') return send(405, { error: 'POST only' });
        let raw = '';
        req.on('data', (chunk: Buffer) => {
          raw += chunk.toString('utf8');
          if (raw.length > 5_000_000) req.destroy();
        });
        req.on('end', () => {
          try {
            const body = JSON.parse(raw) as {
              key?: string;
              model?: string;
              fixtures?: string[];
              results?: unknown;
            };
            const mode = DEVICE_SECTIONS[body.key ?? ''];
            if (!mode || !body.results) return send(400, { error: 'Unknown section.' });
            const dirty =
              git(`status --porcelain -- . ':!docs/proof.json' ':!docs/EVAL.md' ':!web/.eval'`) !==
              '';
            const file = `${repo}docs/proof.json`;
            const proof = (
              existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { sections: {} }
            ) as Proof;
            const fixtures = body.fixtures ?? [];
            const next = withSection(proof, body.key ?? '', {
              meta: {
                ranAt: new Date().toISOString(),
                gitCommit: `${git('rev-parse --short HEAD')}${dirty ? '+dirty' : ''}`,
                command: `npm run dev, then /lab/eval?mode=${mode} in Chrome (Run clicked by hand)`,
                model: body.model ?? '',
                fixtureCount: fixtures.length,
                fixtures,
              },
              results: body.results,
            });
            writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
            const doc = `${repo}docs/EVAL.md`;
            void updatedEvalDoc(readFileSync(doc, 'utf8'), next)
              .then((md) => writeFileSync(doc, md))
              .then(() =>
                send(200, { path: `docs/proof.json (section ${body.key}) and docs/EVAL.md` }),
              )
              .catch((e: unknown) =>
                send(500, {
                  error: `proof.json written, EVAL.md not: ${e instanceof Error ? e.message : String(e)}`,
                }),
              );
            return;
          } catch (e) {
            return send(422, { error: e instanceof Error ? e.message : String(e) });
          }
        });
      });
    },
  };
}

const sharedDir = fileURLToPath(new URL('../shared', import.meta.url));
const srcDir = fileURLToPath(new URL('./src', import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss(), airlockRecordings(), airlockProof()],
  resolve: {
    alias: { '@shared': sharedDir, '@': srcDir },
  },
  build: {
    rolldownOptions: {
      // The landing page's 3D chunk: @react-three/postprocessing's single-file build imports n8ao
      // (an ambient-occlusion pass Airlock does not use) and drei imports maath; neither package
      // declares itself free of side effects, so without this both would be bundled unused.
      treeshake: {
        moduleSideEffects: (id) =>
          /node_modules[\\/](n8ao|maath)[\\/]/.test(id) ? false : undefined,
      },
      output: {
        // Firebase arrives in one lazily loaded boot chunk; split it by product so no single chunk
        // is over 500 kB and the parts cache separately.
        codeSplitting: {
          groups: [
            { name: 'firebase-ai', test: /node_modules[\\/]@firebase[\\/]ai/, priority: 40 },
            {
              name: 'firebase-firestore',
              test: /node_modules[\\/]@firebase[\\/](firestore|webchannel-wrapper)/,
              priority: 30,
            },
            { name: 'firebase-auth', test: /node_modules[\\/]@firebase[\\/]auth/, priority: 20 },
            {
              name: 'firebase-core',
              test: /node_modules[\\/](@firebase|firebase)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  // Pre-bundled at start-up, so the dev server never reloads a page to re-optimise mid-run
  // (the evaluation harness must not be restarted part-way through).
  optimizeDeps: {
    include: [
      'firebase/app',
      'firebase/ai',
      'firebase/app-check',
      'firebase/auth',
      'firebase/firestore',
      'firebase/remote-config',
      'idb',
    ],
  },
  server: {
    // Allow the dev server to serve files from /shared, one level above /web.
    fs: { allow: ['..'] },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'],
    // Firestore rules tests need the emulator; npm run test:rules runs them.
    exclude: ['tests/rules/**', 'node_modules/**'],
    // Several suites run the whole pipeline on every fixture; under a full parallel run they can
    // take longer than the 5 s default without anything being wrong.
    testTimeout: 30_000,
  },
});
