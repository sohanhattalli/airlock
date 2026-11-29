// Everything drawn with the 2D canvas for the airlock scene: the contract sheet, the entity marks
// on it, the chip labels, the review card and the signage. Plain canvas, no three.js, so the
// drawing can be tested on its own. Content is the fictional fixture shared/fixtures/tenancy-dubai.txt.
import { CHIPS, MARKS, THEMES, type ChipKind, type ThemeName } from '../../theme/palette';

/** Sheet canvas size in pixels; its aspect matches the 3D sheet (1.9 by 2.6 world units). */
export const SHEET_PX = { w: 1200, h: 1642 } as const;
/** The 3D sheet's size in world units. */
export const SHEET_SIZE = { w: 1.9, h: 2.6 } as const;

const PAPER = THEMES.dark.paper;
const INK = THEMES.dark.ink;
const INK_MUTED = THEMES.dark['ink-muted'];
const ACCENT_ON_PAPER = '#0A6E58';

const SERIF = '"Source Serif 4", Georgia, serif';
const MONO = '"Geist Mono", ui-monospace, monospace';
const SANS = 'Geist, system-ui, sans-serif';

/** One identifying detail on the sheet. */
export interface SheetEntity {
  label: string;
  value: string;
  kind: ChipKind;
  placeholder: string;
}

/** The parties block, in reading order. Each becomes one chip. */
export const SHEET_ENTITIES: readonly SheetEntity[] = [
  {
    label: 'LANDLORD',
    value: 'Khalid Rashid Al Mansoori',
    kind: 'person',
    placeholder: 'PERSON_1',
  },
  { label: 'TENANT', value: 'Priya Venkataraman', kind: 'person', placeholder: 'PERSON_2' },
  { label: 'PASSPORT NO.', value: 'Z0000417', kind: 'id', placeholder: 'ID_1' },
  {
    label: 'PREMISES',
    value: 'Apartment 1402, Lantern Tower, 17 Coral Reef Street',
    kind: 'address',
    placeholder: 'ADDRESS_1',
  },
  {
    label: 'RENT PAID TO',
    value: 'AE00 0001 2345 6789 0123 456',
    kind: 'account',
    placeholder: 'ACCOUNT_1',
  },
];

/** The three clauses the recorded review rates high (tenancy-dubai: 3.2, 4.2 and 10.1). */
const CLAUSES: readonly [string, string][] = [
  [
    '3.2',
    'This Agreement shall renew automatically unless the Tenant gives notice no less than 180 days before the end of the term.',
  ],
  [
    '4.2',
    'If any instalment is late, the Tenant shall pay a penalty of AED 750 for each day the rent remains unpaid, with no maximum.',
  ],
  [
    '10.1',
    'The Landlord may terminate this Agreement at any time for any reason by giving 14 days’ written notice.',
  ],
];

const M = 96; // page margin
const VALUE_FONT = `400 40px ${SERIF}`;
const CHIP_FONT = `600 30px ${MONO}`;
const ROW_TOP = 318;
const ROW_H = 104;

/** A rectangle in sheet canvas pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where each entity's value sits on the sheet, and the rect of each flagged clause. */
export interface SheetLayout {
  entities: Rect[];
  clauses: Rect[];
}

/** Loads the three fonts the canvas uses; resolves even if a font fails (the canvas falls back). */
export async function loadCanvasFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.allSettled([
    document.fonts.load(VALUE_FONT),
    document.fonts.load(`600 64px ${SERIF}`),
    document.fonts.load(CHIP_FONT),
    document.fonts.load(`500 30px ${SANS}`),
  ]);
}

