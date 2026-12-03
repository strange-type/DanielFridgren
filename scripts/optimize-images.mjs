/**
 * Creates optimised WebP versions of every bitmap in public/images at a few widths
 * and writes src/data/image-manifest.json so components can build a srcset.
 *
 * The originals stay where they are (and keep being used for social previews).
 *
 * It runs by itself before `pnpm dev` and `pnpm build`, so an image added through
 * Keystatic or by hand is picked up on the next start or deploy. To run it alone:
 *
 *   pnpm images
 *
 * Each source gets a content hash in the manifest. A source whose hash and files are
 * unchanged is skipped, so repeat runs take a second or two.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const imagesDir = path.join(publicDir, "images");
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

/**
 * Reads the manifest from the previous run, or an empty one.
 * @returns {Record<string, any>} Manifest entries by image path
 */
function readPreviousManifest() {
  try {
    return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch {
    return {};
  }
}

const previous = readPreviousManifest();
const manifest = {};
let converted = 0;
let skipped = 0;
let bytesBefore = 0;
let bytesAfter = 0;

for (const file of listImages(imagesDir).sort()) {
  const rel = path.relative(publicDir, file).split(path.sep).join("/");
  const key = `/${rel}`;
  const original = fs.statSync(file).size;
  const hash = crypto
    .createHash("sha1")
    .update(fs.readFileSync(file))
    .digest("hex")
    .slice(0, 12);
  bytesBefore += original;

  const before = previous[key];
  const unchanged =
    before?.hash === hash &&
    before.variants.every((v) => fs.existsSync(path.join(publicDir, v.url)));
  if (unchanged) {
    manifest[key] = before;
    bytesAfter += before.variants.reduce(
      (sum, v) => sum + fs.statSync(path.join(publicDir, v.url)).size,
      0,
    );
    skipped++;
    continue;
  }

  const meta = await sharp(file).metadata();
  const widths = WIDTHS.filter((w) => w < meta.width);
  if (meta.width <= WIDTHS[WIDTHS.length - 1]) widths.push(meta.width);

  const base = rel.replace(/^images\//, "").replace(/\.[^.]+$/, "");
  const variants = [];
  for (const w of widths) {
    const outFile = path.join(outDir, `${base}-${w}.webp`);
    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    await sharp(file)
      .resize({ width: w, withoutEnlargement: true })
      .webp({ quality: QUALITY, effort: 5, alphaQuality: 100 })
      .toFile(outFile);
    variants.push({ width: w, url: `/images/optimized/${base}-${w}.webp` });
  }

  // If even the largest WebP is bigger than the source, serve the source at that size
  const largest = variants[variants.length - 1];
  const largestFile = path.join(publicDir, largest.url);
  let useOriginal = false;
  if (
    largest.width === meta.width &&
    fs.statSync(largestFile).size > original
  ) {
    fs.rmSync(largestFile);
    variants.pop();
    useOriginal = true;
  }

  bytesAfter += variants.reduce(
    (sum, v) => sum + fs.statSync(path.join(publicDir, v.url)).size,
    0,
  );
  manifest[key] = {
    hash,
    width: meta.width,
    height: meta.height,
    variants,
    ...(useOriginal && { useOriginal }),
  };
  converted++;
}

/**
 * Deletes optimised files that no image refers to any more, for example after an
 * original was removed or renamed.
 * @param {string} dir Directory to scan
 * @param {Set<string>} keep Absolute paths to keep
 * @returns {number} Number of files removed
 */
function removeOrphans(dir, keep) {
  if (!fs.existsSync(dir)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removed += removeOrphans(full, keep);
      if (fs.readdirSync(full).length === 0) fs.rmdirSync(full);
    } else if (!keep.has(full)) {
      fs.rmSync(full);
      removed++;
    }
  }
  return removed;
}

const keep = new Set(
  Object.values(manifest).flatMap((e) =>
    e.variants.map((v) => path.join(publicDir, v.url)),
  ),
);
const orphans = removeOrphans(outDir, keep);

fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n");

const mb = (n) => (n / 1048576).toFixed(1);
console.log(
  `Images: ${Object.keys(manifest).length} (${converted} converted, ${skipped} unchanged, ${orphans} stale files removed). ` +
    `Originals ${mb(bytesBefore)} MB, all optimised sizes together ${mb(bytesAfter)} MB.`,
);
