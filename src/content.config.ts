import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

const toBoolean = z.preprocess((val) => {
    if (typeof val === 'string') {
        const lower = val.toLowerCase();
        if (lower === 'true') return true;
        if (lower === 'false') return false;
    }
    return val;
}, z.boolean());

/** Unquoted dates in frontmatter are parsed by YAML as Date objects; convert back to YYYY-MM-DD. */
const toDateString = (val: unknown) =>
    val instanceof Date ? val.toISOString().slice(0, 10) : val;

const blogCollection = defineCollection({
    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/blog' }),
    schema: z.object({
        title: z.string(),
        description: z.string().optional(),
        /** Shorter text for search results and link previews; falls back to description. */
        shareDescription: z.string().optional(),
        pubDate: z.preprocess(toDateString, z.string()),
        tags: z.array(z.string()).optional(),
        draft: toBoolean.optional(),
        author: z.string().optional(),
        readingTime: z.number().optional(),
        heroImage: z.string().optional(),
        heroImageCaption: z.string().optional(),
        /** How the hero image fills the share image: cropped, or `contain` to show all of it. */
        shareImageFit: z.enum(['cover', 'contain']).default('cover'),
        /** Language the post is written in. */
        lang: z.enum(['en', 'sv']).default('en'),
    }),
});

const workCollection = defineCollection({
    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/work' }),
    schema: z.object({
        title: z.string(),
        slug: z.string().optional(),
        date: z.string(),
        type: z.string().optional(),
        client: z.string().optional(),
        description: z.string().optional(),
        heroImage: z.string().optional(),
        ogImage: z.string().optional(),
        secondaryImage: z.string().optional(),
        tags: z.array(z.string()).optional(),
        seoKeywords: z.array(z.string()).optional(),
        playbackId: z.string().optional(),
        playbackAccent: z.string().optional(),
        thumbnailTime: z.number().optional(),
        playbackSound: z.boolean().optional(),
    }),
});

export const collections = {
    blog: blogCollection,
    work: workCollection,
};