function roundRect(ctx: CanvasRenderingContext2D, r: Rect, radius: number) {
  ctx.beginPath();
  ctx.roundRect(r.x, r.y, r.w, r.h, radius);
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Draws the sheet without the entity values (they are separate marks so each can change on its
 * own) and returns where the values and the flagged clauses are.
 */
export function drawSheetBase(ctx: CanvasRenderingContext2D): SheetLayout {
  const { w, h } = SHEET_PX;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, w, h);

  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK_MUTED;
  ctx.font = `500 24px ${MONO}`;
  ctx.letterSpacing = '3px';
  ctx.fillText('RESIDENTIAL TENANCY AGREEMENT', M, 118);
  ctx.textAlign = 'right';
  ctx.fillText('EXCERPT', w - M, 118);
  ctx.textAlign = 'left';
  ctx.letterSpacing = '0px';

  ctx.fillStyle = INK;
  ctx.font = `600 64px ${SERIF}`;
  ctx.fillText('Tenancy agreement', M, 206);
  ctx.fillStyle = INK_MUTED;
  ctx.font = `italic 400 30px ${SERIF}`;
  ctx.fillText('Made on 3 January 2027 · twelve months', M, 252);

  ctx.fillStyle = 'rgba(26, 28, 30, 0.14)';
  ctx.fillRect(M, 282, w - 2 * M, 2);

  const entities: Rect[] = [];
  SHEET_ENTITIES.forEach((e, i) => {
    const top = ROW_TOP + i * ROW_H;
    ctx.fillStyle = INK_MUTED;
    ctx.font = `500 22px ${MONO}`;
    ctx.letterSpacing = '2.5px';
    ctx.fillText(e.label, M, top + 22);
    ctx.letterSpacing = '0px';
    ctx.font = VALUE_FONT;
    const width = ctx.measureText(e.value).width;
    entities.push({ x: M, y: top + 34, w: width, h: 52 });
  });

  const rule = ROW_TOP + SHEET_ENTITIES.length * ROW_H + 8;
  ctx.fillStyle = 'rgba(26, 28, 30, 0.14)';
  ctx.fillRect(M, rule, w - 2 * M, 2);

  const clauses: Rect[] = [];
  let y = rule + 70;
  const indent = 88;
  for (const [num, text] of CLAUSES) {
    ctx.font = `600 32px ${SERIF}`;
    ctx.fillStyle = INK;
    ctx.fillText(num, M, y);
    ctx.font = `400 34px ${SERIF}`;
    const lines = wrap(ctx, text, w - 2 * M - indent);
    const top = y - 38;
    lines.forEach((line, k) => ctx.fillText(line, M + indent, y + k * 52));
    clauses.push({ x: M - 18, y: top - 8, w: w - 2 * M + 36, h: lines.length * 52 + 18 });
    y += lines.length * 52 + 40;
  }

  ctx.fillStyle = INK_MUTED;
  ctx.font = `400 26px ${SERIF}`;
  ctx.fillText('Signed by the Landlord ____________', M, h - 150);
  ctx.fillText('Signed by the Tenant ____________', M, h - 100);
  return { entities, clauses };
}

/** How an entity shows on the sheet: the real value, its placeholder chip, or the restored value. */
export type EntityState = 'raw' | 'masked' | 'restored';

/** Size of an entity mark canvas: wide enough for the value or the chip, whichever is longer. */
export function entityMarkSize(
  ctx: CanvasRenderingContext2D,
  e: SheetEntity,
): { w: number; h: number } {
  ctx.font = VALUE_FONT;
  const value = ctx.measureText(e.value).width;
  ctx.font = CHIP_FONT;
  const chip = ctx.measureText(e.placeholder).width + 36;
  return { w: Math.ceil(Math.max(value, chip) + 24), h: 64 };
}

/** Width in sheet pixels of the placeholder chip printed on the page for this entity. */
export function pageChipWidthPx(ctx: CanvasRenderingContext2D, e: SheetEntity): number {
  ctx.font = CHIP_FONT;
  return ctx.measureText(e.placeholder).width + 36;
}

/** Draws one entity mark on a transparent canvas of entityMarkSize (left-aligned at x = 12). */
export function drawEntityMark(
  ctx: CanvasRenderingContext2D,
  e: SheetEntity,
  state: EntityState,
): void {
  const { w, h } = { w: ctx.canvas.width, h: ctx.canvas.height };
  ctx.clearRect(0, 0, w, h);
  const c = CHIPS[e.kind];
  if (state === 'masked') {
    ctx.font = CHIP_FONT;
    const cw = ctx.measureText(e.placeholder).width + 36;
    roundRect(ctx, { x: 12, y: 8, w: cw, h: 48 }, 16);
    ctx.fillStyle = c.bg;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = c.line;
    ctx.stroke();
    ctx.fillStyle = c.ink;
    ctx.textBaseline = 'middle';
    ctx.fillText(e.placeholder, 30, 33);
    return;
  }
  ctx.font = VALUE_FONT;
  const vw = ctx.measureText(e.value).width;
  if (state === 'raw') {
    // A subtle highlight in the entity's family colour: detected, not yet masked.
    roundRect(ctx, { x: 4, y: 6, w: vw + 16, h: 52 }, 12);
    ctx.fillStyle = `${c.bg}CC`;
    ctx.fill();
  } else {
    ctx.fillStyle = ACCENT_ON_PAPER;
    ctx.fillRect(12, 54, vw, 3);
  }
  ctx.fillStyle = INK;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(e.value, 12, 45);
}

