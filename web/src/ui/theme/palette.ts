import { over } from './contrast';

// Airlock's colour tokens as data. tokens.css must hold the same values (palette.test.ts checks),
// and scripts/design-contrast.ts turns CONTRAST_PAIRS into the table in docs/DESIGN.md.

export type ThemeName = 'dark' | 'light';

/** Solid colour tokens per theme. CSS variable name = `--${key}`. */
export interface ThemeColours {
  'bg-base': string;
  'surface-raised': string;
  'surface-overlay': string;
  paper: string;
  ink: string;
  'ink-muted': string;
  'text-primary': string;
  'text-secondary': string;
  'text-tertiary': string;
  /** The one signal colour: on device, focus, primary action. Used as a fill. */
  accent: string;
  /** The signal colour when it is text or a thin mark on the background. */
  'accent-ink': string;
  /** Text on an accent fill. */
  'on-accent': string;
  cloud: string;
  'cloud-ink': string;
  'sev-high': string;
  'sev-medium': string;
  'sev-low': string;
}

export const THEMES: Record<ThemeName, ThemeColours> = {
  dark: {
    'bg-base': '#07080A',
    'surface-raised': '#0E1013',
    'surface-overlay': '#15181C',
    paper: '#F6F3EC',
    ink: '#1A1C1E',
    'ink-muted': '#55595E',
    'text-primary': '#ECEEF0',
    'text-secondary': '#9BA1A8',
    // Brief value #6B7178 is 4.06:1 on the base layer (fails AA); lifted to pass on all three layers.
    'text-tertiary': '#7D838B',
    accent: '#3DDBB4',
    'accent-ink': '#3DDBB4',
    'on-accent': '#04140F',
    cloud: '#7C93B8',
    'cloud-ink': '#7C93B8',
    'sev-high': '#F0645A',
    'sev-medium': '#F2A65A',
    'sev-low': '#9BA1A8',
  },
  light: {
    'bg-base': '#E7E5E0',
    'surface-raised': '#EEECE7',
    'surface-overlay': '#F3F1EC',
    paper: '#F6F3EC',
    ink: '#1A1C1E',
    'ink-muted': '#55595E',
    'text-primary': '#15171A',
    'text-secondary': '#4C525A',
    // #5E646C was 4.06:1 on the cloud wash; darkened to pass on both washes.
    'text-tertiary': '#565C64',
    accent: '#3DDBB4',
    'accent-ink': '#08624F',
    'on-accent': '#04140F',
    cloud: '#7C93B8',
    'cloud-ink': '#42587A',
    'sev-high': '#A8392A',
    'sev-medium': '#8A4F0C',
    'sev-low': '#5E646C',
  },
};

/** The six chip families shown to people; every entity type maps to one. */
export type ChipKind = 'person' | 'org' | 'address' | 'id' | 'contact' | 'account';

/** Chip colours on the paper surface (the same in both themes, because paper is). */
export const CHIPS: Record<ChipKind, { bg: string; line: string; ink: string; label: string }> = {
  person: { bg: '#F2DED6', line: '#DDB6A8', ink: '#6B2D1D', label: 'Person' },
  org: { bg: '#F0E3C6', line: '#D8BF8C', ink: '#5E4210', label: 'Organisation' },
  address: { bg: '#E0E7CF', line: '#BACA9A', ink: '#3C4E16', label: 'Address' },
  id: { bg: '#DBE2ED', line: '#B1BFD6', ink: '#2C4163', label: 'ID number' },
  contact: { bg: '#E5DFED', line: '#C4B7D7', ink: '#473463', label: 'Contact' },
  account: { bg: '#D4E9E5', line: '#A4CEC5', ink: '#1B5047', label: 'Account' },
};

/** Flagged-clause highlights on paper, by severity (the same in both themes, because paper is). */
export const MARKS: Record<'high' | 'medium' | 'low', { bg: string; line: string }> = {
  high: { bg: '#F4D2C9', line: '#B3412F' },
  medium: { bg: '#F3E0BD', line: '#9A5B0E' },
  low: { bg: '#E2E0D9', line: '#6E737A' },
};

/**
 * Text colour of a chip drawn on the app's own surfaces (EntityChip surface="dark"): the pale chip
 * fill in the dark theme, the chip ink in the light theme. tokens.css: --chip-<kind>-on-surface.
 */
