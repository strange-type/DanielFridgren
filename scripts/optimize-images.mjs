/**
 * Creates optimised WebP versions of every bitmap in public/images at a few widths
 * and writes src/data/image-manifest.json so components can build a srcset.
 *
 * The originals stay where they are (and keep being used for social previews).
 * Run it after adding or replacing an image:
 *
 *   node scripts/optimize-images.mjs
 *
 * Existing outputs that are newer than their source are skipped.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const imagesDir = path.join(root, "public", "images");
const outDir = path.join(imagesDir, "optimized");
const manifestPath = path.join(root, "src", "data", "image-manifest.json");

/** Widths to generate; larger than the source are skipped and the source width is added instead. */
const WIDTHS = [640, 1024, 1536, 2048];
const QUALITY = 85;
const SKIP = new Set(["og-image.png"]);
const SKIP_DIRS = new Set(["optimized", "favicon"]);

/**
 * Lists every png and jpg below a directory, skipping the output and favicon folders.
 * @param {string} dir Directory to scan
 * @returns {string[]} Absolute file paths
 */
function listImages(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory())
      return SKIP_DIRS.has(entry.name) ? [] : listImages(full);
    if (SKIP.has(entry.name)) return [];
    return /\.(png|jpe?g)$/i.test(entry.name) ? [full] : [];
  });
}

const manifest = {};
let written = 0;
let bytesBefore = 0;
let bytesAfter = 0;

for (const file of listImages(imagesDir).sort()) {
  const rel = path
    .relative(path.join(root, "public"), file)
    .split(path.sep)
    .join("/");
  const meta = await sharp(file).metadata();
  const widths = WIDTHS.filter((w) => w < meta.width);
  if (meta.width <= WIDTHS[WIDTHS.length - 1]) widths.push(meta.width);

  const base = rel.replace(/^images\//, "").replace(/\.[^.]+$/, "");
  const variants = [];
  for (const w of widths) {
    const outFile = path.join(outDir, `${base}-${w}.webp`);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    const fresh =
      fs.existsSync(outFile) &&
      fs.statSync(outFile).mtimeMs > fs.statSync(file).mtimeMs;
    if (!fresh) {
      await sharp(file)
        .resize({ width: w, withoutEnlargement: true })
        .webp({ quality: QUALITY, effort: 5, alphaQuality: 100 })
        .toFile(outFile);
      written++;
    }
    bytesAfter += fs.statSync(outFile).size;
    variants.push({ width: w, url: `/images/optimized/${base}-${w}.webp` });
  }
  // If even the largest WebP is bigger than the source, serve the source at that size
  const original = fs.statSync(file).size;
  const largest = variants[variants.length - 1];
  const largestFile = path.join(root, "public", largest.url);
  let useOriginal = false;
  if (
    largest.width === meta.width &&
    fs.statSync(largestFile).size > original
  ) {
    bytesAfter -= fs.statSync(largestFile).size;
    fs.rmSync(largestFile);
    variants.pop();
    useOriginal = true;
  }
  bytesBefore += original;
  manifest[`/${rel}`] = {
    width: meta.width,
    height: meta.height,
    variants,
    ...(useOriginal && { useOriginal }),
  };
}

fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

const mb = (n) => (n / 1048576).toFixed(1);
console.log(
  `${Object.keys(manifest).length} images, ${written} files written. ` +
    `Originals ${mb(bytesBefore)} MB, all optimised sizes together ${mb(bytesAfter)} MB.`,
);
