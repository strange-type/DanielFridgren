# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a personal website built with Astro, TypeScript, and MDX. The site features a blog, work/case studies portfolio, and contact functionality. It's deployed on Netlify with serverless functions.

**Tech Stack**: Astro 7, TypeScript (strict mode), MDX, React components
**Package Manager**: pnpm 10.28.1+
**Site URL**: https://fridgren.se

## Development Commands

```bash
# Development
pnpm install          # Install dependencies
pnpm dev              # Optimise images, then start dev server at http://localhost:4321
pnpm images           # Optimise images only (see docs/bilder.md)
pnpm build            # Optimise images, build for production, submit URLs to IndexNow
pnpm preview          # Preview production build

# Direct Astro access
pnpm astro [command]  # Run Astro CLI commands directly
```

Note: `pnpm build` runs three steps: (1) `scripts/optimize-images.mjs`, (2) `astro build`, and (3) `node scripts/submit-indexnow.js` which submits sitemap URLs to IndexNow API for search engine indexing.

## Architecture

### Content Collections

The site uses Astro's content collections system defined in `src/content/config.ts`:

- **blog** collection: Blog posts in `src/content/blog/`
  - Schema includes: title, description, pubDate, tags, draft, author, readingTime, heroImage, heroImageCaption
  - Draft posts are supported via `draft: true` frontmatter

- **work** collection: Portfolio/case studies in `src/content/work/`
  - Schema includes: title, slug, date, type, client, description, heroImage, ogImage, secondaryImage, tags, seoKeywords
  - Video support via Mux: playbackId, playbackAccent, thumbnailTime, loop, autoplay

Both collections use MDX format and have frontmatter validation via Zod schemas.

### Page Structure

- `src/pages/`: Routes and pages (.astro files)
  - `index.astro`: Homepage
  - `about.astro`: About page
  - `contact.astro`: Contact form page
  - `colophon.astro`: Site details/credits
  - `blog/[slug].astro`: Dynamic blog post pages
  - `blog/index.astro`: Blog listing
  - `work/[slug].astro`: Dynamic case study pages
  - `work/index.astro`: Work listing
  - `rss.xml.ts`: RSS feed generation
  - `404.astro`: Custom 404 page

### Layouts

Core layout files in `src/layouts/`:
- `Layout.astro`: Base layout with SEO, global styles, analytics
- `BlogPost.astro`: Blog post layout with frontmatter display
- `CaseLayout.astro`: Case study/work layout

### Serverless Functions

Netlify functions in `netlify/functions/`:

1. **contact.js**: Contact form handler
   - Uses Resend for email delivery
   - Implements rate limiting (3 submissions per minute per IP)
   - Anti-spam: Cloudflare Turnstile (verified server side), honeypot field + minimum form fill time (3 seconds, required)
   - Validates name (2 to 100 chars), email format, message (10 to 5000 chars); user input is HTML-escaped in the email
   - Environment variables: `RESEND_API_KEY`, `CONTACT_FROM_EMAIL`, `CONTACT_EMAIL`, `TURNSTILE_SECRET_KEY` (server) and `PUBLIC_TURNSTILE_SITE_KEY` (build time, public). Without the secret the captcha check is skipped with a warning; without the site key the widget is not rendered

### Keystatic CMS

Blog posts can be edited at `/keystatic/` (configured in `keystatic.config.ts`, blog collection only).

