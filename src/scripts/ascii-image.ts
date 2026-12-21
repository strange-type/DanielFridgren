/**
 * Case study images shown as braille dots until the card is hovered. On touch screens
 * the photo takes over once the card has scrolled past the middle of the
 * screen. The glyphs are worked out from the photo itself once it has loaded.
 *
 * Markup: a figure with data-ascii-image holding an <img> and a <canvas>. Add
 * data-ascii-tap to switch by tapping on touch screens instead of by scrolling.
 * With reduced motion the photo is shown as usual and no glyphs are drawn.
 */

/** CSS pixels per glyph column */
const CELL = 4.5;
const FONT_FAMILY = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
/** Braille dot bits by column and row within a cell (2 x 4 dots) */
const DOTS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

let teardown: (() => void) | null = null;

/** Reads the image's object-position as fractions (0.5 is centred) */
function objectPosition(img: HTMLImageElement): [number, number] {
  const parts = getComputedStyle(img).objectPosition.split(" ");
  const frac = (v: string | undefined) =>
    v && v.endsWith("%") ? parseFloat(v) / 100 : 0.5;
  return [frac(parts[0]), frac(parts[1])];
}

/**
 * Draws the glyph version of a loaded image into the canvas, sized to the figure.
 * Each cell is a braille character, so the photo is read as 2 x 4 dots per cell,
 * dithered on or off.
 */
function draw(
  figure: HTMLElement,
  img: HTMLImageElement,
  canvas: HTMLCanvasElement,
): boolean {
  const rect = figure.getBoundingClientRect();
  if (rect.width < 1 || !img.naturalWidth) return false;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.round(rect.width * dpr);
  const h = Math.round(rect.height * dpr);
  const cols = Math.max(32, Math.round(rect.width / CELL));
  const cellW = w / cols;
  const rows = Math.max(8, Math.round(h / (cellW / 0.6)));
  const cellH = h / rows;
  const dotCols = cols * 2;
  const dotRows = rows * 4;

  const sample = document.createElement("canvas");
  sample.width = dotCols;
  sample.height = dotRows;
  const sctx = sample.getContext("2d", { willReadFrequently: true });
  if (!sctx) return false;
  sctx.imageSmoothingQuality = "high";
  // Cover the figure as the <img> does (object-fit: cover and its object-position),
  // worked out in screen pixels and then mapped onto the dot grid. A cell is taller
  // than it is wide, so mapping the image straight onto the grid would stretch it.
  const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  const [px0, py0] = objectPosition(img);
  const dx = (w - dw) * px0;
  const dy = (h - dh) * py0;
  sctx.drawImage(
    img,
    (dx / w) * dotCols,
    (dy / h) * dotRows,
    (dw / w) * dotCols,
    (dh / h) * dotRows,
  );
  const px = sctx.getImageData(0, 0, dotCols, dotRows).data;

  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  const style = getComputedStyle(canvas);
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  ctx.fillStyle = style.backgroundColor;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = style.color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `500 ${cellH}px ${FONT_FAMILY}`;
  const m = ctx.measureText("M").width || cellH * 0.6;
  ctx.font = `500 ${(cellW / m) * cellH}px ${FONT_FAMILY}`;

  const n = dotCols * dotRows;
  const lums = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    lums[k] =
      (0.2126 * px[k * 4] + 0.7152 * px[k * 4 + 1] + 0.0722 * px[k * 4 + 2]) /
      255;
  }
  const sorted = Float32Array.from(lums).sort();
  const lo = sorted[Math.floor(n * 0.02)];
  const hi = Math.max(lo + 0.05, sorted[Math.floor(n * 0.98)]);

  // Ink is dark on a light page and light on a dark one. On a light page a picture
  // that would come out as mostly ink (a dark slide) is drawn as its negative
  // instead. On a dark page the photos stay positive, which reads better for the
  // portrait.
  const ink = new Float32Array(n);
  let total = 0;
  for (let k = 0; k < n; k++) {
    const lum = Math.min(1, Math.max(0, (lums[k] - lo) / (hi - lo)));
    ink[k] = dark ? lum : 1 - lum;
    total += ink[k];
  }
  const flip = !dark && total / n > 0.55;
  for (let k = 0; k < n; k++) ink[k] = (flip ? 1 - ink[k] : ink[k]) ** 1.2;

  // Floyd–Steinberg: each dot is on or off, and the rounding error goes to its neighbours
  const on = new Uint8Array(n);
  for (let y = 0; y < dotRows; y++) {
    for (let x = 0; x < dotCols; x++) {
      const k = y * dotCols + x;
      const dot = ink[k] > 0.5 ? 1 : 0;
      const err = ink[k] - dot;
      on[k] = dot;
      if (x + 1 < dotCols) ink[k + 1] += (err * 7) / 16;
      if (y + 1 < dotRows) {
        if (x > 0) ink[k + dotCols - 1] += (err * 3) / 16;
        ink[k + dotCols] += (err * 5) / 16;
        if (x + 1 < dotCols) ink[k + dotCols + 1] += err / 16;
      }
    }
  }

  ctx.globalAlpha = 0.9;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let bits = 0;
      for (let dyy = 0; dyy < 4; dyy++) {
        for (let dxx = 0; dxx < 2; dxx++) {
          if (on[(r * 4 + dyy) * dotCols + c * 2 + dxx]) bits |= DOTS[dyy][dxx];
        }
      }
      if (bits)
        ctx.fillText(
          String.fromCharCode(0x2800 + bits),
          (c + 0.5) * cellW,
          (r + 0.5) * cellH,
        );
    }
  }
  ctx.globalAlpha = 1;
  return true;
}