/** A flagged-clause highlight (the high-severity paper tint with its left rule). */
export function drawHighMark(ctx: CanvasRenderingContext2D): void {
  const { width: w, height: h } = ctx.canvas;
  ctx.fillStyle = MARKS.high.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = MARKS.high.line;
  ctx.fillRect(0, 0, Math.max(2, Math.round(w / 170)), h);
}

/** Chip label canvas size; its 4:1 aspect matches the 3D chip's face. */
export const CHIP_LABEL_PX = { w: 512, h: 128 } as const;

/** Draws a chip's face: family fill, inner border and the placeholder in mono. */
export function drawChipLabel(ctx: CanvasRenderingContext2D, e: SheetEntity): void {
  const { w, h } = CHIP_LABEL_PX;
  const c = CHIPS[e.kind];
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, { x: 6, y: 6, w: w - 12, h: h - 12 }, 30);
  ctx.fillStyle = c.bg;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = c.line;
  ctx.stroke();
  ctx.fillStyle = c.ink;
  ctx.font = `600 58px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(e.placeholder, w / 2, h / 2 + 3);
}

/** Review card canvas size. */
export const CARD_PX = { w: 880, h: 600 } as const;

/** Draws the review card that comes back from the cloud: three high-severity findings. */
export function drawReviewCard(ctx: CanvasRenderingContext2D, theme: ThemeName): void {
  const t = THEMES[theme];
  const { w, h } = CARD_PX;
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, { x: 0, y: 0, w, h }, 40);
  ctx.fillStyle = t['surface-overlay'];
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = theme === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(21,23,26,0.12)';
  ctx.stroke();

  ctx.fillStyle = t['cloud-ink'];
  ctx.font = `500 26px ${MONO}`;
  ctx.letterSpacing = '3px';
  ctx.fillText('REVIEW · MASKED TEXT ONLY', 56, 82);
  ctx.letterSpacing = '0px';

  ctx.fillStyle = t['sev-high'];
  ctx.beginPath();
  ctx.arc(70, 160, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = t['text-primary'];
  ctx.font = `600 56px ${SANS}`;
  ctx.fillText('3 high-risk clauses', 102, 180);

  const rows = [
    '3.2  Renews unless 180 days’ notice',
    '4.2  AED 750 a day, no maximum',
    '10.1  14 days’ notice to end it',
  ];
  ctx.font = `400 34px ${SANS}`;
  rows.forEach((row, i) => {
    const y = 290 + i * 92;
    ctx.fillStyle = t['sev-high'];
    ctx.fillRect(56, y - 34, 6, 44);
    ctx.fillStyle = t['text-secondary'];
    ctx.fillText(row, 84, y);
  });
}

/** Draws a sign (THIS DEVICE, CLOUD) in mono on a transparent canvas. */
export function drawSign(ctx: CanvasRenderingContext2D, text: string, colour: string): void {
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = colour;
  ctx.font = `500 44px ${MONO}`;
  ctx.letterSpacing = '8px';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2);
  ctx.letterSpacing = '0px';
}

/** Draws a soft radial blob (white centre, transparent edge), for shadows and the lamp's pool. */
export function drawBlob(ctx: CanvasRenderingContext2D, falloff = 0.5): void {
  const { width: w, height: h } = ctx.canvas;
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(falloff, 'rgba(255,255,255,0.35)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

/** Converts a rect in sheet pixels to its centre in sheet-local world units (y up). */
export function rectToSheet(r: Rect): { x: number; y: number; w: number; h: number } {
  const sx = SHEET_SIZE.w / SHEET_PX.w;
  const sy = SHEET_SIZE.h / SHEET_PX.h;
  return {
    x: (r.x + r.w / 2) * sx - SHEET_SIZE.w / 2,
    y: SHEET_SIZE.h / 2 - (r.y + r.h / 2) * sy,
    w: r.w * sx,
    h: r.h * sy,
  };
}

/**
 * Draws a brushed-metal roughness map: fine horizontal streaks around mid grey. Seeded, so every
 * load and every still looks the same. Used as a roughness map, never as colour.
 */
export function drawBrushed(ctx: CanvasRenderingContext2D): void {
  const { width: w, height: h } = ctx.canvas;
  let seed = 11;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  ctx.fillStyle = 'rgb(150,150,150)';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < h * 3; i++) {
    const y = rand() * h;
    const v = Math.round(110 + rand() * 90);
    ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
    ctx.fillRect(rand() * w * 0.3 - w * 0.2, y, w * (0.5 + rand()), 1);
  }
}
