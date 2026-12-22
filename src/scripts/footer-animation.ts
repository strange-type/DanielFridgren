let observers: IntersectionObserver[] = [];

/**
 * Runs a callback the first time an element is on screen.
 * Uses IntersectionObserver instead of a ScrollTrigger start position:
 * lazy images keep growing the page after load (especially on iOS Safari),
 * which makes a position measured at init stale and fires the animation
 * while the footer is still far below the viewport.
 */
function onceVisible(
  element: Element,
  play: () => void,
  options: IntersectionObserverInit,
) {
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    play();
  }, options);
  observer.observe(element);
  observers.push(observer);
}

/**
 * Reveals the footer on scroll: the text slides in when the footer appears,
 * and the logo fades in square by square once half of it is on screen.
 */
export function initFooterAnimation() {
  observers.forEach((observer) => observer.disconnect());
  observers = [];

  if (!window.gsap) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const footer = document.querySelector(".footer");
  const logo = document.querySelector(".footer-logo");
  if (!footer || !logo) return;

  const gsap = window.gsap;

  gsap.set(".footer-animate", { opacity: 0, y: 20 });
  gsap.set(".footer-logo-square", { opacity: 0 });

  onceVisible(
    footer,
    () =>
      gsap.to(".footer-animate", {
        opacity: 1,
        y: 0,
        duration: 0.6,
        ease: "power2.out",
        stagger: 0.08,
      }),
    { rootMargin: "0px 0px -10% 0px" },
  );

  onceVisible(
    logo,
    () =>
      gsap.to(".footer-logo-square", {
        opacity: 1,
        duration: 0.4,
        ease: "power2.out",
        stagger: 0.07,
      }),
    { threshold: 0.5 },
  );
}