- **Dev**: local storage, writes straight to `src/content/blog/`
- **Production**: GitHub storage. Each save is a commit to the branch selected in the Keystatic branch picker, which is `main` by default, so saving a published post deploys it as soon as Netlify has built. To review first, create a branch in the picker (prefixed `content/`, set by `branchPrefix`) and open a PR from it. With branch protection requiring PRs on `main`, saves to `main` are blocked and branches become the only route. Access is limited to GitHub users with write access to the repo
- New posts start as `draft: true`
- Posts are `.md` (Markdoc field with `extension: 'md'`), so no MDX/JS can be authored through the UI
- `/keystatic/` and `/api/keystatic/` are server routes (`@astrojs/netlify` adapter), disallowed in robots.txt and excluded from the sitemap; the rest of the site stays static
- `/edit` redirects (302, in `netlify.toml`) to `/keystatic/`. The Keystatic path is hardcoded in its client code and cannot be moved
- `trailingSlash` is `"ignore"` because Keystatic calls its API without a trailing slash
- Environment variables (Netlify, from the Keystatic GitHub App): `KEYSTATIC_GITHUB_CLIENT_ID`, `KEYSTATIC_GITHUB_CLIENT_SECRET`, `KEYSTATIC_SECRET` (random 32+ chars), `PUBLIC_KEYSTATIC_GITHUB_APP_SLUG`

### Integrations

Configured in `astro.config.mjs`:
- `@astrojs/sitemap`: Automatic sitemap generation (used by IndexNow script)
- `astro-robots`: robots.txt generation
- `astro-llms-generate`: LLM-powered content generation
- `astro-icon`: Icon system using Iconify (@iconify-json/heroicons, @iconify-json/mdi)
- `@astrojs/react`: React component support

### Key Dependencies

- **Video**: `@mux/mux-player` for video playback
- **Email**: Resend's HTTP API (plain `fetch`, no SDK dependency) for transactional emails
- **Animations**: `gsap@^3.13.0` (local npm package, not CDN) for animations with ScrollTrigger plugin, `lottie-web` + `astro-integration-lottie` for Lottie animations
- **SEO**: SEO component at `src/components/seo.astro`

### TypeScript Configuration

- Extends `astro/tsconfigs/strict` (strict type checking)
- JSX configured for React: `"jsx": "react-jsx"`, `"jsxImportSource": "react"`
- Types from `@astrojs/react` included
- Excludes `dist` and `node_modules`

### Build & Deployment

- **Deployment**: Netlify (configured via `netlify.toml`)
- **Build command**: `pnpm build` (includes IndexNow submission)
- **Redirects**: All www → non-www, all http → https (configured in netlify.toml)
- **Functions**: Uses esbuild bundler for Netlify functions

### IndexNow Integration

Post-build script `scripts/submit-indexnow.js`:
- Reads generated sitemap from `dist/sitemap-index.xml`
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
- **Spacing system**: T-shirt sizing convention (`--space-3xs` through `--space-xxl`, plus `--space-80/96/128/160` for larger values). Note: Previously had duplicate numeric tokens (`--space-4` through `--space-64`) which have been consolidated.
- **Font weights**: only 400 (regular), 500 (medium) and 400 italic are loaded. Requests for 300 or 200 fall back to 400 because there is no Light file, and 600+ would be faux bold, which `font-synthesis: none` on `body` prevents. Minimal italic usage across the site.
- **Font files**: 6 font files (~1.7MB total) - TT Norms Pro Compact in Normal/Regular/Medium weights + italic variants
- **Dark mode**: Automatic via `prefers-color-scheme` media query
- **Animations**: GSAP with ScrollTrigger - elements with `.fadeup-st` class start hidden (`opacity: 0`) and animate in on scroll

### Images

- Put originals in `public/images/`. `pnpm dev` and `pnpm build` run `scripts/optimize-images.mjs` first, and `pnpm images` runs it alone. It writes WebP versions at several widths to `public/images/optimized/` and the list `src/data/image-manifest.json`, skips unchanged images by content hash and removes variants whose original is gone. Commit the originals, the optimised folder and the manifest. Full routine in `docs/bilder.md` (Swedish).
- Render images with `responsiveImage(src, sizes)` from `src/utils/images.ts` (spread it on an `<img>`), which builds `srcset`, `sizes` and dimensions. Frontmatter keeps the original path (it is also used for social previews). Images written directly in markdown point at an optimized file by hand.
- Blog hero images uploaded through Keystatic land in `public/images/blog-images` and are optimised at the next build, so no manual step is needed.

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
4. **React components**: Supported via @astrojs/react integration when needed
5. **Icons**: Use astro-icon with Iconify icon sets (heroicons and mdi available)
