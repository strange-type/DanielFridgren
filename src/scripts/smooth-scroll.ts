import Lenis from "lenis";

let lenis: Lenis | null = null;
let tickerCallback: ((time: number) => void) | null = null;
let bodyObserver: MutationObserver | null = null;

/**
 * Returns true when the visitor has asked for reduced motion.
 */
function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Starts Lenis once and keeps it alive across Astro page transitions.
 * A single instance is reused on every navigation, because creating a new
 * one per page load stacks ticker callbacks and makes scrolling jump.
 * Touch devices keep native scrolling (Lenis default), and reduced motion
 * disables smooth scroll entirely.
 */
export function initSmoothScroll(): void {
  if (prefersReducedMotion()) {
    destroySmoothScroll();
    return;
  }

  if (lenis) {
    // Same instance after a client-side navigation: reset position and recalc
    lenis.scrollTo(0, { immediate: true, force: true });
    lenis.resize();
    return;
  }

  const { gsap, ScrollTrigger } = window;

  lenis = new Lenis({
    // Share of the remaining distance covered per frame: 0.1 took about 0.5 s to settle, 0.18 about 0.25 s
    lerp: 0.18,
    anchors: { offset: -100 },
  });

  lenis.on("scroll", ScrollTrigger.update);

  tickerCallback = (time: number) => lenis?.raf(time * 1000);
  gsap.ticker.add(tickerCallback);
  gsap.ticker.lagSmoothing(0);

  // The mobile menu locks scroll with body overflow, which Lenis ignores
  bodyObserver = new MutationObserver(() => {
    if (document.body.style.overflow === "hidden") lenis?.stop();
    else lenis?.start();
  });
  bodyObserver.observe(document.body, {
    attributes: true,
    attributeFilter: ["style"],
  });
}

/**
 * Tears down Lenis and its ticker hook.
 */
export function destroySmoothScroll(): void {
  if (!lenis) return;
  if (tickerCallback) window.gsap.ticker.remove(tickerCallback);
  bodyObserver?.disconnect();
  lenis.destroy();
  lenis = null;
  tickerCallback = null;
  bodyObserver = null;
}
