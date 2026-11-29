let observer: IntersectionObserver | null = null;

/**
 * Plays the footer text reveal once the footer is actually on screen.
 * Uses IntersectionObserver instead of a ScrollTrigger start position:
 * lazy images keep growing the page after load (especially on iOS Safari),
 * which makes a position measured at init stale and fires the animation
 * while the footer is still far below the viewport.
 */
export function initFooterAnimation() {
  if (!window.gsap) return;

  observer?.disconnect();
  observer = null;

  const footer = document.querySelector(".footer");
  if (!footer) return;

  const gsap = window.gsap;

  gsap.set(".footer-animate", { opacity: 0, y: 20 });

  const play = () => {
    gsap.to(".footer-animate", {
      opacity: 1,
      y: 0,
      duration: 0.6,
      ease: "power2.out",
      stagger: 0.08,
    });
  };

  observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer?.disconnect();
      observer = null;
      play();
    },
    { rootMargin: "0px 0px -10% 0px" },
  );
  observer.observe(footer);
}
