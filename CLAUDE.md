# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a personal website built with Astro, TypeScript, and MDX. The site features a blog and a work/case studies portfolio. It's a static site deployed on Netlify, with two Netlify Functions for the sound piece Music by Airplanes.

**Tech Stack**: Astro 7, TypeScript (strict mode), MDX
**Package Manager**: pnpm 10.28.1+
**Site URL**: https://fridgren.se

## Development Commands

```bash
# Development
pnpm install          # Install dependencies
pnpm dev              # Optimise images, then start dev server at http://localhost:4321
pnpm images           # Optimise images only (see docs/bilder.md)
pnpm build            # Optimise images, build for production, submit URLs to IndexNow
pnpm check            # Type check, also run in CI before the build
pnpm preview          # Preview production build

# Direct Astro access
pnpm astro [command]  # Run Astro CLI commands directly
```

Note: `pnpm build` runs three steps: (1) `scripts/optimize-images.mjs`, (2) `astro build`, and (3) `node scripts/submit-indexnow.js` which submits sitemap URLs to IndexNow API for search engine indexing.

## Architecture

### Content Collections

The site uses Astro's content collections system defined in `src/content.config.ts`:

- **blog** collection: Blog posts in `src/content/blog/`
  - Schema includes: title, description, shareDescription (optional, shorter text for search results and link previews), pubDate, tags, draft, author, readingTime, heroImage, heroImageCaption, shareImageFit (`contain` shows the whole hero image in link previews instead of cropping it), lang (`sv` for posts in Swedish, default `en`)
  - Draft posts are supported via `draft: true` frontmatter

- **work** collection: Portfolio/case studies in `src/content/work/`
  - Schema includes: title, slug, date, type, client, description, heroImage, ogImage, secondaryImage, tags, seoKeywords
  - Video support via Mux: playbackId, playbackAccent, thumbnailTime, playbackSound (false for a silent film)

Both collections use MDX format and have frontmatter validation via Zod schemas.

### Page Structure

- `src/pages/`: Routes and pages (.astro files)
  - `index.astro`: Homepage
  - `about.astro`: About page
  - `colophon.astro`: Site details/credits
  - `blog/[slug].astro`: Dynamic blog post pages
  - `blog/index.astro`: Blog listing
  - `work/[slug].astro`: Dynamic case study pages
  - `work/index.astro`: Work listing
  - `og/[slug].jpg.ts`: Share image (1200 × 630) for each blog post, made from its hero image at build time
  - `rss.xml.ts`: RSS feed generation
  - `404.astro`: Custom 404 page

### Layouts

Core layout files in `src/layouts/`:
- `Layout.astro`: Base layout with SEO, global styles, analytics
- `BlogPost.astro`: Blog post layout with frontmatter display
- `CaseLayout.astro`: Case study/work layout

### Contact

There is no contact page or form. `ContactSection.astro` closes the homepage, About and other pages with the email address, and `/contact/` redirects to `/about/#contact` in `netlify.toml`.

### Editing content

Blog posts and case studies are plain files in `src/content/`. `main` is protected by the ruleset "Protect Main" (pull request and passing Build check required), so every edit goes through a branch and a PR, including edits made in the GitHub web editor or the mobile app. New posts start as `draft: true`. Keystatic was removed; all pages are static.

### Music by Airplanes

Sound piece at `/music-by-airplanes/`, with an unlisted (`noindex`) sound studio at `/music-by-airplanes/studio/`. The code is in `src/scripts/airplanes-*.ts`, `src/scripts/music-by-airplanes.ts` and `src/components/airplanes/`. Two functions in `netlify/functions/` serve it:

- `planes.mts` (`/api/planes`): live positions from adsb.lol. The CDN cache keeps the requests within the daily quota, so do not shorten it. `ADSB_API_KEY` is optional and raises the quota.
- `route.mts` (`/api/route/:callsign`): the airports of a flight.

`pnpm dev` does not run the functions, so the piece falls back to simulated planes there.

The page installs as an app of its own: `Layout` gets `app="/music-by-airplanes"`, which points to the manifest and icons in `public/music-by-airplanes/` (the PNGs are rendered from `icon.svg`). Opened from the home screen, `<html>` gets the class `airplanes-app`, which hides the menu and footer and lets the map fill the screen.

### Integrations

Configured in `astro.config.mjs`:
- `@astrojs/sitemap`: Automatic sitemap generation (used by IndexNow script)
- `astro-robots`: robots.txt generation
- `astro-icon`: Icon system using Iconify (@iconify-json/mdi)

