// @ts-check
import { defineConfig } from "astro/config";
import robots from "astro-robots";
import sitemap from "@astrojs/sitemap";
import icon from "astro-icon";

// astro-robots only types the crawlers it knows about, but writes any name as it is
/** @type {any[]} */
const aiCrawlers = [
  "GPTBot",
  "ClaudeBot",
  "anthropic-ai",
  "Claude-Web",
  "CCBot",
  "Google-Extended",
  "Applebot-Extended",
  "PerplexityBot",
  "Bytespider",
  "Amazonbot",
  "meta-externalagent",
  "cohere-ai",
  "Diffbot",
  "ImagesiftBot",
  "Omgilibot",
];

// https://astro.build/config
export default defineConfig({
  site: "https://fridgren.se",
  trailingSlash: "ignore",
  integrations: [
    robots({
      policy: [
        {
          userAgent: aiCrawlers,
          disallow: "/",
        },
        {
          userAgent: ["*"],
          allow: "/",
        },
      ],
    }),
    sitemap({
      // Unlisted page, also marked noindex. IndexNow reads the sitemap too.
      filter: (page) =>
        !page.startsWith("https://fridgren.se/music-by-airplanes/studio"),
      customPages: [
        "https://fridgren.se/documents/examensarbete-daniel-johansson.pdf",
      ],
    }),
    icon(),
  ],
});
