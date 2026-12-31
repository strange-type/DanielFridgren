import {
  SOUNDS,
  clamp,
  createAudio,
  playNote,
  setRoom,
  type Audio,
  type Desk,
  type Instrument,
  type Sound,
  type Sounds,
} from "./airplanes-sound";
import { STEP, placeInFigure } from "./airplanes-pulse";
import {
  CITIES,
  COPENHAGEN,
  MOODS,
  NOTES,
  answerFrom,
  defaults,
  newPlane,
  noteOf,
  playPart,
  startMusicByAirplanes,
  type Mood,
  type Plane,
} from "./music-by-airplanes";

/**
 * The studio for Music by Airplanes: one sound at a time on a bench of its own,
 * and the whole piece below it with the same settings.
 */

type Property = keyof Sound;

/** A slider's range. Octave steps on a doubling scale suit times and tone colour. */
interface Range {
  min: number;
  max: number;
  step: number;
  doubling: boolean;
}

const STORAGE_KEY = "music-by-airplanes-studio";
const PARTS = Object.keys(SOUNDS) as Instrument[];
/** The sounds that are plucked and can be softened a lot, in contrast to the slow ones */
const PLUCKED: Instrument[] = ["kalimba", "piano", "marimba"];
/** Seconds between notes while repeating */
const PAUSES: Record<Instrument, number> = {
  kalimba: 2.5,
  piano: 6,
  voice: 10,
  marimba: 12 * STEP,
  strings: 14,
  lead: 11,
  answer: 5,
};
const SIZES: Record<string, number> = {
  "Light aircraft": 0.05,
  Helicopter: 0.05,
  "Regional plane": 0.35,
  Jet: 0.65,
  "Wide-body jet": 1,
};
/** The planes that play each sound, the usual one first */
const PLAYERS: Record<Instrument, string[]> = {
  kalimba: ["Light aircraft", "Helicopter"],
  piano: ["Jet", "Regional plane"],
  voice: ["Wide-body jet"],
  marimba: ["Jet", "Regional plane", "Light aircraft", "Wide-body jet"],
  strings: ["Jet", "Regional plane", "Wide-body jet"],
  lead: ["Jet"],
  answer: ["Jet"],
};

/** How far each property can go for a sound */
function rangeOf(part: Instrument, property: Property): Range {
  const plucked = PLUCKED.includes(part);
  const doubling = { step: 0.1, doubling: true };
  if (property === "octave") {
    return { min: -2, max: 2, step: 1, doubling: false };
  }
  if (property === "attack")
    return { min: -2, max: plucked ? 5 : 1, ...doubling };
  if (property === "release") {
    return { min: -2, max: plucked ? 2 : 1, ...doubling };
  }
  if (property === "brightness") {
    // These have no filter, so they can only get darker
    const open = ["kalimba", "marimba", "answer"].includes(part);
    return { min: -2, max: open ? 0 : 2, ...doubling };
  }
  return {
    min: 0,
    max: property === "level" ? 2 : 3,
    step: 0.05,
    doubling: false,
  };
}

const round = (value: number): number => Math.round(value * 100) / 100;

const copyOf = (sounds: Sounds): Sounds =>
  Object.fromEntries(
    PARTS.map((part) => [part, { ...sounds[part] }]),
  ) as Sounds;

/** The site's sounds with the stored changes on top, skipping anything unknown */
function loadSounds(): Sounds {
  const sounds = copyOf(SOUNDS);
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    for (const part of PARTS) {
      for (const property of Object.keys(sounds[part]) as Property[]) {
        const value = stored?.[part]?.[property];
        if (!Number.isFinite(value)) continue;
        const { min, max, doubling } = rangeOf(part, property);
        const [low, high] = doubling ? [2 ** min, 2 ** max] : [min, max];
        sounds[part][property] = clamp(value, low, high);
      }
    }
  } catch {
    // Blocked or damaged storage: start from the site's sounds
  }
  return sounds;
}

/** Only what differs from the site, per sound */
function changesIn(sounds: Sounds): Record<string, Partial<Sound>> {
  const changed = PARTS.map((part) => {
    const entries = (
      Object.entries(sounds[part]) as [Property, number][]
    ).filter(([property, value]) => value !== SOUNDS[part][property]);
    return [part, Object.fromEntries(entries)] as const;
  });
  return Object.fromEntries(
    changed.filter(([, sound]) => Object.keys(sound).length > 0),
  );
}

