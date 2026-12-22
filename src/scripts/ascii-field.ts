/**
 * Glyph canvases: the seams between page and band sections, the still text
 * field behind a band, and the turning sphere behind the hero heading.
 *
 * Every canvas is marked with data-ascii:
 * - "seam": a boundary between the page colour and the band colour, shaped by
 *   layered noise. It shifts a few rows as the page scrolls, and only the cells
 *   that change are redrawn. Add data-flip to put the band on top, and
 *   data-tail with a number of rows to let the glyphs thin out below it, and
 *   data-field to carry on the text field of the hero or page field right above it.
 * - "field": rows of dim text that never move, in the band colours. Add data-page
 *   for the even field in the page colours that the hero has, or data-tail with a
 *   number of rows to let the glyphs thin out at the bottom.
 * - "hero": the same field in the page colours, with a sphere drawn into the
 *   element marked data-ascii-art in the same section. A click on that
 *   element throws glyphs out of the sphere, which itself stays as it is;
 *   holding first makes the burst bigger.
 *
 * Glyphs are drawn from prerendered sprites in device pixels so that redraws
 * stay cheap. With reduced motion everything is drawn once and stays still.
 * Colours come from the custom properties --page-bg, --page-fg, --band-bg,
 * --band-fg and --ascii-accent.
 */

const PHRASE =
  "DESIGN THE WHOLE · NOT JUST THE SCREEN · SERVICE DESIGN · USER RESEARCH · PROTOTYPING · DIGITAL CARE · CONNECTED DEVICES · SYSTEMS THINKING · ";
const ATLAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/+*#@";
const CHARS = Array.from(new Set(PHRASE + ATLAS + "·#")).join("");
const CELL_H = 14;
/** Rows that run on below a seam or band and thin out over the plain surface there, and their height in CSS pixels */
export const TAIL_ROWS = 7;
export const TAIL_HEIGHT = TAIL_ROWS * CELL_H;
const FONT_SIZE = 10.4;
const FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const TICK_MS = 120;
/** Frequency and amplitude (share of the height) of the noise layers that shape a seam */
const OCTAVES: [number, number][] = [
  [0.045, 0.07],
  [0.12, 0.04],
  [0.33, 0.02],
];
/** Strength of the still text field on the page colour */
const PAGE_FIELD_ALPHA = 0.055;
const CHARGE_S = 0.9;
const RIPPLE_S = 1.8;
const RIPPLE_REACH = 2.3;
/** Time for a word to build itself up again after a burst */
const REGROW_MS = 1800;
/** Glyphs for a word, from faint to dense */
const WORD_RAMP = "·+*#@";

/** Colours read from CSS for one canvas */
interface Palette {
  pageBg: string;
  pageFg: string;
  bandBg: string;
  bandFg: string;
  accent: string;
}

/** Glyphs of one colour, one cell per character, in device pixels */
interface Sprites {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

/** Press and hold state for the hero sphere */
interface Touch {
  x: number;
  y: number;
  tx: number;
  ty: number;
  inside: boolean;
  influence: number;
  holding: boolean;
  charged: boolean;
  charge: number;
  ripples: { start: number; strength: number }[];
  /** Time of the last burst, and the strength of one still to be spawned */
  burst: number;
  pending: number;
  /** How long after a burst the hero keeps animating, in ms (a word builds itself up again) */
  regrow: number;
  particles: Particle[];
  spin: number;
  angle: number;
}

/** A glyph thrown out of the sphere, in device pixels */
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  ch: string;
  hot: boolean;
}

/** State for one canvas */
interface Surface {
  el: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  kind: "seam" | "field" | "hero";
  flip: boolean;
  /** Seam only: the page side carries on the hero's text field */
  field: boolean;
  /** Field only: drawn in the page colours, like the hero's field */
  page: boolean;
  dpr: number;
  /** Size in device pixels */
  w: number;
  h: number;
  cols: number;
  rows: number;
  /** Column edges in device pixels, cols + 1 entries */
  xs: Int32Array;
  cellH: number;
  colors: Palette;
  sprites: Map<string, Sprites>;
  phase: Uint8Array;
  dirty: boolean;
  drawn: boolean;
  visible: boolean;
  /** Distance from the top of the document, in CSS pixels */
  docTop: number;
  cssH: number;
  /** Seam and field: rows at the bottom where the glyphs thin out, outside the section itself */
  tail: number;
  // seam
  step: number;
  flipWithin: Float32Array;
  dustWithin: Float32Array;
  levelWithin: Float32Array;
  solid: Uint8Array;
  charIdx: Uint8Array;
  state: Int16Array;
  // hero
  art: HTMLElement | null;
  cue: HTMLElement | null;
  back: HTMLCanvasElement | null;
  touch: Touch | null;
  lastRegion: [number, number, number, number] | null;
  /** Word drawn in place of the sphere (data-shape), and its coverage per cell */
  word: string;
  mask: Float32Array | null;
  /** Shows the release cue once a hold is fully charged */
  onCharged: (() => void) | null;
}

/** Hash of three integers to a number in [0, 1) */
function hash(a: number, b: number, c: number): number {
  let r = Math.imul(a, 0x466f45d) ^ Math.imul(b, 0x127409f) ^ Math.imul(c, 0x4f9ffb7);
  r = Math.imul(r ^ (r >>> 16), 0x85ebca6b);
  r = Math.imul(r ^ (r >>> 13), 0xc2b2ae35);
  return ((r ^ (r >>> 16)) >>> 0) / 4294967296;
}

/** Smoothstep easing for value noise */
function smooth(e: number): number {
  return e * e * (3 - 2 * e);
}

