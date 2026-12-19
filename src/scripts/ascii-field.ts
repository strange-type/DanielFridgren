/**
 * Glyph canvases: the seams between page and band sections, the still text
 * field behind a band, and the slowly turning sphere behind the hero heading.
 *
 * Every canvas is marked with data-ascii:
 * - "seam": a boundary between the page colour and the band colour. It is drawn
 *   once from layered noise and only shifts a few rows as the page scrolls. Add
 *   data-flip to put the band on top (a seam out of a band).
 * - "field": rows of dim text that never move.
 * - "hero": the same field in the page colours, with a sphere drawn into the
 *   element marked data-ascii-art in the same section.
 *
 * A few random cells re-roll about eight times a second. With reduced motion
 * everything is drawn once and stays still. Colours come from the custom
 * properties --page-bg, --page-fg, --band-bg and --band-fg.
 */

const PHRASE =
  "DESIGN THE WHOLE · NOT JUST THE SCREEN · SERVICE DESIGN · USER RESEARCH · PROTOTYPING · DIGITAL CARE · CONNECTED DEVICES · SYSTEMS THINKING · ";
const ATLAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/+*#@";
const CELL_H = 14;
const FONT_SIZE = 10.4;
const FONT = `500 ${FONT_SIZE}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
const TICK_MS = 120;
/** Frequency and amplitude (share of the height) of the noise layers that shape a seam */
const OCTAVES: [number, number][] = [
  [0.045, 0.07],
  [0.12, 0.04],
  [0.33, 0.02],
];

/** Colours read from CSS for one canvas */
interface Palette {
  pageBg: string;
  pageFg: string;
  bandBg: string;
  bandFg: string;
  accent: string;
}

/** State for one canvas */
interface Surface {
  el: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  kind: "seam" | "field" | "hero";
  flip: boolean;
  w: number;
  h: number;
  cols: number;
  rows: number;
  cellW: number;
  phase: Uint8Array;
  step: number;
  colors: Palette;
  dirty: boolean;
  drawn: boolean;
  visible: boolean;
  art: HTMLElement | null;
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

/** Sizes the backing store to the element and works out the grid */
function resize(s: Surface): void {
  const rect = s.el.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  s.w = rect.width;
  s.h = rect.height;
  s.el.width = Math.max(1, Math.round(rect.width * dpr));
  s.el.height = Math.max(1, Math.round(rect.height * dpr));
  s.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  s.ctx.font = FONT;
  s.ctx.textAlign = "center";
  s.ctx.textBaseline = "middle";
  s.cellW = s.ctx.measureText("M").width + 1.4;
  s.cols = Math.max(1, Math.ceil(s.w / s.cellW));
  s.rows = Math.max(1, Math.ceil(s.h / CELL_H));
  s.phase = new Uint8Array(s.cols * s.rows);
  s.colors = readColors(s.el);
  s.dirty = false;
  s.drawn = false;
}

/** Row (fractional) where a seam crosses the given column */
function edge(s: Surface, c: number): number {
  let v = s.rows / 2 + s.step;
  OCTAVES.forEach(([f, a], i) => {
    v += (noise1(c * f + 0.045 * s.step * i, 10 + i) - 0.5) * 2 * a * s.rows;
  });
  return Math.min(Math.max(v, 0.14 * s.rows), 0.86 * s.rows);
}

/** Draws a seam: cells near the boundary flip colour, and loose glyphs scatter on both sides */
function drawSeam(s: Surface): void {
  const { ctx, cols, rows, cellW, colors } = s;
  const len = PHRASE.length;
  ctx.globalAlpha = 1;
  ctx.fillStyle = colors.pageBg;
  ctx.fillRect(0, 0, s.w, s.h);
  for (let c = 0; c < cols; c++) {
    const b = edge(s, c);
    const x = c * cellW;
    const cx = x + cellW / 2;
    for (let r = 0; r < rows; r++) {
      const ph = s.phase[r * cols + c];
      const y = r * CELL_H;
      const ty = y + CELL_H * 0.56;
      const top = r + 0.5 < b;
      const band = s.flip ? top : !top;
      const d = Math.abs(r + 0.5 - b);
      const fade = Math.min(1, Math.min(r, rows - 1 - r) / (0.14 * rows));
      const sv = 0.86 * noise2(0.09 * c, 0.8 * r, 3) + 0.14 * hash(c, r, 4 + ph);
      const flipWithin = 1 - sv < 0.4 * fade ? -0.085 * rows * Math.log((1 - sv) / (0.4 * fade)) : -1;
      const ch = PHRASE[(c + Math.floor(hash(r, 0, 5) * len) + 7 * ph) % len];
      ctx.globalAlpha = 1;
      if (d < flipWithin) {
        const hot = hash(c, r, 11 + ph) > 0.97;
        ctx.fillStyle = hot ? colors.accent : band ? colors.pageBg : colors.bandBg;
        ctx.fillRect(x, y, cellW + 0.5, CELL_H);
        if (ch !== " " && hash(c, r, 8) < 0.82) {
          ctx.fillStyle = hot ? colors.bandBg : band ? colors.bandBg : colors.pageBg;
          ctx.fillText(ch, cx, ty);
        }
        continue;
      }
      if (band) {
        ctx.fillStyle = colors.bandBg;
        ctx.fillRect(x, y, cellW + 0.5, CELL_H);
      }
      if (ch === " ") continue;
      const o = 0.8 * noise2(0.2 * c, r, 6) + 0.2 * hash(c, r, 7 + ph);
      const dustWithin = o < 0.62 * fade ? -0.1 * rows * Math.log(o / (0.62 * fade)) : -1;
      if (d < dustWithin) {
        let level = 0;
        while (level < 4 && d < -0.1 * rows * Math.log(((level + 0.5) / 4) ** 1.43)) level++;
        ctx.globalAlpha = 0.28 + (level / 4) * 0.72;
        ctx.fillStyle = band ? colors.bandFg : colors.pageFg;
        ctx.fillText(ch, cx, ty);
      } else if (band) {
        ctx.globalAlpha = 0.07;
        ctx.fillStyle = colors.bandFg;
        ctx.fillText(ch, cx, ty);
      }
    }
  }
  ctx.globalAlpha = 1;
}

/** Brightness of the sphere at a point inside its unit circle, or 0 outside it */
function sphere(nx: number, ny: number, t: number): number {
  const q = nx * nx + ny * ny;
  if (q >= 1) return 0;
  const nz = Math.sqrt(1 - q);
  const light = Math.max(0, -0.45 * nx - 0.55 * ny + 0.7 * nz);
  const lon = Math.atan2(nx, nz) + t * 0.12;
  const lat = Math.asin(ny);
  const grid = Math.abs(Math.sin(lon * 5)) > 0.94 || Math.abs(Math.sin(lat * 6)) > 0.93 ? 1 : 0;
  return Math.min(1, 0.1 + 0.6 * light + 0.4 * grid * (0.35 + 0.65 * light));
}

/** Draws a still text field; the hero version adds the sphere */
function drawField(s: Surface, t: number, reveal: number): void {
  const { ctx, cols, rows, cellW, colors } = s;
  const hero = s.kind === "hero";
  const bg = hero ? colors.pageBg : colors.bandBg;
  const fg = hero ? colors.pageFg : colors.bandFg;
  const base = hero ? 0.055 : 0.085;
  const peak = hero ? 0.6 : 0.92;
  const len = PHRASE.length;
  ctx.globalAlpha = 1;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s.w, s.h);

  let box: { x: number; y: number; w: number; h: number } | null = null;
  if (hero && s.art) {
    const cr = s.el.getBoundingClientRect();
    const ar = s.art.getBoundingClientRect();
    box = { x: ar.left - cr.left, y: ar.top - cr.top, w: ar.width, h: ar.height };
  }
  const cx = box ? box.x + box.w / 2 : 0;
  const cy = box ? box.y + box.h / 2 : 0;
  const radius = box ? Math.min(box.w, box.h) * 0.46 : 1;

  ctx.fillStyle = fg;
  for (let r = 0; r < rows; r++) {
    const y = r * CELL_H + CELL_H * 0.56;
    const offset = Math.floor(hash(r, 0, 5) * len);
    for (let c = 0; c < cols; c++) {
      const x = c * cellW + cellW / 2;
      const ph = s.phase[r * cols + c];
      let ch = PHRASE[(c + offset) % len];
      let a = base;
      const b = box && x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.h
        ? sphere((x - cx) / radius, (y - cy) / radius, t)
        : 0;
      if (box && b > 0.02) {
        const shown = Math.min(1, Math.max(0, reveal * 1.4 - hash(c, r, 1) * 0.4 - ((y - box.y) / box.h) * 0.6));
        a = base + (peak - base) * b * shown;
        if (ph && hash(c, r, ph) > 0.55) ch = ATLAS[Math.floor(hash(c, r, ph + 2) * ATLAS.length)];
        if (shown === 1 && hash(c, r, 12 + ph) > 0.996) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = colors.accent;
          ctx.fillRect(c * cellW, r * CELL_H, cellW + 0.5, CELL_H);
          ctx.fillStyle = bg;
          ctx.fillText(ch === " " ? "#" : ch, x, y);
          ctx.fillStyle = fg;
          continue;
        }
        if (ch === " " && b > 0.5) ch = "·";
      }
      if (ch === " ") continue;
      ctx.globalAlpha = a;
      ctx.fillText(ch, x, y);
    }
  }
  ctx.globalAlpha = 1;

  if (box) {
    for (let k = 0; k < 12; k++) {
      const c = Math.floor((box.x + Math.random() * box.w) / cellW);
      const r = Math.floor((box.y + Math.random() * box.h) / CELL_H);
      if (c >= 0 && c < cols && r >= 0 && r < rows) s.phase[r * cols + c] = (s.phase[r * cols + c] + 1) % 251;
    }
  }
}

/** Re-rolls twelve cells near a seam's boundary */
function stirSeam(s: Surface): void {
  for (let k = 0; k < 12; k++) {
    const c = Math.floor(Math.random() * s.cols);
    const r = Math.round(edge(s, c) + (Math.random() - 0.5) * s.rows * 0.4);
    if (r >= 0 && r < s.rows) s.phase[r * s.cols + c] = (s.phase[r * s.cols + c] + 1) % 251;
  }
}

let teardown: (() => void) | null = null;

/** Starts every glyph canvas on the page. Safe to call again after a page swap. */
export function initAsciiField(): void {
  teardown?.();
  teardown = null;

  const els = Array.from(document.querySelectorAll<HTMLCanvasElement>("canvas[data-ascii]"));
  if (!els.length) return;

  const surfaces: Surface[] = [];
  els.forEach((el) => {
    const ctx = el.getContext("2d");
    if (!ctx) return;
    const kind = (el.dataset.ascii as Surface["kind"]) || "field";
    surfaces.push({
      el,
      ctx,
      kind,
      flip: el.hasAttribute("data-flip"),
      w: 0,
      h: 0,
      cols: 1,
      rows: 1,
      cellW: 7.7,
      phase: new Uint8Array(1),
      step: 0,
      colors: readColors(el),
      dirty: true,
      drawn: false,
      visible: false,
      art: kind === "hero" ? (el.closest("section")?.querySelector<HTMLElement>("[data-ascii-art]") ?? null) : null,
    });
  });

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");
  const markDirty = () => surfaces.forEach((s) => (s.dirty = true));

  const resizeObserver = new ResizeObserver(markDirty);
  const visibilityObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const s = surfaces.find((x) => x.el === entry.target);
        if (s) s.visible = entry.isIntersecting;
      });
    },
    { rootMargin: "200px" },
  );
  surfaces.forEach((s) => {
    resizeObserver.observe(s.el);
    visibilityObserver.observe(s.el);
  });
  scheme.addEventListener("change", markDirty);
  document.fonts?.ready.then(markDirty);

  const start = performance.now();
  let lastTick = 0;
  let raf = 0;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const still = motion.matches;
    const tick = now - lastTick >= (still ? 1000 : TICK_MS);
    if (tick) lastTick = now;
    const t = still ? 6 : (now - start) / 1000;
    const reveal = still ? 1 : Math.min(1, t / 1.6);
    const vh = window.innerHeight;

    surfaces.forEach((s) => {
      if (s.dirty) resize(s);
      if (!s.visible && s.drawn) return;
      if (s.kind === "seam") {
        const rect = s.el.getBoundingClientRect();
        const p = Math.min(1, Math.max(0, (vh - rect.top) / (vh + rect.height)));
        const step = still ? 0 : Math.round((0.5 - p) * 0.26 * s.rows * 2);
        if (s.drawn && !tick && step === s.step) return;
        s.step = step;
        if (tick && !still && s.drawn) stirSeam(s);
        drawSeam(s);
      } else if (s.kind === "field") {
        if (s.drawn) return;
        drawField(s, t, 1);
      } else {
        if (s.drawn && (!tick || still)) return;
        drawField(s, t, reveal);
      }
      s.drawn = true;
    });
  };
  raf = requestAnimationFrame(frame);

  teardown = () => {
    cancelAnimationFrame(raf);
    resizeObserver.disconnect();
    visibilityObserver.disconnect();
    scheme.removeEventListener("change", markDirty);
  };
}

/** Stops the canvases before the page is swapped out */
export function stopAsciiField(): void {
  teardown?.();
  teardown = null;
}