/** Starts the bench and the piece. Returns a function that stops both. */
export function startAirplanesStudio(): () => void {
  const find = <T extends HTMLElement>(selector: string): T => {
    const element = document.querySelector<T>(selector);
    if (!element) throw new Error(`Sound studio: ${selector} is missing`);
    return element;
  };
  const bench = find("[data-bench]");
  const piece = find("[data-airplanes]");
  const repeatButton = find<HTMLButtonElement>("[data-repeat]");
  const text = find<HTMLTextAreaElement>("[data-text]");
  const copied = find("[data-copied]");
  const toggles = [
    ...document.querySelectorAll<HTMLButtonElement>("[data-action]"),
  ];
  const slider = (name: string, root: HTMLElement = bench) => {
    const input = root.querySelector<HTMLInputElement>(
      `[type=range][name=${name}]`,
    );
    if (!input) throw new Error(`Sound studio: slider ${name} is missing`);
    return input;
  };
  const chosen = (name: string, root: HTMLElement = bench): string =>
    root.querySelector<HTMLInputElement>(`[name=${name}]:checked`)?.value ?? "";
  const show = (name: string, value: string): void => {
    find(`[data-bench] [data-value=${name}]`).textContent = value;
  };

  const abort = new AbortController();
  const { signal } = abort;
  const sounds = loadSounds();
  const solo = new Set<Instrument>();
  const muted = new Set<Instrument>();
  const benchDesk: Desk = { sounds, silent: new Set() };
  const mixDesk: Desk = { sounds, silent: new Set() };
  let audio: Audio | null = null;
  let repeating = false;
  let timer = 0;
  let ringing: (GainNode | null)[] = [];

  const part = (): Instrument => chosen("part") as Instrument;
  const chord = (): number[] => MOODS[chosen("mood", piece) as Mood][0];

  /** The plane described by the controls, straight north of the listener */
  const readPlane = (): Plane => {
    const type = PLAYERS[part()].includes(chosen("plane"))
      ? chosen("plane")
      : PLAYERS[part()][0];
    const distance = Number(slider("distance").value);
    const city = CITIES.find((place) => place.city === chosen("city"));
    return newPlane({
      type,
      size: SIZES[type],
      y: distance,
      distance,
      altitude: Number(slider("altitude").value) * 1000,
      heading: (Number(slider("heading").value) / 180) * Math.PI,
      speed: Number(slider("speed").value),
      turn: Number(chosen("turn")),
      climb: Number(chosen("climb")),
      route: city ? { from: COPENHAGEN, to: city } : null,
    });
  };

  const readRoom = (): void => {
    if (!audio) return;
    const value = (name: string) => Number(slider(name, piece).value);
    setRoom(audio, value("room"), value("tape"));
  };

  /** Plays the chosen sound the way the plane would play it in the piece */
  const strike = (): void => {
    if (!audio) {
      audio = createAudio(benchDesk);
      audio.output.connect(audio.context.destination);
      audio.master.gain.value = 1.1;
      readRoom();
    }
    void audio.context.resume();
    const now = audio.context.currentTime;
    // A new try replaces the last one, so that the two can be compared
    if (!repeating) {
      for (const note of ringing) note?.gain.setTargetAtTime(0, now, 0.08);
    }
    const plane = readPlane();
    const staccato = chosen("mood", piece) === "pulse";
    if (part() === "answer" && plane.route) {
      // The piece waits for an answer from far away, the bench does not
      const { midi, volume, place } = answerFrom(plane, plane.route, chord());
      ringing = Array.from({ length: staccato ? 4 : 1 }, (_, index) =>
        playNote(audio!, "answer", midi, volume, place, {
          delay: index * 3 * STEP,
          staccato,
        }),
      );
    } else {
      const strings = Number(slider("strings", piece).value);
      ringing = playPart(audio, part(), plane, chord(), strings, 0, staccato);
    }
  };

  const restart = (): void => {
    clearInterval(timer);
    if (!repeating) return;
    strike();
    timer = window.setInterval(strike, PAUSES[part()] * 1000);
  };

  const showText = (): void => {
    const changes: Record<string, object> = changesIn(sounds);
    const character = (["breath", "room", "tape", "strings", "count"] as const)
      .map((name) => [name, Number(slider(name, piece).value)] as const)
      .filter(([name, value]) => value !== defaults[name]);
    if (character.length) changes.character = Object.fromEntries(character);
    text.value = Object.keys(changes).length
      ? JSON.stringify(changes, null, 2)
      : "Nothing changed yet.";
    copied.textContent = "";
  };

  const showPlane = (): void => {
    show("distance", `${slider("distance").value} km`);
    show("altitude", `${slider("altitude").value} km`);
    show("speed", `${slider("speed").value} km/h`);
    show(
      "heading",
      part() === "marimba"
        ? `step ${placeInFigure(readPlane()) + 1}`
        : NOTES[noteOf(readPlane(), chord()) % 12],
    );
  };

  const showSound = (): void => {
    for (const [property, value] of Object.entries(sounds[part()])) {
      show(
        property,
        property === "octave"
          ? `${value > 0 ? "+" : ""}${value}`
          : `${Math.round(value * 100)} %`,
      );
    }
  };

  /** Sets up the bench for the chosen sound */
  const showBench = (): void => {
    const current = part();
    for (const element of bench.querySelectorAll<HTMLElement>("[data-for]")) {
      element.hidden = !element.dataset.for!.split(" ").includes(current);
    }
    const inputs = [
      ...bench.querySelectorAll<HTMLInputElement>("[name=plane]"),
    ];
    for (const input of inputs) {
      const plays = PLAYERS[current].includes(input.value);
      input.closest("label")!.hidden = !plays;
      if (!PLAYERS[current].includes(chosen("plane"))) {
        input.checked = input.value === PLAYERS[current][0];
      }
    }
    // Strings only play on the way up or down
    const level = bench.querySelector<HTMLInputElement>(
      "[name=climb][value='0']",
    )!;
    level.closest("label")!.hidden = current === "strings";
    if (current === "strings" && level.checked) {
      bench.querySelector<HTMLInputElement>(
        "[name=climb][value='1']",
      )!.checked = true;
    }
    for (const property of Object.keys(sounds[current]) as Property[]) {
      const { min, max, step, doubling } = rangeOf(current, property);
      const value = sounds[current][property];
      const input = slider(property);
      Object.assign(input, { min, max, step });
      input.value = String(doubling ? Math.log2(value) : value);
    }
    showSound();
    showPlane();
  };

  /** Puts the current settings on both desks */
  const update = (): void => {
    const heard = chosen("version") === "site" ? SOUNDS : sounds;
    benchDesk.sounds = heard;
    mixDesk.sounds = heard;
    mixDesk.silent = new Set(
      PARTS.filter(
        (name) => muted.has(name) || (solo.size > 0 && !solo.has(name)),
      ),
    );
  };

  const save = (): void => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(changesIn(sounds)));
    } catch {
      // Private browsing: the settings last for this visit only
    }
  };

  const reset = (parts: Instrument[]): void => {
    for (const name of parts) sounds[name] = { ...SOUNDS[name] };
    update();
    save();
    showBench();
    showText();
  };

  const listen = (
    target: EventTarget,
    type: string,
    handler: (event: Event) => void,
  ) => target.addEventListener(type, handler, { signal });

  listen(bench, "input", (event) => {
    const { name, value, type } = event.target as HTMLInputElement;
    if (type === "range" && name in sounds[part()]) {
      const property = name as Property;
      const { doubling } = rangeOf(part(), property);
      sounds[part()][property] = round(
        doubling ? 2 ** Number(value) : Number(value),
      );
      // Someone who turns a knob wants to hear it
      bench.querySelector<HTMLInputElement>(
        "[name=version][value=mine]",
      )!.checked = true;
      showSound();
      save();
      showText();
    } else if (name === "part") {
      showBench();
    } else {
      showPlane();
    }
    update();
  });
  // Every change is heard at once, or with the next note while repeating
  listen(bench, "change", (event) => {
    if (repeating && (event.target as HTMLInputElement).name === "part") {
      restart();
    } else if (!repeating) {
      strike();
    }
  });
  listen(find("[data-strike]"), "click", () =>
    repeating ? restart() : strike(),
  );
  listen(repeatButton, "click", () => {
    repeating = !repeating;
    repeatButton.setAttribute("aria-pressed", String(repeating));
    restart();
  });
  listen(find("[data-reset]"), "click", () => reset([part()]));
  listen(find("[data-reset-all]"), "click", () => reset(PARTS));
  listen(find("[data-copy]"), "click", () => {
    navigator.clipboard.writeText(text.value).then(
      () => (copied.textContent = "Copied."),
      () => {
        text.select();
        copied.textContent = "Copying is blocked here. The text is selected.";
      },
    );
  });
  for (const toggle of toggles) {
    listen(toggle, "click", () => {
      const group = toggle.dataset.action === "solo" ? solo : muted;
      const name = toggle.dataset.part as Instrument;
      if (!group.delete(name)) group.add(name);
      toggle.setAttribute("aria-pressed", String(group.has(name)));
      update();
    });
  }

  update();
  const stopPiece = startMusicByAirplanes(piece, mixDesk);
  listen(piece, "input", () => {
    readRoom();
    showPlane();
    showText();
  });
  showBench();
  showText();

  return () => {
    abort.abort();
    clearInterval(timer);
    stopPiece();
    void audio?.context.close();
    audio = null;
  };
}
