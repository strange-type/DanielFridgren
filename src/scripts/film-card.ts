/** The parts of the Mux player element this script uses */
type MuxPlayerElement = HTMLElement & {
  muted: boolean;
  paused: boolean;
  currentTime: number;
  play: () => Promise<void>;
  pause: () => void;
  media?: { nativeEl?: HTMLVideoElement & { webkitEnterFullscreen?: () => void } };
};

/** Aborted when the page is swapped out, so listeners and observers do not pile up */
let pageScope: AbortController | null = null;

/**
 * Film cards play muted in a loop while they are on screen and pause when they
 * leave it. A click restarts the film with sound in full screen; leaving full
 * screen mutes it again. With reduced motion the film does not start by itself.
 * The player is kept out of the tab order until it is in full screen, so the
 * button is the card's only stop.
 */
export function initFilmCards(): void {
  const cards = document.querySelectorAll<HTMLElement>("[data-film]:not([data-film-ready])");
  if (!cards.length) return;

  pageScope ??= new AbortController();
  const { signal } = pageScope;
  document.addEventListener(
    "astro:before-swap",
    () => {
      pageScope?.abort();
      pageScope = null;
    },
    { once: true, signal },
  );

  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  cards.forEach((card) => {
    card.dataset.filmReady = "true";
    const player = card.querySelector<MuxPlayerElement>("mux-player");
    const open = card.querySelector<HTMLButtonElement>("[data-film-open]");
    if (!player || !open) return;

    if (reduce) {
      player.removeAttribute("autoplay");
      player.pause?.();
    }

    const leave = () => {
      card.classList.remove("is-full");
      player.setAttribute("tabindex", "-1");
      player.muted = true;
    };

    open.addEventListener(
      "click",
      async () => {
        card.classList.add("is-full");
        player.removeAttribute("tabindex");
        player.muted = false;
        player.currentTime = 0;
        player.play().catch(() => {});
        try {
          if (player.requestFullscreen) {
            await player.requestFullscreen();
            return;
          }
        } catch {
          // Fall through to the native video, as on iPhone
        }
        const video = player.media?.nativeEl;
        if (video?.webkitEnterFullscreen) {
          video.addEventListener("webkitendfullscreen", leave, { once: true });
          video.webkitEnterFullscreen();
        }
      },
      { signal },
    );

    document.addEventListener(
      "fullscreenchange",
      () => {
        if (!document.fullscreenElement && card.classList.contains("is-full")) leave();
      },
      { signal },
    );

    if (reduce) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (card.classList.contains("is-full")) return;
      if (entry.isIntersecting) {
        if (player.paused) player.play().catch(() => {});
      } else if (!player.paused) {
        player.pause();
      }
    });
    observer.observe(card);
    signal.addEventListener("abort", () => observer.disconnect(), { once: true });
  });
}
