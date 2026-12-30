import path from "node:path";
import type { APIRoute, GetStaticPaths } from "astro";
import sharp from "sharp";
import { getPosts } from "../../utils/content";
import { hasShareImage } from "../../utils/images";

/** Size that Facebook, LinkedIn, Slack and others show link previews in. */
const WIDTH = 1200;
const HEIGHT = 630;

/** One share image per post with a local hero image. */
export const getStaticPaths = (async () => {
  const posts = await getPosts();
  return posts
    .filter((post) => hasShareImage(post.data.heroImage))
    .map((post) => ({
      params: { slug: post.id },
      props: { heroImage: post.data.heroImage, fit: post.data.shareImageFit },
    }));
}) satisfies GetStaticPaths;

/**
 * Crops the hero image around its centre, or with `contain` shows all of it on the
 * colour of its top left pixel.
 */
export const GET: APIRoute = async ({ props }) => {
  const file = path.join(process.cwd(), "public", props.heroImage);
  const source = sharp(file).rotate().toColourspace("srgb");
  const { data } = await source
    .clone()
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const jpeg = await source
    .resize(WIDTH, HEIGHT, {
      fit: props.fit,
      background: { r: data[0], g: data[1], b: data[2] },
    })
    .flatten({ background: "#fff" })
    .jpeg({ quality: 85, mozjpeg: true })
    .toBuffer();
  return new Response(new Uint8Array(jpeg), {
    headers: { "Content-Type": "image/jpeg" },
  });
};
