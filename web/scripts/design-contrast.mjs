// Prints the WCAG AA contrast table for docs/DESIGN.md, computed from src/ui/theme/palette.ts.
// Usage: node scripts/design-contrast.mjs
// Loads the TypeScript through Vite (extensionless imports, same as the app).
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  logLevel: 'silent',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false },
});
const { contrastPairs } = await server.ssrLoadModule('/src/ui/theme/palette.ts');
const { aaThreshold, contrastRatio } = await server.ssrLoadModule('/src/ui/theme/contrast.ts');
await server.close();

for (const theme of ['dark', 'light']) {
  console.log(`\n#### ${theme === 'dark' ? 'Dark (default)' : 'Light'} theme\n`);
  console.log('| Pair | Foreground | Background | Ratio | Needs | Result |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  for (const p of contrastPairs(theme)) {
    const r = contrastRatio(p.fg, p.bg);
    const need = aaThreshold(p.use);
    console.log(
      `| ${p.where} | \`${p.fg}\` | \`${p.bg}\` | ${r.toFixed(2)}:1 | ${need}:1 | ${r >= need ? 'Pass' : '**Fail**'} |`,
    );
  }
}
