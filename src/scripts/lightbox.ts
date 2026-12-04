const SELECTOR = ".prose img:not(.list-styled img)";

let overlay: HTMLDivElement | null = null;
let lastTrigger: HTMLElement | null = null;
let bound = false;

/**
 * Picks the widest file from an image's srcset, or its current source.
 * @param img Image in the page
 * @returns URL to show in the lightbox
 */
function largestSource(img: HTMLImageElement): string {
  const candidates = img.srcset
    .split(",")
    .map((part) => part.trim().split(/\s+/))
    .filter(([url, width]) => url && width?.endsWith("w"))
    .map(([url, width]) => ({ url, width: parseInt(width, 10) }))
    .sort((a, b) => b.width - a.width);
  return candidates[0]?.url ?? img.currentSrc ?? img.src;
}

/**
 * Creates the overlay once, and again if a page navigation removed it.
 * @returns The overlay element
 */
function getOverlay(): HTMLDivElement {
  if (overlay?.isConnected) return overlay;
  overlay = document.createElement("div");
  overlay.className = "lightbox";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", "Image preview");
  overlay.hidden = true;
  overlay.innerHTML =
    '<button class="lightbox-close" type="button" aria-label="Close preview"></button><img class="lightbox-image" alt="" />';
  overlay.addEventListener("click", close);
  document.body.appendChild(overlay);
  return overlay;
}

/**
 * Opens the lightbox with the full size version of an image.
 * @param img Image that was activated
 */
function open(img: HTMLImageElement): void {
  const box = getOverlay();
  const target = box.querySelector<HTMLImageElement>(".lightbox-image")!;
  target.src = largestSource(img);
  target.alt = img.alt;
  lastTrigger = img;
  box.hidden = false;
  requestAnimationFrame(() => box.classList.add("is-open"));
  document.body.style.overflow = "hidden";
  box.querySelector<HTMLElement>(".lightbox-close")?.focus();
}

/**
 * Closes the lightbox and returns focus to the image that opened it.
 */
function close(): void {
  if (!overlay || overlay.hidden) return;
  const box = overlay;
  box.classList.remove("is-open");
  document.body.style.overflow = "";
  window.setTimeout(() => {
    if (!box.classList.contains("is-open")) box.hidden = true;
  }, 250);
  lastTrigger?.focus({ preventScroll: true });
}

/**
 * Lets visitors click an image in the body text of a case study or post to see it
 * large. Listeners are bound once on the document, so page navigations only need
 * to mark the new images.
 */
export function initLightbox(): void {
  document.querySelectorAll<HTMLImageElement>(SELECTOR).forEach((img) => {
    img.classList.add("zoomable");
    img.tabIndex = 0;
    img.setAttribute("role", "button");
    img.setAttribute("aria-label", `View larger: ${img.alt || "image"}`);
  });

  if (bound) return;
  bound = true;

  document.addEventListener("click", (event) => {
    const img = (event.target as Element).closest?.(SELECTOR);
    if (img instanceof HTMLImageElement) open(img);
  });
  document.addEventListener("keydown", (event) => {
    if (overlay && !overlay.hidden && event.key === "Escape") close();
    const el = event.target;
    if (
      (event.key === "Enter" || event.key === " ") &&
      el instanceof HTMLImageElement &&
      el.matches(SELECTOR)
    ) {
      event.preventDefault();
      open(el);
    }
  });
  document.addEventListener("astro:before-swap", () => {
    document.body.style.overflow = "";
    overlay = null;
  });
}