/** Smoothstep between two edges */
function ramp(a: number, b: number, x: number): number {
  return smooth(Math.min(1, Math.max(0, (x - a) / (b - a))));
}

/** One dimensional value noise */
function noise1(x: number, seed: number): number {
  const i = Math.floor(x);
  const a = hash(i, 0, seed);
  return a + (hash(i + 1, 0, seed) - a) * smooth(x - i);
}

/** Two dimensional value noise */
function noise2(x: number, y: number, seed: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = smooth(x - i);
  const a = hash(i, j, seed);
  const b = hash(i, j + 1, seed);
  const top = a + (hash(i + 1, j, seed) - a) * u;
  return top + (b + (hash(i + 1, j + 1, seed) - b) * u - top) * smooth(y - j);
}

/** Distance within which a value under a threshold counts, on a log falloff */
function within(v: number, threshold: number, k: number): number {
  return v < threshold ? -k * Math.log(v / threshold) : -1;
}

/** Reads the palette from the canvas's computed custom properties */
function readColors(el: HTMLElement): Palette {
  const s = getComputedStyle(el);
  const v = (name: string, fallback: string) => s.getPropertyValue(name).trim() || fallback;
  return {
    pageBg: v("--page-bg", "#E1E1E1"),
    pageFg: v("--page-fg", "#252F38"),
    bandBg: v("--band-bg", "#252F38"),
    bandFg: v("--band-fg", "#E1E1E1"),
    accent: v("--ascii-accent", "#E08068"),
  };
}