### Key Dependencies

- **Video**: `@mux/mux-player` for video playback. Film cards (`FilmCard.astro`, on the homepage and in case studies) loop with the much smaller `@mux/mux-background-video` and load `@mux/mux-player` only when they are opened with sound
- **Animations**: `gsap@^3.13.0` (local npm package, not CDN) for animations with ScrollTrigger plugin
- **SEO**: SEO component at `src/components/seo.astro`

### TypeScript Configuration

- Extends `astro/tsconfigs/strict` (strict type checking)
- Excludes `dist` and `node_modules`

### Build & Deployment

- **Deployment**: Netlify (configured via `netlify.toml`)
- **Build command**: `pnpm build` (includes IndexNow submission)
- **Redirects**: All www → non-www, all http → https (configured in netlify.toml)

### IndexNow Integration

Post-build script `scripts/submit-indexnow.js`:
- Reads the sitemaps generated in `dist/`, and skips Netlify previews (`CONTEXT` other than `production`)
- Parses all sitemap URLs and extracts page URLs
- Submits URLs to IndexNow API for fast search engine indexing
- Requires `INDEXNOW_KEY` environment variable
- Key must be placed in `public/{INDEXNOW_KEY}.txt` for verification

### Styling

The site uses **custom CSS with design tokens** (CSS custom properties), not Tailwind CSS or other utility-first frameworks.

- **Global styles**: `src/global.css` (~1,150 lines, 24KB)
  - CSS reset
  - Design tokens (spacing, colors, typography, etc.)
  - Base element styles
  - Utility classes (`.prose`, `.text`, `.button`, etc.)
  - Component styles (some component-specific styles exist here but should ideally be scoped)
- **Component-scoped styles**: Individual `.astro` files can include `<style>` blocks for component-specific CSS
- **Spacing system**: T-shirt sizing convention (`--space-3xs` through `--space-xxl`, plus `--space-128` for larger gaps). Note: Previously had duplicate numeric tokens (`--space-4` through `--space-64`) which have been consolidated.
- **Font weights**: only 400 (regular), 500 (medium) and 400 italic are loaded. Requests for 300 or 200 fall back to 400 because there is no Light file, and 600+ would be faux bold, which `font-synthesis: none` on `body` prevents. Minimal italic usage across the site.
- **Font files**: TT Norms Pro Compact (Regular, Medium, Italic) for body text, licensed. Instrument Serif (Regular, Italic, SIL OFL, licence in `public/fonts/InstrumentSerif/OFL.txt`) for h1, `.display` and `.title-display` via `--font-heading`. Instrument Serif has a single weight (400); do not set other weights on headings.
- **Dark mode**: Automatic via `prefers-color-scheme` media query
- **Animations**: GSAP with ScrollTrigger - elements with `.fadeup-st` class start hidden (`opacity: 0`) and animate in on scroll

### Images

- Put originals in `public/images/`. `pnpm dev` and `pnpm build` run `scripts/optimize-images.mjs` first, and `pnpm images` runs it alone. It writes WebP versions at several widths to `public/images/optimized/` and the list `src/data/image-manifest.json`, skips unchanged images by content hash and removes variants whose original is gone. Commit the originals, the optimised folder and the manifest. Full routine in `docs/bilder.md` (Swedish).
- Render images with `responsiveImage(src, sizes)` from `src/utils/images.ts` (spread it on an `<img>`), which builds `srcset`, `sizes` and dimensions. Frontmatter keeps the original path (case studies also use it for social previews). Images written directly in markdown point at an optimized file by hand.
- Blog hero images placed in `public/images/blog-images` are optimised at the next build, so no manual step is needed.

## Code Style

- Prefer writing clear code and use inline comments sparingly
- **TypeScript strict mode** for all code
- **Prefer functional patterns** over class-based components
- **Small, focused components** with single responsibility
- **Use .astro extension** for Astro components
- **Keep changes minimal** - avoid over-engineering this small personal site
- **Maintain consistency** with existing patterns
- **Formatted with Prettier** (prettier-plugin-astro configured)
- For TypeScript/JavaScript/CSS: Document all methods, types and interfaces with JSDoc comments

## Important Patterns

1. **Content authoring**: All blog posts and case studies use MDX format with validated frontmatter schemas
2. **Dynamic routes**: Use `[slug].astro` pattern for blog and work pages
3. **SEO**: Use the `src/components/seo.astro` component consistently across pages
4. **Icons**: Use astro-icon with the Iconify set mdi
