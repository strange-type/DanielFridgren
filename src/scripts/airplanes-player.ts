import type { Audio } from "./airplanes-sound";

/**
 * Makes the piece behave like a music player on the device: it keeps playing on
 * a locked phone where the browser allows it, and has play and pause on the lock
 * screen and on media keys.
 */
export interface Player {
  /** Tells the device whether the piece plays. Call it from the click itself. */
  setPlaying: (playing: boolean) => void;
  stop: () => void;
}

/** Safari's audio session, not yet in TypeScript's types */
interface AudioSession {
  type: "auto" | "playback";
}

/** Ten silent seconds as a WAV file: 8 bits, mono, 8 kHz */
function createSilence(): Blob {
  const rate = 8000;
  const length = rate * 10;
  const view = new DataView(new ArrayBuffer(44 + length));
  const write = (offset: number, text: string) =>
    [...text].forEach((letter, index) =>
      view.setUint8(offset + index, letter.charCodeAt(0)),
    );
  write(0, "RIFF");
  view.setUint32(4, 36 + length, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  write(36, "data");
  view.setUint32(40, length, true);
  new Uint8Array(view.buffer, 44).fill(128);
  return new Blob([view.buffer], { type: "audio/wav" });
}

/**
 * Connects the piece to the speakers. The toggle is called when it is played or
 * paused from outside the page, with the state that is asked for.
 */
export function createPlayer(
  { context, output }: Audio,
  onToggle: (playing: boolean) => void,
): Player {
  const element = document.createElement("audio");
  const session = (navigator as { audioSession?: AudioSession }).audioSession;
  const media = navigator.mediaSession;
  const actions = ["play", "pause"] as const;
  let active = false;
  let silence = "";

  if (session && navigator.maxTouchPoints > 0) {
    // iPhone and iPad stop sound that goes straight to the speakers when the
    // screen locks, but may let an audio element play on
    const stream = new MediaStreamAudioDestinationNode(context);
    output.connect(stream);
    element.srcObject = stream.stream;
  } else {
    // Elsewhere a silent track is enough to be treated as a music player
    output.connect(context.destination);
    silence = URL.createObjectURL(createSilence());
    element.src = silence;
    element.loop = true;
  }

  // The device pauses the element for a call or when headphones are unplugged
  element.addEventListener("pause", () => {
    if (active && element.paused) onToggle(false);
  });
  if (media) {
    media.metadata = new MediaMetadata({
      title: "Music by Airplanes",
      artist: "Daniel Fridgren",
      artwork: [
        {
          src: "/images/favicon/favicon-512x512.png",
          sizes: "512x512",
          type: "image/png",
        },
      ],
    });
    for (const action of actions) {
      media.setActionHandler(action, () => onToggle(action === "play"));
    }
  }

  return {
    setPlaying: (playing) => {
      active = playing;
      if (session) session.type = playing ? "playback" : "auto";
      if (media) media.playbackState = playing ? "playing" : "paused";
      if (!playing) {
        element.pause();
        return;
      }
      element.play().catch(() => {
        // Paused again at once is fine. Otherwise the sound needs another way out.
        if (active && element.srcObject) {
          output.disconnect();
          output.connect(context.destination);
        }
      });
    },
    stop: () => {
      active = false;
      element.pause();
      element.srcObject = null;
      element.removeAttribute("src");
      if (silence) URL.revokeObjectURL(silence);
      if (session) session.type = "auto";
      if (media) {
        media.metadata = null;
        media.playbackState = "none";
        for (const action of actions) media.setActionHandler(action, null);
      }
    },
  };
}
