import { getCollection, type CollectionEntry } from "astro:content";

/**
 * Blog posts, newest first. Drafts are only included in dev, so in production they
 * get no page, no sitemap entry and no link from other pages.
 * @returns Sorted entries from the blog collection
 */
export async function getPosts(): Promise<CollectionEntry<"blog">[]> {
  const posts = await getCollection(
    "blog",
    ({ data }) => import.meta.env.DEV || !data.draft,
  );
  return posts.sort(
    (a, b) => Date.parse(b.data.pubDate) - Date.parse(a.data.pubDate),
  );
}

/**
 * Case studies, newest first.
 * @returns Sorted entries from the work collection
 */
export async function getCases(): Promise<CollectionEntry<"work">[]> {
  return (await getCollection("work")).sort(
    (a, b) => (Date.parse(b.data.date) || 0) - (Date.parse(a.data.date) || 0),
  );
}
