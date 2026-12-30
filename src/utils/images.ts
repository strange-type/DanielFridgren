import manifest from "../data/image-manifest.json";

/** Attributes for an `<img>` that picks the best optimised size for the screen. */
export interface ResponsiveImage {
  src: string;
  srcset?: string;
  sizes?: string;
  width?: number;
  height?: number;
}

type Entry = {
  width: number;
  height: number;
  variants: { width: number; url: string }[];
  /** The WebP at full size was larger than the source, so the source is the widest option */
  useOriginal?: boolean;
};

/**
 * Builds src, srcset, sizes and dimensions for an image under /images.
 * The WebP sizes come from the manifest that scripts/optimize-images.mjs writes. If the
 * WebP at full size would have been larger than the source, the source is used as the
 * widest option. Unknown paths, such as external URLs, are returned unchanged.
 * @param src Path of the original image, for example "/images/baxter.png"
 * @param sizes How wide the image is drawn, as a `sizes` attribute
 * @returns Attributes to spread on an `<img>`
 */
export function responsiveImage(src: string, sizes = "100vw"): ResponsiveImage {
  const entry = (manifest as Record<string, Entry>)[src];
  if (!entry || entry.variants.length === 0) return { src };

  const candidates = entry.variants.map((v) => ({
    width: v.width,
    url: v.url,
  }));
  if (entry.useOriginal) candidates.push({ width: entry.width, url: src });

  const widest = candidates[candidates.length - 1];
  const fallback = candidates.find((c) => c.width >= 1024) ?? widest;
  return {
    src: fallback.url,
    srcset: candidates.map((c) => `${c.url} ${c.width}w`).join(", "),
    sizes,
    width: entry.width,
    height: entry.height,
  };
}

/**
 * Tells whether a post gets a share image of its own at /og/<slug>.jpg, which is made
 * at build time from the hero image in public/.
 * @param heroImage Path or URL of the post's hero image
 * @returns True for a local image
 */
export function hasShareImage(heroImage?: string): boolean {
  return heroImage?.startsWith("/") ?? false;
}