/** Prerenders every glyph in one colour, or returns the cached sheet */
function sprites(s: Surface, color: string): Sprites {
  const hit = s.sprites.get(color);
  if (hit) return hit;
  const w = Math.max(...Array.from(s.xs.subarray(1)).map((x, i) => x - s.xs[i]));
  const h = s.cellH;
  const canvas = document.createElement("canvas");
  canvas.width = w * CHARS.length;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.font = `500 ${FONT_SIZE * s.dpr}px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = color;
  for (let i = 0; i < CHARS.length; i++) ctx.fillText(CHARS[i], i * w + w / 2, h * 0.57);
  const sheet = { canvas, w, h };
  s.sprites.set(color, sheet);
  return sheet;
}

/** Draws one glyph into a cell of the surface */
function glyph(s: Surface, ctx: CanvasRenderingContext2D, ch: string, c: number, r: number, color: string, alpha: number): void {
  const i = CHARS.indexOf(ch);
  if (i < 0 || ch === " ") return;
  const sheet = sprites(s, color);
  const x = s.xs[c] + Math.round((s.xs[c + 1] - s.xs[c] - sheet.w) / 2);
  ctx.globalAlpha = alpha;
  ctx.drawImage(sheet.canvas, i * sheet.w, 0, sheet.w, sheet.h, x, r * s.cellH, sheet.w, sheet.h);
}

/** Fills one cell with a colour */
function fill(s: Surface, ctx: CanvasRenderingContext2D, c: number, r: number, color: string): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = color;
  ctx.fillRect(s.xs[c], r * s.cellH, s.xs[c + 1] - s.xs[c], s.cellH);
}

/**
 * Lets the seam below a hero or page field start where its last whole row ends, so the
 * field runs on across the edge without a clipped row.
 */
function alignSeamBelow(s: Surface): void {
  const seam = s.el.closest("section")?.nextElementSibling?.querySelector<HTMLElement>("canvas[data-field]");
  if (!seam) return;
  const rest = (s.h % s.cellH) / s.dpr;
  seam.style.top = `${-rest}px`;
  seam.style.height = `calc(100% + var(--tail, 0px) + ${rest}px)`;
}

/** Sizes the backing store to the element and works out the grid */
function resize(s: Surface): void {
  const rect = s.el.getBoundingClientRect();
  // Fields never move and their glyphs are dim, so 1.5x is as sharp as the eye can tell
  const dpr = Math.min(s.kind === "field" && !s.page ? 1.5 : 2, window.devicePixelRatio || 1);
  s.dpr = dpr;
  s.w = Math.max(1, Math.round(rect.width * dpr));
  s.h = Math.max(1, Math.round(rect.height * dpr));
  s.el.width = s.w;
  s.el.height = s.h;
  s.cssH = rect.height;
  s.docTop = rect.top + window.scrollY;
  s.cellH = Math.max(1, Math.round(CELL_H * dpr));
  s.rows = Math.ceil(s.h / s.cellH);
  if (s.kind === "hero" || s.page) alignSeamBelow(s);

  if (s.kind === "seam") {
    s.cols = Math.max(8, Math.round(rect.width / (CELL_H * 0.55)));
    s.xs = Int32Array.from({ length: s.cols + 1 }, (_, i) => Math.round((i * s.w) / s.cols));
  } else {
    s.ctx.font = `500 ${FONT_SIZE}px ${FONT_FAMILY}`;
    const cw = Math.max(1, Math.round((s.ctx.measureText("M").width + 1.4) * dpr));
    s.cols = Math.ceil(s.w / cw);
    s.xs = Int32Array.from({ length: s.cols + 1 }, (_, i) => i * cw);
  }

  const n = s.cols * s.rows;
  s.phase = new Uint8Array(n);
  s.colors = readColors(s.el);
  s.sprites = new Map();
  s.dirty = false;
  s.drawn = false;
  s.lastRegion = null;
  s.mask = null;

  if (s.kind === "seam") {
    s.flipWithin = new Float32Array(n);
    s.dustWithin = new Float32Array(n);
    s.solid = new Uint8Array(n);
    s.charIdx = new Uint8Array(n);
    s.state = new Int16Array(n).fill(-1);
    s.levelWithin = Float32Array.from({ length: 4 }, (_, i) => -0.1 * seamRows(s) * Math.log(((i + 0.5) / 4) ** 1.43));
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) prepareSeamCell(s, c, r);
  }
}

/** Number of rows that belong to the seam itself, without its tail */
function seamRows(s: Surface): number {
  return s.rows - s.tail;
}

/**
 * How much is left of a faint band glyph in a seam or field with a tail, from 1 down to 0
 * at the last row. Patches and single glyphs go at different depths, so the text
 * dissolves unevenly instead of ending on a line.
 */
function tailFade(s: Surface, c: number, r: number): number {
  if (!s.tail) return 1;
  const from = s.kind === "seam" ? 0.6 * seamRows(s) : s.rows - 2 * s.tail;
  const depth = (r + 1 - from) / (s.rows - from);
  const uneven = 0.7 * (noise2(c * 0.06, r * 0.22, 31) - 0.5) + 0.5 * (hash(c, r, 32) - 0.5);
  return (1 - ramp(0.1, 0.8, depth + uneven)) * (1 - ramp(0.75, 1, depth));
}

/** Works out how close to the boundary a seam cell flips colour or shows a loose glyph */
function prepareSeamCell(s: Surface, c: number, r: number): void {
  const rows = seamRows(s);
  const i = r * s.cols + c;
  const ph = s.phase[i];
  const fade = ramp(0, 0.14 * rows, Math.min(r, rows - 1 - r));
  const sv = 0.86 * noise2(0.09 * c, 0.8 * r, 3) + 0.14 * hash(c, r, 4 + ph);
  const o = 0.8 * noise2(0.2 * c, r, 6) + 0.2 * hash(c, r, 7 + ph);
  const ch = (c + Math.floor(hash(r, 0, 5) * PHRASE.length) + 7 * ph) % PHRASE.length;
  const blank = PHRASE[ch] === " ";
  s.flipWithin[i] = within(1 - sv, 0.4 * fade, 0.085 * rows);
  s.dustWithin[i] = blank ? -1 : within(o, 0.62 * fade, 0.1 * rows);
  s.solid[i] = !blank && hash(c, r, 8) < 0.82 ? 1 : 0;
  s.charIdx[i] = ch;
}

/** Row (fractional) where a seam crosses the given column */
function edge(s: Surface, c: number): number {
  const rows = seamRows(s);
  let v = rows / 2 + s.step / 2;
  OCTAVES.forEach(([f, a], i) => {
    v += (noise1(c * f + 0.045 * s.step * i, 10 + i) - 0.5) * 2 * a * rows;
  });
  return Math.min(Math.max(v, 0.14 * rows), 0.86 * rows);
}

/**
 * State of a seam cell as a small number: bit 0 band background, bits 1-2 the
 * glyph (none, solid, dust, faint), bits 3-5 the dust level.
 */
function seamState(s: Surface, c: number, r: number, b: number): number {
  const i = r * s.cols + c;
  const d = Math.abs(r + 0.5 - b);
  const top = r + 0.5 < b;
  const band = s.flip ? top : !top;
  if (d < s.flipWithin[i]) return (band ? 0 : 1) | (s.solid[i] ? 1 << 1 : 0);
  if (d < s.dustWithin[i]) {
    let level = 0;
    while (level < 4 && d < s.levelWithin[level]) level++;
    return (band ? 1 : 0) | (2 << 1) | (level << 3);
  }
  if (band) return 1 | (3 << 1);
  return s.field ? 3 << 1 : 0;
}

/** Paints one seam cell from its state */
function paintSeamCell(s: Surface, c: number, r: number, st: number): void {
  const { ctx, colors } = s;
  const bandBg = (st & 1) === 1;
  fill(s, ctx, c, r, bandBg ? colors.bandBg : colors.pageBg);
  const type = (st >> 1) & 3;
  if (!type) return;
  const ch = PHRASE[s.charIdx[r * s.cols + c]];
  if (type === 1) glyph(s, ctx, ch, c, r, bandBg ? colors.pageBg : colors.bandBg, 1);
  else if (type === 2) glyph(s, ctx, ch, c, r, bandBg ? colors.bandFg : colors.pageFg, 0.28 + (((st >> 3) & 7) / 4) * 0.72);
  else glyph(s, ctx, ch, c, r, bandBg ? colors.bandFg : colors.pageFg, bandBg ? 0.07 * tailFade(s, c, r) : PAGE_FIELD_ALPHA);
}

/** Redraws the seam cells whose state changed since the last draw */
function updateSeam(s: Surface): void {
  for (let c = 0; c < s.cols; c++) {
    const b = edge(s, c);
    for (let r = 0; r < s.rows; r++) {
      const i = r * s.cols + c;
      const st = seamState(s, c, r, b);
      if (st === s.state[i]) continue;
      s.state[i] = st;
      paintSeamCell(s, c, r, st);
    }
  }
  s.ctx.globalAlpha = 1;
}

/** Re-rolls twelve cells near a seam's boundary */
function stirSeam(s: Surface): void {
  for (let k = 0; k < 12; k++) {
    const c = Math.floor(Math.random() * s.cols);
    const b = edge(s, c);
    const r = Math.round(b + (Math.random() - 0.5) * seamRows(s) * 0.4);
    if (r < 0 || r >= s.rows) continue;
    const i = r * s.cols + c;
    s.phase[i] = (s.phase[i] + 1) % 251;
    prepareSeamCell(s, c, r);
    s.state[i] = seamState(s, c, r, b);
    paintSeamCell(s, c, r, s.state[i]);
  }
  s.ctx.globalAlpha = 1;
}

/**
 * Draws rows of dim text into a context covering the whole surface. With
 * fade, the words come and go in soft patches instead of an even tone.
 */
/** Elements in a band whose glyphs behind them are dimmed */
const CONTENT = "h1, h2, h3, h4, p, li, label, input, textarea, button, figure, iframe, .button, .text, .index-label, .timeline-content, .timeline-year";

/**
 * How much of each cell is covered by text or other content in the band, from 0
 * to 1, with a soft edge two cells wide around each element.
 */
function contentCover(s: Surface): Float32Array {
  const cover = new Float32Array(s.cols * s.rows);
  const band = s.el.parentElement;
  if (!band) return cover;
  const origin = s.el.getBoundingClientRect();
  const cellW = s.w / s.cols / s.dpr;
  const cellH = s.cellH / s.dpr;
  const EDGE = 2;
  band.querySelectorAll<HTMLElement>(CONTENT).forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    // Where it ends up, not where a fade-up animation has it now
    const transform = getComputedStyle(el).transform;
    const shift = transform && transform !== "none" ? new DOMMatrixReadOnly(transform).m42 : 0;
    const c0 = (r.left - origin.left) / cellW;
    const c1 = (r.right - origin.left) / cellW;
    const r0 = (r.top - shift - origin.top) / cellH;
    const r1 = (r.bottom - shift - origin.top) / cellH;
    for (let row = Math.max(0, Math.floor(r0 - EDGE)); row < Math.min(s.rows, Math.ceil(r1 + EDGE)); row++) {
      const dy = Math.max(0, r0 - (row + 1), row - r1);
      for (let col = Math.max(0, Math.floor(c0 - EDGE)); col < Math.min(s.cols, Math.ceil(c1 + EDGE)); col++) {
        const dx = Math.max(0, c0 - (col + 1), col - c1);
        const k = 1 - Math.min(1, Math.hypot(dx, dy) / EDGE);
        const i = row * s.cols + col;
        if (k > cover[i]) cover[i] = k;
      }
    }
  });
  return cover;
}

/**
 * Paints the static glyph field. With fade the words come and go in soft patches,
 * and are dimmer behind the band's text and other content.
 */
function paintField(s: Surface, ctx: CanvasRenderingContext2D, bg: string, fg: string, alpha: number, fade = false): void {
  ctx.globalAlpha = 1;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s.w, s.h);
  const cover = fade ? contentCover(s) : null;
  for (let r = 0; r < s.rows; r++) {
    const offset = Math.floor(hash(r, 0, 5) * PHRASE.length);
    for (let c = 0; c < s.cols; c++) {
      let a = alpha;
      if (fade) {
        const k = ramp(0.3, 0.75, 0.75 * noise2(c * 0.035, r * 0.16, 21) + 0.25 * noise2(c * 0.11, r * 0.4, 22));
        a *= (0.55 + 0.6 * k) * (1 - 0.6 * cover![r * s.cols + c]) * tailFade(s, c, r);
      }
      glyph(s, ctx, PHRASE[(c + offset) % PHRASE.length], c, r, fg, a);
    }
  }
  ctx.globalAlpha = 1;
}

/** Brightness of the sphere at a point inside its unit circle, or 0 outside it */
function sphere(nx: number, ny: number, angle: number): number {
  const q = nx * nx + ny * ny;
  if (q >= 1) return 0;
  const nz = Math.sqrt(1 - q);
  const light = Math.max(0, -0.45 * nx - 0.55 * ny + 0.7 * nz);
  const lon = Math.atan2(nx, nz) + angle;
  const lat = Math.asin(ny);
  const grid = Math.abs(Math.sin(lon * 5)) > 0.94 || Math.abs(Math.sin(lat * 6)) > 0.93 ? 1 : 0;
  return Math.min(1, 0.1 + 0.6 * light + 0.4 * grid * (0.35 + 0.65 * light));
}

/** Box of the hero art in device pixels, relative to the canvas */
function artBox(s: Surface): { x: number; y: number; w: number; h: number } | null {
  if (!s.art) return null;
  const cr = s.el.getBoundingClientRect();
  const ar = s.art.getBoundingClientRect();
  return { x: (ar.left - cr.left) * s.dpr, y: (ar.top - cr.top) * s.dpr, w: ar.width * s.dpr, h: ar.height * s.dpr };
}

/** How much of each cell the word covers, from the site font drawn as large as the art allows */
function wordMask(s: Surface): Float32Array {
  const mask = new Float32Array(s.cols * s.rows);
  const art = artBox(s);
  if (!art) return mask;
  const cellW = s.xs[1] - s.xs[0];
  const off = document.createElement("canvas");
  off.width = s.cols;
  off.height = s.rows;
  const octx = off.getContext("2d", { willReadFrequently: true });
  if (!octx) return mask;
  const family = getComputedStyle(document.body).fontFamily;
  octx.scale(1 / cellW, 1 / s.cellH);
  octx.font = `500 100px ${family}`;
  const m = octx.measureText(s.word);
  const inkH = (m.actualBoundingBoxAscent || 72) + (m.actualBoundingBoxDescent || 0);
  // On wide screens a word can sit to the right (data-shape-align="right"), leaving room for a heading
  const right = s.el.dataset.shapeAlign === "right" && art.w / s.dpr > 768;
  const size = 100 * Math.min((art.h * 0.62) / inkH, (art.w * (right ? 0.5 : 0.92)) / Math.max(1, m.width));
  octx.font = `500 ${size}px ${family}`;
  octx.textAlign = right ? "right" : "center";
  octx.textBaseline = "alphabetic";
  const asc = (m.actualBoundingBoxAscent || 72) * (size / 100);
  const desc = (m.actualBoundingBoxDescent || 0) * (size / 100);
  octx.fillStyle = "#000";
  octx.fillText(s.word, right ? art.x + art.w : art.x + art.w / 2, art.y + art.h / 2 + (asc - desc) / 2);
  const data = octx.getImageData(0, 0, s.cols, s.rows).data;
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] / 255;
  return mask;
}

/** Centre and radius of the sphere in device pixels */
function sphereBox(s: Surface): { cx: number; cy: number; radius: number } | null {
  if (!s.art) return null;
  const cr = s.el.getBoundingClientRect();
  const ar = s.art.getBoundingClientRect();
  return {
    cx: (ar.left - cr.left + ar.width / 2) * s.dpr,
    cy: (ar.top - cr.top + ar.height / 2) * s.dpr,
    radius: Math.min(ar.width, ar.height) * 0.42 * s.dpr,
  };
}

/** Advances the press and hold state by dt seconds */
function stepTouch(t: Touch, dt: number, now: number): void {
  t.influence += ((t.inside ? 1 : 0) - t.influence) * (1 - Math.exp(-6 * dt));
  const follow = 1 - Math.exp(-14 * dt);
  t.x += (t.tx - t.x) * follow;
  t.y += (t.ty - t.y) * follow;
  if (t.holding) t.charge = Math.min(1, t.charge + dt / CHARGE_S);
  else t.charge *= Math.exp(-10 * dt);
  t.ripples = t.ripples.filter((r) => now - r.start < RIPPLE_S);
  let push = 0;
  t.ripples.forEach((r) => {
    const a = (now - r.start) / RIPPLE_S;
    push = Math.max(push, r.strength * ramp(0, 0.22, a) * (1 - ramp(0.78, 1, a)));
  });
  t.spin += (0.12 + 1.4 * smooth(t.charge) + 2.2 * push - t.spin) * (1 - Math.exp(-4 * dt));
  t.angle += t.spin * dt;
  const drag = Math.exp(-1.8 * dt);
  t.particles = t.particles.filter((p) => {
    p.age += dt;
    p.vx *= drag;
    p.vy = p.vy * drag + 90 * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    return p.age < p.life;
  });
}

/** Throws glyphs out from the lit cells of the sphere */
function spawnBurst(s: Surface, t: Touch, box: { cx: number; cy: number; radius: number }): void {
  const k = t.pending;
  t.pending = 0;
  const want = Math.round(380 + 720 * k);
  if (s.mask) {
    const cells: number[] = [];
    s.mask.forEach((v, i) => { if (v > 0.35) cells.push(i); });
    const cellW = s.xs[1] - s.xs[0];
    for (let n = 0; n < Math.round(want * 1.4) && cells.length; n++) {
      const i = cells[Math.floor(Math.random() * cells.length)];
      const x = (i % s.cols + 0.5) * cellW;
      const y = (Math.floor(i / s.cols) + 0.5) * s.cellH;
      const dx = (x - box.cx) / box.radius;
      const dy = (y - box.cy) / box.radius;
      const d = Math.hypot(dx, dy) || 1;
      const a = Math.atan2(dy, dx) + 0.5 * (Math.random() - 0.5);
      const speed = box.radius * (0.5 + 1.6 * Math.random()) * (0.5 + 0.6 * Math.min(1.5, d)) * (0.6 + 0.6 * k);
      t.particles.push({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed - box.radius * 0.4 * Math.random(),
        age: 0,
        life: 0.8 + 1.1 * Math.random(),
        ch: ATLAS[Math.floor(Math.random() * ATLAS.length)],
        hot: Math.random() < 0.07,
      });
    }
    return;
  }
  for (let tries = 0, n = 0; n < want && tries < want * 4; tries++) {
    const a = Math.random() * Math.PI * 2;
    const d = Math.sqrt(Math.random());
    const nx = Math.cos(a) * d;
    const ny = Math.sin(a) * d;
    if (sphere(nx, ny, t.angle) < 0.15) continue;
    const speed = box.radius * (0.7 + 1.9 * Math.random()) * (0.45 + d) * (0.6 + 0.6 * k);
    const tx = -Math.sin(a);
    const ty = Math.cos(a);
    const swirl = 0.35 * (Math.random() - 0.3);
    t.particles.push({
      x: box.cx + nx * box.radius,
      y: box.cy + ny * box.radius,
      vx: (Math.cos(a) + tx * swirl) * speed,
      vy: (Math.sin(a) + ty * swirl) * speed,
      age: 0,
      life: 0.8 + 1.1 * Math.random(),
      ch: ATLAS[Math.floor(Math.random() * ATLAS.length)],
      hot: Math.random() < 0.07,
    });
    n++;
  }
}

/** True while the hero needs a new frame every animation frame */
function touchBusy(t: Touch | null): boolean {
  return !!t && (t.influence > 0.01 || t.charge > 0.01 || t.ripples.length > 0 || t.spin > 0.13 ||
    t.particles.length > 0 || t.pending > 0 || performance.now() - t.burst < t.regrow);
}

/** Draws the hero sphere over the cached field, touching only the cells it covers */
function drawHero(s: Surface, now: number, reveal: number): void {
  const { ctx, colors, cols, rows, xs, cellH } = s;
  if (s.word && !s.mask) s.mask = wordMask(s);
  const mask = s.mask;
  const art = mask ? artBox(s) : null;
  const box = art ? { cx: art.x + art.w / 2, cy: art.y + art.h / 2, radius: Math.min(art.w, art.h) * 0.42 } : sphereBox(s);
  if (!s.back || !box || box.radius < 1) return;
  const t = s.touch;
  const ripples = t?.ripples ?? [];
  if (t && t.pending > 0) spawnBurst(s, t, box);
  const flying = !!t && t.particles.length > 0;
  const reach = box.radius * (ripples.length ? RIPPLE_REACH : 1.02);
  const reachX = art ? Math.max(art.w / 2, reach) : reach;
  const reachY = art ? Math.max(art.h / 2, reach) : reach;

  const c0 = Math.max(0, Math.floor((box.cx - reachX) / (xs[1] - xs[0])));
  const c1 = Math.min(cols - 1, Math.ceil((box.cx + reachX) / (xs[1] - xs[0])));
  const r0 = Math.max(0, Math.floor((box.cy - reachY) / cellH));
  const r1 = Math.min(rows - 1, Math.ceil((box.cy + reachY) / cellH));
  // A word builds itself up again after a burst, cell by cell
  const since = t ? (now - t.burst) / REGROW_MS : 1;

  const region: [number, number, number, number] = flying ? [0, 0, cols - 1, rows - 1] : [c0, r0, c1, r1];
  const last = s.lastRegion;
  const rc0 = last ? Math.min(last[0], c0) : c0;
  const rr0 = last ? Math.min(last[1], r0) : r0;
  const rc1 = last ? Math.max(last[2], c1) : c1;
  const rr1 = last ? Math.max(last[3], r1) : r1;
  const x = xs[rc0];
  const y = rr0 * cellH;
  const w = xs[rc1 + 1] - x;
  const h = (rr1 + 1) * cellH - y;
  ctx.globalAlpha = 1;
  ctx.drawImage(s.back, x, y, w, h, x, y, w, h);
  s.lastRegion = region;

  const base = PAGE_FIELD_ALPHA;
  const charge = t ? smooth(t.charge) : 0;
  const radius = box.radius * (1 - 0.05 * charge);
  const angle = t ? t.angle : (now / 1000) * 0.12;
  const hover = t ? t.influence : 0;
  const hoverR = radius * 0.35;
  const mx = t ? t.x * s.dpr : -1e6;
  const my = t ? t.y * s.dpr : -1e6;
  const frame = Math.floor(now / 70);
  const waves = ripples.map((r) => {
    const a = (now - r.start) / RIPPLE_S;
    return { at: 2.1 * ramp(0, 1, a), k: r.strength * ramp(0, 0.22, a) * (1 - ramp(0.78, 1, a)) };
  });

  for (let r = r0; r <= r1; r++) {
    const py = r * cellH + cellH / 2;
    const offset = Math.floor(hash(r, 0, 5) * PHRASE.length);
    for (let c = c0; c <= c1; c++) {
      const px = (xs[c] + xs[c + 1]) / 2;
      const nx = (px - box.cx) / radius;
      const ny = (py - box.cy) / radius;
      const dist = Math.sqrt(nx * nx + ny * ny);
      let wave = 0;
      for (const v of waves) wave = Math.max(wave, v.k * (1 - ramp(0, 0.26, Math.abs(dist - v.at))));
      let b: number;
      if (mask) {
        const m = mask[r * cols + c];
        const sweep = 0.5 + 0.5 * Math.sin(c * 0.08 + r * 0.22 - angle * 4);
        const back = since < 1 ? ramp(0, 1, (since - 0.22) * 1.9 - hash(c, r, 9) * 0.5) : 1;
        b = m > 0.04 ? m * (0.6 + 0.4 * sweep) * back : 0;
      } else {
        b = sphere(nx, ny, angle);
      }
      if (b <= 0.02 && wave <= 0.02) continue;

      const ph = s.phase[r * cols + c];
      // A word is drawn with dense glyphs so it reads at a glance; the sphere uses the phrase
      let ch = mask ? WORD_RAMP[Math.min(WORD_RAMP.length - 1, Math.floor(b * WORD_RAMP.length))] : PHRASE[(c + offset) % PHRASE.length];
      const shown = Math.min(1, Math.max(0, reveal * 1.4 - hash(c, r, 1) * 0.4 - (ny + 1) * 0.3));
      let a = mask ? (0.18 + 0.42 * b) * shown : base + (0.6 - base) * b * shown;
      let scramble = ph > 0 && hash(c, r, ph) > 0.55 ? 1 : 0;

      if (hover > 0.01 && b > 0) {
        const d = Math.hypot(px - mx, py - my) / hoverR;
        if (d < 1) {
          const k = (1 - d) * (1 - d) * hover;
          a += 0.35 * k;
          if (hash(c, r, frame) < k) scramble = 2;
        }
      }
      if (charge > 0.01 && b > 0) {
        a += 0.3 * charge * b;
        if (hash(c, r, frame + 1) < 0.5 * charge) scramble = 2;
      }
      if (wave > 0.08 && hash(c, r, frame + 3) < wave) scramble = 2;
      if (scramble) ch = ATLAS[Math.floor(hash(c, r, scramble === 2 ? frame + 7 : ph + 2) * ATLAS.length)];

      const hot = (shown === 1 && b > 0 && hash(c, r, 12 + ph) > 0.988) || (wave > 0.3 && hash(c, r, 30 + frame) < wave * 0.3);
      if (b > 0 || wave > 0.02) fill(s, ctx, c, r, colors.pageBg);
      if (hot) {
        fill(s, ctx, c, r, colors.accent);
        glyph(s, ctx, ch === " " ? "#" : ch, c, r, colors.pageBg, 1);
        continue;
      }
      a = Math.min(1, Math.max(a, 0.2 + 0.8 * wave));
      if (ch === " " && (b > 0.5 || wave > 0.3)) ch = "·";
      glyph(s, ctx, ch, c, r, colors.pageFg, a);
    }
  }
  if (t && t.particles.length) {
    // Flying glyphs move through the grid itself: each one takes over the cell it is in
    const cellW = xs[1] - xs[0];
    for (const p of t.particles) {
      const c = Math.floor(p.x / cellW);
      const r = Math.floor(p.y / cellH);
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      fill(s, ctx, c, r, colors.pageBg);
      glyph(s, ctx, p.ch, c, r, p.hot ? colors.accent : colors.pageFg, 0.2 + 0.75 * (1 - p.age / p.life) ** 1.3);
    }
  }
  ctx.globalAlpha = 1;

  if (!touchBusy(t)) {
    for (let k = 0; k < 12; k++) {
      const c = Math.floor((box.cx + (Math.random() - 0.5) * 2 * radius) / (xs[1] - xs[0]));
      const r = Math.floor((box.cy + (Math.random() - 0.5) * 2 * radius) / cellH);
      if (c >= 0 && c < cols && r >= 0 && r < rows) s.phase[r * cols + c] = (s.phase[r * cols + c] + 1) % 251;
    }
  }
}

/** Wires press and hold on the hero art. Returns a function that removes the listeners. */
function bindTouch(s: Surface, onWake: () => void): () => void {
  const art = s.art;
  if (!art) return () => {};
  const t: Touch = {
    x: 0, y: 0, tx: 0, ty: 0,
    inside: false, influence: 0,
    holding: false, charged: false, charge: 0,
    ripples: [], spin: 0.12, angle: 0,
    burst: -1e9, pending: 0, particles: [], regrow: s.word ? REGROW_MS + 400 : 300,
  };
  s.touch = t;
  const cue = s.cue;
  const labels = {
    idle: cue?.dataset.idle ?? "",
    holding: cue?.dataset.holding ?? "",
    charged: cue?.dataset.charged ?? "",
  };
  const label = (key: keyof typeof labels) => {
    if (cue && cue.textContent !== labels[key]) cue.textContent = labels[key];
  };
  const local = (e: PointerEvent) => {
    const r = s.el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const moveCue = (e: PointerEvent) => {
    if (!cue || e.pointerType !== "mouse") return;
    const r = art.getBoundingClientRect();
    cue.style.transform = `translate(${e.clientX - r.left + 20}px, ${e.clientY - r.top + 20}px)`;
  };
  const ac = new AbortController();
  const opts = { signal: ac.signal };

  art.addEventListener("pointerenter", (e) => {
    const p = local(e);
    t.x = t.tx = p.x;
    t.y = t.ty = p.y;
    t.inside = true;
    moveCue(e);
    art.classList.add("is-hover");
    onWake();
  }, opts);
  art.addEventListener("pointermove", (e) => {
    const p = local(e);
    t.tx = p.x;
    t.ty = p.y;
    moveCue(e);
  }, { ...opts, passive: true });
  const reset = () => {
    t.holding = false;
    t.charged = false;
    label("idle");
  };
  art.addEventListener("pointerleave", () => {
    t.inside = false;
    art.classList.remove("is-hover");
    reset();
  }, opts);
  art.addEventListener("pointercancel", reset, opts);
  art.addEventListener("pointerdown", (e) => {
    const p = local(e);
    t.x = t.tx = p.x;
    t.y = t.ty = p.y;
    if (e.pointerType !== "mouse") t.inside = true;
    t.holding = true;
    t.charged = false;
    label("holding");
    onWake();
  }, opts);
  art.addEventListener("pointerup", (e) => {
    if (!t.holding) return;
    t.pending = 0.6 + 0.8 * t.charge;
    t.burst = performance.now();
    // A shock wave runs out through the grid along with the burst
    t.ripples.push({ start: t.burst, strength: t.pending });
    onWake();
    reset();
    if (e.pointerType !== "mouse") t.inside = false;
  }, opts);
  art.addEventListener("contextmenu", (e) => {
    if (t.holding) e.preventDefault();
  }, opts);

  s.onCharged = () => label("charged");
  label("idle");
  return () => {
    ac.abort();
    s.onCharged = null;
  };
}

let teardown: (() => void) | null = null;

/** Starts every glyph canvas on the page. Safe to call again after a page swap. */
export function initAsciiField(): void {
  teardown?.();
  teardown = null;

  const els = Array.from(document.querySelectorAll<HTMLCanvasElement>("canvas[data-ascii]"));
  if (!els.length) return;

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  const surfaces: Surface[] = [];
  els.forEach((el) => {
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const kind = (el.dataset.ascii as Surface["kind"]) || "field";
    const section = el.closest("section");
    surfaces.push({
      el, ctx, kind,
      flip: el.hasAttribute("data-flip"),
      field: el.hasAttribute("data-field"),
      page: el.hasAttribute("data-page"),
      tail: Number(el.dataset.tail) || 0,
      dpr: 1, w: 0, h: 0, cols: 1, rows: 1,
      xs: new Int32Array(2), cellH: CELL_H,
      colors: readColors(el), sprites: new Map(),
      phase: new Uint8Array(1),
      dirty: true, drawn: false, visible: false,
      docTop: 0, cssH: 0,
      step: 0,
      flipWithin: new Float32Array(0), dustWithin: new Float32Array(0), levelWithin: new Float32Array(0),
      solid: new Uint8Array(0), charIdx: new Uint8Array(0), state: new Int16Array(0),
      art: kind === "hero" ? (section?.querySelector<HTMLElement>("[data-ascii-art]") ?? null) : null,
      cue: kind === "hero" ? (section?.querySelector<HTMLElement>("[data-ascii-cue]") ?? null) : null,
      back: null, touch: null, lastRegion: null,
      word: kind === "hero" ? (el.dataset.shape ?? "") : "", mask: null,
      onCharged: null,
    });
  });

  let raf = 0;
  let timer = 0;
  /** Runs a frame now, replacing a slower tick that was waiting */
  const wake = () => {
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
    if (!raf) raf = requestAnimationFrame(frame);
  };
  const markDirty = () => {
    surfaces.forEach((s) => (s.dirty = true));
    wake();
  };
  const remeasure = () => surfaces.forEach((s) => {
    if (!s.dirty) s.docTop = s.el.getBoundingClientRect().top + window.scrollY;
  });
  const surfaceOf = (el: Element) => surfaces.find((x) => x.el === el);

  // Only the canvas that changed size is measured and drawn again
  const resizeObserver = new ResizeObserver((entries) => {
    entries.forEach((entry) => {
      const s = surfaceOf(entry.target);
      if (s) s.dirty = true;
    });
    wake();
  });
  const pageObserver = new ResizeObserver(remeasure);
  const visibilityObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const s = surfaceOf(entry.target);
        if (s) s.visible = entry.isIntersecting;
      });
      wake();
    },
    { rootMargin: "400px" },
  );
  surfaces.forEach((s) => {
    resizeObserver.observe(s.el);
    visibilityObserver.observe(s.el);
  });
  pageObserver.observe(document.body);
  scheme.addEventListener("change", markDirty);
  motion.addEventListener("change", markDirty);
  document.fonts?.ready.then(markDirty);
  // Seams follow the scroll position, so a scroll is the only thing that has to wake them
  window.addEventListener("scroll", wake, { passive: true });

  const unbind = surfaces
    .filter((s) => s.kind === "hero" && !motion.matches)
    .map((s) => bindTouch(s, wake));

  const start = performance.now();
  let lastTick = 0;
  let lastFrame = start;

  /**
   * Draws what has changed, then asks for the next frame only when something is
   * moving: every frame while the hero reacts or reveals itself, a slow tick while
   * a sphere turns or a seam stirs in view, and nothing at all otherwise. Scrolling,
   * resizing, visibility and pointer input wake it again.
   */
  function frame(now: number) {
    raf = 0;
    let busyNext = false;
    let tickNext = false;
    const still = motion.matches;
    const tick = now - lastTick >= (still ? 1000 : TICK_MS);
    if (tick) lastTick = now;
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    const reveal = still ? 1 : Math.min(1, (now - start) / 1600);
    const vh = window.innerHeight;
    const scrollY = window.scrollY;

    surfaces.forEach((s) => {
      if (s.dirty) resize(s);
      if (!s.visible && s.drawn) return;
      if (s.kind === "seam") {
        const top = s.docTop - scrollY;
        const p = Math.min(1, Math.max(0, (vh - top) / (vh + s.cssH)));
        const step = still ? 0 : Math.round((0.5 - p) * 0.26 * seamRows(s) * 2);
        if (!s.drawn) {
          s.step = step;
          updateSeam(s);
        } else if (step !== s.step) {
          s.step = step;
          updateSeam(s);
        } else if (tick && !still && p > 0 && p < 1) {
          stirSeam(s);
        }
        if (!still && p > 0 && p < 1) tickNext = true;
      } else if (s.kind === "field") {
        if (!s.drawn) {
          if (s.page) paintField(s, s.ctx, s.colors.pageBg, s.colors.pageFg, PAGE_FIELD_ALPHA);
          else paintField(s, s.ctx, s.colors.bandBg, s.colors.bandFg, 0.085, true);
        }
      } else {
        if (!s.drawn) {
          s.back = document.createElement("canvas");
          s.back.width = s.w;
          s.back.height = s.h;
          paintField(s, s.back.getContext("2d")!, s.colors.pageBg, s.colors.pageFg, PAGE_FIELD_ALPHA);
          s.ctx.drawImage(s.back, 0, 0);
        }
        if (s.touch) {
          stepTouch(s.touch, dt, now);
          if (s.touch.holding && !s.touch.charged && s.touch.charge >= 1) {
            s.touch.charged = true;
            s.onCharged?.();
          }
        }
        const busy = touchBusy(s.touch) || reveal < 1;
        if (!s.drawn || (!still && (busy || tick))) drawHero(s, now, reveal);
        if (!still && s.visible) {
          if (busy) busyNext = true;
          else tickNext = true;
        }
      }
      s.drawn = true;
    });

    if (surfaces.some((s) => s.dirty) || busyNext) {
      raf = requestAnimationFrame(frame);
    } else if (tickNext) {
      timer = window.setTimeout(() => {
        timer = 0;
        wake();
      }, TICK_MS);
    } else {
      // Nothing moves: the next frame waits for a wake. Reset the clock so the first
      // frame after a long pause does not jump.
      lastFrame = performance.now();
    }
  }
  raf = requestAnimationFrame(frame);

  teardown = () => {
    cancelAnimationFrame(raf);
    window.clearTimeout(timer);
    raf = 0;
    timer = 0;
    window.removeEventListener("scroll", wake);
    motion.removeEventListener("change", markDirty);
    unbind.forEach((fn) => fn());
    resizeObserver.disconnect();
    pageObserver.disconnect();
    visibilityObserver.disconnect();
    scheme.removeEventListener("change", markDirty);
  };
}

/** Stops the canvases before the page is swapped out */
export function stopAsciiField(): void {
  teardown?.();
  teardown = null;
}
