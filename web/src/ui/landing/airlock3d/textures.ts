// three.js textures for the airlock scene, drawn once with the 2D canvas (paper.ts). Lazy chunk only.
import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import { THEMES, type ThemeName } from '../../theme/palette';
import {
  CARD_PX,
  CHIP_LABEL_PX,
  SHEET_ENTITIES,
  SHEET_PX,
  drawBlob,
  drawChipLabel,
  drawEntityMark,
  drawBrushed,
  drawHighMark,
  drawReviewCard,
  drawSheetBase,
  drawSign,
  entityMarkSize,
  pageChipWidthPx,
  type EntityState,
  type Rect,
} from './paper';

function texture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  colour = true,
) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx);
  const t = new CanvasTexture(canvas);
  if (colour) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = true;
  return t;
}

function brushedTexture() {
  const t = texture(256, 256, drawBrushed, false);
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

/** One entity's three marks and where it sits on the sheet. */
export interface EntityTextures {
  rect: Rect;
  /** Size of the mark canvases, in sheet pixels. */
  size: { w: number; h: number };
  marks: Record<EntityState, CanvasTexture>;
  chip: CanvasTexture;
  /** Width in sheet pixels of the placeholder chip printed on the page. */
  chipPx: number;
}

/** Every texture the scene uses. Theme-specific ones are the card and the signs. */
export interface SceneTextures {
  sheet: CanvasTexture;
  entities: EntityTextures[];
  clauses: Rect[];
  highMark: CanvasTexture;
  card: CanvasTexture;
  deviceSign: CanvasTexture;
  cloudSign: CanvasTexture;
  blob: CanvasTexture;
  /** Brushed-metal roughness for the doors, frame and vault. */
  brushed: CanvasTexture;
}

/** Draws every texture for the theme. Call after loadCanvasFonts() so the type is right. */
export function makeSceneTextures(theme: ThemeName): SceneTextures {
  let layout = { entities: [] as Rect[], clauses: [] as Rect[] };
  const sheet = texture(SHEET_PX.w, SHEET_PX.h, (ctx) => {
    layout = drawSheetBase(ctx);
  });
  const measure = document.createElement('canvas').getContext('2d');
  const entities = SHEET_ENTITIES.map((e, i) => {
    const size = measure ? entityMarkSize(measure, e) : { w: 900, h: 64 };
    const mark = (state: EntityState) =>
      texture(size.w, size.h, (ctx) => drawEntityMark(ctx, e, state));
    return {
      rect: layout.entities[i] ?? { x: 0, y: 0, w: 1, h: 1 },
      size,
      marks: { raw: mark('raw'), masked: mark('masked'), restored: mark('restored') },
      chip: texture(CHIP_LABEL_PX.w, CHIP_LABEL_PX.h, (ctx) => drawChipLabel(ctx, e)),
      chipPx: measure ? pageChipWidthPx(measure, e) : 180,
    };
  });
  const t = THEMES[theme];
  return {
    sheet,
    entities,
    clauses: layout.clauses,
    highMark: texture(1024, 128, drawHighMark),
    card: texture(CARD_PX.w, CARD_PX.h, (ctx) => drawReviewCard(ctx, theme)),
    deviceSign: texture(640, 96, (ctx) => drawSign(ctx, 'THIS DEVICE', t['accent-ink'])),
    cloudSign: texture(640, 96, (ctx) => drawSign(ctx, 'CLOUD', t['cloud-ink'])),
    blob: texture(256, 256, (ctx) => drawBlob(ctx), false),
    brushed: brushedTexture(),
  };
}

/** Frees every texture. */
export function disposeSceneTextures(t: SceneTextures): void {
  t.sheet.dispose();
  t.highMark.dispose();
  t.card.dispose();
  t.deviceSign.dispose();
  t.cloudSign.dispose();
  t.blob.dispose();
  t.brushed.dispose();
  for (const e of t.entities) {
    e.chip.dispose();
    for (const m of Object.values(e.marks)) m.dispose();
  }
}
