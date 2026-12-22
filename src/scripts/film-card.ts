/** The parts of the Mux player element this script uses */
type MuxPlayerElement = HTMLElement & {
  muted: boolean;
  paused: boolean;
  currentTime: number;
  play: () => Promise<void>;
  pause: () => void;
};

/** The light Mux element that shows the silent loop */
type LoopElement = HTMLElement & { video: HTMLVideoElement };

/** A video element with the full screen call that iPhone has instead of the standard one */
type IPhoneVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

/** How long the loop may take to show a frame before the full player takes over */
const LOOP_TIMEOUT = 8000;

/** Aborted when the page is swapped out, so listeners and observers do not pile up */
let pageScope: AbortController | null = null;

/** Fetches the full Mux player, which is too heavy to load for a silent loop */
const loadPlayer = () => import("@mux/mux-player");

/** Builds a full Mux player for the card's film and adds it to the card, muted */
function addPlayer(card: HTMLElement): MuxPlayerElement {
  const player = document.createElement("mux-player") as MuxPlayerElement;
  const attributes = {
    "playback-id": card.dataset.playbackId ?? "",
    "metadata-video-title": card.dataset.filmTitle ?? "",
    "accent-color": card.dataset.filmAccent ?? "",
    "thumbnail-time": card.dataset.filmThumbnail ?? "",
    tabindex: "-1",
    muted: "",
    loop: "",
    playsinline: "",
    nohotkeys: "",
  };
  Object.entries(attributes).forEach(([name, value]) => player.setAttribute(name, value));
  card.querySelector("[data-film-open]")?.before(player);
  // Lets the player's own button leave the card's full screen. It looks for the
  // player inside the card, so this has to be set after it is added.
  player.setAttribute("fullscreen-element", card.id);
  return player;
}

/**
 * Film cards play muted in a loop while they are on screen and pause when they
 * leave it. The loop runs in Mux's light background player and is fetched when
 * the card comes near the screen. A click plays the film from the start with
 * sound in full screen, in the full Mux player, which is fetched on hover, focus
 * or click. iPhone uses its own full screen player instead. Leaving full screen
 * brings the loop back. With reduced motion the film does not start by itself.
 * If the light player cannot show the film, the full player runs the loop.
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
    const loop = card.querySelector<LoopElement>("[data-film-loop]");
    const open = card.querySelector<HTMLButtonElement>("[data-film-open]");
    if (!loop?.video || !open) return;

    const video: IPhoneVideo = loop.video;
    video.muted = true;
    let player: MuxPlayerElement | null = null;
    let visible = false;
    let timeout = 0;

    /** Plays or pauses the loop to match what is on screen */
    const syncLoop = () => {
      const full = card.classList.contains("is-full");
      const fallback = card.classList.contains("is-fallback");
      const run = visible && !full && !reduce;
      if (run && !fallback) video.play().catch(() => {});
      else video.pause();
      if (!fallback || full || !player) return;
      if (run) player.play().catch(() => {});
      else player.pause();
    };

    const leave = () => {
      card.classList.remove("is-full");
      video.muted = true;
      if (player) {
        player.setAttribute("tabindex", "-1");
        player.muted = true;
        player.pause();
      }
      syncLoop();
    };

    /** The card's full player. Starts it when it is ready, as play() before that is ignored. */
    const getPlayer = () => {
      if (player) return player;
      const added = addPlayer(card);
      player = added;
      added.addEventListener(
        "canplay",
        () => {
          if (card.classList.contains("is-full")) added.play().catch(() => {});
          else syncLoop();
        },
        { once: true, signal },
      );
      return added;
    };

    const useFallback = async () => {
      await loadPlayer();
      if (signal.aborted) return;
      getPlayer();
      card.classList.add("is-fallback");
      syncLoop();
    };

    const startLoop = () => {
      loop.setAttribute(
        "max-resolution",
        window.matchMedia("(max-width: 768px)").matches ? "720p" : "1080p",
      );
      loop.setAttribute("src", `https://stream.mux.com/${card.dataset.playbackId}.m3u8`);
      if (reduce) return;
      timeout = window.setTimeout(() => useFallback().catch(() => {}), LOOP_TIMEOUT);
    };

    video.addEventListener(
      "loadeddata",
      () => {
        window.clearTimeout(timeout);
        syncLoop();
      },
      { signal },
    );

    /** iPhone cannot put an element in full screen, only a video. True if it worked. */
    const openOnIPhone = () => {
      if (typeof card.requestFullscreen === "function" || !video.webkitEnterFullscreen) return false;
      try {
        video.webkitEnterFullscreen();
      } catch {
        return false;
      }
      card.classList.add("is-full");
      video.muted = false;
      video.currentTime = 0;
      video.play().catch(() => {});
      video.addEventListener("webkitendfullscreen", leave, { once: true, signal });
      return true;
    };

    open.addEventListener(
      "click",
      async () => {
        if (openOnIPhone()) return;
        card.classList.add("is-full");
        syncLoop();
        // Ask at once: the browser only allows it right after the click
        card.requestFullscreen?.().catch(() => {});
        try {
          await loadPlayer();
        } catch {
          if (document.fullscreenElement) await document.exitFullscreen();
          leave();
          return;
        }
        if (signal.aborted || !card.classList.contains("is-full")) return;
        const full = getPlayer();
        full.removeAttribute("tabindex");
        full.muted = false;
        full.currentTime = 0;
        full.play().catch(() => {});
      },
      { signal },
    );

    // Have the player ready by the time of the click, so it may start with sound
    const warmUp = () => {
      if (typeof card.requestFullscreen === "function") loadPlayer().catch(() => {});
    };
    open.addEventListener("pointerenter", warmUp, { once: true, signal });
    open.addEventListener("focus", warmUp, { once: true, signal });

    document.addEventListener(
      "fullscreenchange",
      () => {
        if (!document.fullscreenElement && card.classList.contains("is-full")) leave();
      },
      { signal },
    );

    const near = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        near.disconnect();
        startLoop();
      },
      { rootMargin: "50%" },
    );
    near.observe(card);

    const onScreen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncLoop();
    });
    onScreen.observe(card);

    signal.addEventListener(
      "abort",
      () => {
        near.disconnect();
        onScreen.disconnect();
        window.clearTimeout(timeout);
        video.pause();
      },
      { once: true },
    );
  });
}
