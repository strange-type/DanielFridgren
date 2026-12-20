import { SplitText } from "gsap/SplitText";

// Astro replaces the <html> class list on navigation. Carry over the "js" flag
// (hides headings until they are split, so they don't flash) and Lenis' own
// classes (its CSS depends on them until the next scroll event re-adds them).
document.addEventListener("astro:before-swap", (event) => {
  const next = (event as Event & { newDocument: Document }).newDocument
    .documentElement;
  next.classList.add("js");
  document.documentElement.classList.forEach((name) => {
    if (name.startsWith("lenis")) next.classList.add(name);
  });
});

let ctx: ReturnType<typeof window.gsap.context> | null = null;
let initToken = 0;
let refreshCall: ReturnType<typeof window.gsap.delayedCall> | null = null;

/**
 * Lazy images change the page height after load, which leaves ScrollTrigger
 * positions stale. Recalculate (debounced) whenever one of them finishes.
 */
function refreshOnLazyImages(): void {
  const schedule = () => {
    refreshCall?.kill();
    refreshCall = window.gsap.delayedCall(0.2, () =>
      window.ScrollTrigger.refresh(),
    );
  };
  document
    .querySelectorAll<HTMLImageElement>('img[loading="lazy"]')
    .forEach((img) => {
      // Images in a figure with a fixed aspect ratio never change the page height
      const figure = img.closest("[data-reveal-image]");
      if (figure && getComputedStyle(figure).aspectRatio !== "auto") return;
      // `complete` is already true for lazy images that have not started loading
      img.addEventListener("load", schedule, { once: true });
    });
}

/**
 * Returns true when the visitor has asked for reduced motion.
 */
function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Scroll driven reveals:
 * - [data-split]: headline lines slide up out of an overflow mask
 * - [data-reveal-image]: clip-path inset plus scale, scrubbed to scroll
 * Everything is reverted before the next init so page transitions stay clean.
 */
export function initScrollReveal(): void {
  const { gsap } = window;
  gsap.registerPlugin(SplitText);

  const token = ++initToken;
  ctx?.revert();
  ctx = null;

  const root = document.documentElement;
  const splits = gsap.utils.toArray<HTMLElement>("[data-split]");
  const images = gsap.utils.toArray<HTMLElement>("[data-reveal-image]");
  // Scroll runs on its own thread on a phone and the animation a frame behind it, which
  // looks like shaking. A little smoothing hides that. Desktop keeps the direct link.
  const imageScrub = window.matchMedia("(hover: none) and (pointer: coarse)")
    .matches
    ? 0.4
    : true;

  if (prefersReducedMotion()) {
    root.classList.add("reveal-off");
    return;
  }
  root.classList.remove("reveal-off");

  // fonts.ready can resolve before a style that is only used by one heading
  // (the hero's italic) has loaded. Splitting before it arrives makes SplitText
  // split again when it does, and the headline animation starts over.
  const headingFonts = splits.flatMap((el) => {
    const cs = getComputedStyle(el);
    const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const text = el.textContent ?? "";
    // Italic words inside a heading (the hero's "whole") need the italic file too
    return [cs.fontStyle, "italic"].map((style) =>
      document.fonts.load(`${style} ${font}`, text).catch(() => []),
    );
  });

  Promise.all([document.fonts.ready, ...headingFonts]).then(() => {
    // A newer init has started while fonts were loading
    if (token !== initToken) return;
    clearTimeout(
      (window as Window & { __revealFailsafe?: number }).__revealFailsafe,
    );
    ctx = gsap.context(() => {
      splits.forEach((el) => {
        SplitText.create(el, {
          type: "lines",
          mask: "lines",
          autoSplit: true,
          onSplit(self) {
            el.style.visibility = "visible";
            return gsap.from(self.lines, {
              yPercent: 110,
              duration: 1,
              ease: "power4.out",
              stagger: 0.09,
              scrollTrigger: {
                trigger: el,
                start: "top 88%",
                once: true,
              },
            });
          },
        });
      });

      images.forEach((el) => {
        const img = el.querySelector("img");
        gsap.fromTo(
          el,
          { clipPath: "inset(14% 14% 14% 14%)" },
          {
            clipPath: "inset(0% 0% 0% 0%)",
            ease: "none",
            scrollTrigger: {
              trigger: el,
              start: "top 95%",
              end: "top 50%",
              scrub: imageScrub,
            },
          },
        );
        if (img) {
          gsap.fromTo(
            img,
            { scale: 1.15 },
            {
              scale: 1,
              ease: "none",
              scrollTrigger: {
                trigger: el,
                start: "top 95%",
                end: "top 50%",
                scrub: imageScrub,
              },
            },
          );
        }
      });
    });

    window.ScrollTrigger.refresh();
    refreshOnLazyImages();
  });
}
