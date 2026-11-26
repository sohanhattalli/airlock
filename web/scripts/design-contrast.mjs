// Prints the WCAG AA contrast table for docs/DESIGN.md, computed from src/ui/theme/palette.ts.
// Usage: node scripts/design-contrast.mjs
import { aaThreshold, contrastRatio } from '../src/ui/theme/contrast.ts';
import { contrastPairs } from '../src/ui/theme/palette.ts';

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
