/** The parts of the Mux player element this script uses */
type MuxPlayerElement = HTMLElement & {
  muted: boolean;
  currentTime: number;
  play: () => Promise<void>;
  pause: () => void;
  media?: { nativeEl?: HTMLVideoElement & { webkitEnterFullscreen?: () => void } };
};

/**
 * Film cards play muted in a loop. A click restarts the film with sound in full
 * screen; leaving full screen mutes it again. With reduced motion the film does
 * not start by itself.
 */
export function initFilmCards(): void {
  document.querySelectorAll<HTMLElement>("[data-film]").forEach((card) => {
    if (card.dataset.filmReady) return;
    card.dataset.filmReady = "true";
    const player = card.querySelector<MuxPlayerElement>("mux-player");
    const open = card.querySelector<HTMLButtonElement>("[data-film-open]");
    if (!player || !open) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      player.removeAttribute("autoplay");
      player.pause?.();
    }

    const leave = () => {
      card.classList.remove("is-full");
      player.muted = true;
    };

    open.addEventListener("click", async () => {
      card.classList.add("is-full");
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
    });

    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement && card.classList.contains("is-full")) leave();
    });
  });
}