export function chipOnSurface(theme: ThemeName, kind: ChipKind): string {
  return theme === 'dark' ? CHIPS[kind].bg : CHIPS[kind].ink;
}

/** A surface chip's fill: its line colour at 14% (EntityChip), over the surface beneath it. */
export const SURFACE_CHIP_ALPHA = 0.14;

/** The translucent washes in tokens.css: colour and alpha per theme (palette.test checks them). */
export const WASHES: Record<ThemeName, { accent: [string, number]; cloud: [string, number] }> = {
  dark: { accent: ['#3DDBB4', 0.1], cloud: ['#7C93B8', 0.12] },
  light: { accent: ['#0A6E58', 0.1], cloud: ['#4A6287', 0.12] },
};

export interface ContrastPair {
  fg: string;
  bg: string;
  use: 'text' | 'large' | 'ui';
  where: string;
}

const textOn = (fg: keyof ThemeColours, use: ContrastPair['use'], where: string) =>
  (['bg-base', 'surface-raised', 'surface-overlay'] as const).map((bg) => ({
    fg,
    bg,
    use,
    where: `${where} on ${bg}`,
  }));

/** Every text and mark pairing the interface uses, per theme, named by token. */
export function contrastPairs(theme: ThemeName): ContrastPair[] {
  const t = THEMES[theme];
  const named = [
    ...textOn('text-primary', 'text', 'Primary text'),
    ...textOn('text-secondary', 'text', 'Secondary text'),
    ...textOn('text-tertiary', 'text', 'Tertiary text'),
    ...textOn('accent-ink', 'text', 'On-device label'),
    ...textOn('cloud-ink', 'text', 'Cloud label'),
    ...textOn('sev-high', 'text', 'High severity'),
    ...textOn('sev-medium', 'text', 'Medium severity'),
    ...textOn('sev-low', 'text', 'Low severity'),
    { fg: 'accent-ink', bg: 'bg-base', use: 'ui', where: 'Focus ring on bg-base' },
    { fg: 'on-accent', bg: 'accent', use: 'text', where: 'Primary button label' },
    { fg: 'ink', bg: 'paper', use: 'text', where: 'Document text on paper' },
    { fg: 'ink-muted', bg: 'paper', use: 'text', where: 'Document metadata on paper' },
  ] as const;
  const rows: ContrastPair[] = named.map((p) => ({
    fg: t[p.fg],
    bg: t[p.bg],
    use: p.use,
    where: p.where,
  }));
  // Text on the tinted washes (the airlock chamber, the lanes), composited over the base layer.
  const surfaces: [string, string][] = [
    ['bg-base', t['bg-base']],
    ['surface-raised', t['surface-raised']],
    ['surface-overlay', t['surface-overlay']],
  ];
  for (const [wash, [colour, alpha]] of Object.entries(WASHES[theme])) {
    const bg = over(colour, alpha, t['bg-base']);
    surfaces.push([`the ${wash} wash`, bg]);
    for (const fg of [
      'text-primary',
      'text-secondary',
      'text-tertiary',
      'accent-ink',
      'cloud-ink',
    ] as const) {
      rows.push({ fg: t[fg], bg, use: 'text', where: `${fg} on the ${wash} wash` });
    }
  }
  for (const [sev, m] of Object.entries(MARKS)) {
    rows.push({ fg: t.ink, bg: m.bg, use: 'text', where: `Document text in a ${sev} highlight` });
    rows.push({ fg: m.line, bg: t.paper, use: 'ui', where: `${sev} highlight underline on paper` });
  }
  for (const [kind, c] of Object.entries(CHIPS) as [ChipKind, (typeof CHIPS)[ChipKind]][]) {
    rows.push({ fg: c.ink, bg: c.bg, use: 'text', where: `${c.label} chip (${kind}) label` });
    // The same chip drawn on the app's surfaces, not on paper (the airlock panes, How it works).
    for (const [name, surface] of surfaces) {
      rows.push({
        fg: chipOnSurface(theme, kind),
        bg: over(c.line, SURFACE_CHIP_ALPHA, surface),
        use: 'text',
        where: `${c.label} chip on ${name}`,
      });
    }
  }
  return rows;
}