/** Sets up every glyph image on the page. Safe to call again after a page swap. */
export function initAsciiImages(): void {
  teardown?.();
  teardown = null;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const figures = Array.from(
    document.querySelectorAll<HTMLElement>("[data-ascii-image]"),
  );
  if (!figures.length) return;
  const touch = window.matchMedia("(hover: none)").matches;
  const ac = new AbortController();
  const observers: (IntersectionObserver | ResizeObserver)[] = [];

  figures.forEach((figure) => {
    const img = figure.querySelector("img");
    const canvas = figure.querySelector("canvas");
    if (!img || !canvas) return;
    let width = 0;
    const render = () => {
      const now = Math.round(figure.getBoundingClientRect().width);
      if (now === width || !img.complete) return;
      if (draw(figure, img, canvas)) {
        width = now;
        figure.classList.add("is-ascii");
        requestAnimationFrame(() =>
          requestAnimationFrame(() => figure.classList.add("ascii-anim")),
        );
      }
    };
    if (img.complete) render();
    img.addEventListener("load", render, { signal: ac.signal });
    const failed = () => figure.classList.add("ascii-failed");
    if (img.complete && !img.naturalWidth) failed();
    img.addEventListener("error", failed, { signal: ac.signal });
    const resize = new ResizeObserver(render);
    resize.observe(figure);
    observers.push(resize);
  });

  if (touch) {
    // A figure with data-ascii-tap shows its photo when tapped instead, and the glyphs on the next tap
    figures
      .filter((f) => f.hasAttribute("data-ascii-tap"))
      .forEach((f) =>
        f.addEventListener("click", () => f.classList.toggle("is-active"), {
          signal: ac.signal,
        }),
      );
    // On touch a figure shows its photo once its top passes a line across the screen.
    // The line is the middle, or near the top for a figure already above the middle on load,
    // so that one too waits for a scroll.
    const toggle = (entries: IntersectionObserverEntry[]) => {
      entries.forEach((e) => {
        const past =
          !!e.rootBounds && e.boundingClientRect.top <= e.rootBounds.top;
        (e.target as HTMLElement).classList.toggle("is-active", past);
      });
    };
    const middle = new IntersectionObserver(toggle, {
      rootMargin: "-50% 0px -50% 0px",
    });
    const high = new IntersectionObserver(toggle, {
      rootMargin: "-12% 0px -88% 0px",
    });
    figures
      .filter((f) => !f.hasAttribute("data-ascii-tap"))
      .forEach((f) => {
        const top = f.getBoundingClientRect().top;
        (top > 0 && top < window.innerHeight / 2 ? high : middle).observe(f);
      });
    observers.push(middle, high);
  }

  window
    .matchMedia("(prefers-color-scheme: dark)")
    .addEventListener("change", () => initAsciiImages(), { signal: ac.signal });

  teardown = () => {
    ac.abort();
    observers.forEach((o) => o.disconnect());
  };
}
