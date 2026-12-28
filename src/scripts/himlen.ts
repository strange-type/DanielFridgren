/**
 * Himlen, långsamt: simulated aircraft and ships around a listener, where every
 * craft repeats one note on a loop of its own length. Everything runs in the
 * browser with Web Audio, without samples or network calls.
 */

type Mood = "ljus" | "sky" | "dis";
type Instrument = "bell" | "piano" | "voice" | "sea";
type Slider =
  "breath" | "room" | "tape" | "nair" | "nsea" | "vair" | "vsea" | "speed";

/** What the visitor can set; remembered in localStorage */
type Settings = Record<Slider, number> & { mood: Mood };

/** An aircraft or a ship. Positions are in km from the listener, north is +y. */
interface Craft {
  kind: "air" | "sea";
  id: number;
  mode: "over" | "arr" | "dep" | "sea";
  type: string;
  name: string;
  size: number;
  x: number;
  y: number;
  heading: number;
  speed: number;
  altitude: number;
  cruise: number;
  /** Ships follow the coast at this distance, north (1) or south (-1) */
  offset: number;
  direction: number;
  distance: number;
  gone: boolean;
  fade: number;
  trail: [number, number][];
  trailTimer: number;
  nextNote: number | null;
  playedAt: number;
  wasInside: boolean | null;
}

/** The parts of the audio graph that are used after setup */
interface Audio {
  context: AudioContext;
  master: GainNode;
  bus: GainNode;
  send: GainNode;
  wet: GainNode;
  echoIn: GainNode;
  feedback: GainNode;
}

/** Peak level, then seconds of attack, hold and release */
type Partial = [ratio: number, level: number];
type Envelope = [attack: number, hold: number, release: number];

const RANGE = 60;
const INNER_RING = 20;
const TAU = Math.PI * 2;
const STORAGE_KEY = "himlen";
const AIRPORT = { x: 24, y: -14 };
const GLYPH_FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const SLIDERS: Slider[] = [
  "breath",
  "room",
  "tape",
  "nair",
  "nsea",
  "vair",
  "vsea",
  "speed",
];

/** Four chords per mood, as pitch classes. The first one is the bass. */
const MOODS: Record<Mood, number[][]> = {
  ljus: [
    [0, 2, 4, 7, 11],
    [9, 0, 4, 7, 11],
    [5, 7, 9, 0, 4],
    [7, 9, 0, 2, 4],
  ],
  sky: [
    [2, 4, 5, 9, 0],
    [10, 0, 2, 5, 9],
    [7, 9, 10, 2, 5],
    [5, 7, 9, 0, 2],
  ],
  dis: [
    [0, 2, 6, 7, 11],
    [4, 6, 7, 11, 2],
    [9, 11, 2, 4, 6],
    [2, 4, 6, 9, 11],
  ],
};

const INSTRUMENT_NAMES: Record<Instrument, string> = {
  bell: "Klocka",
  piano: "Dämpat piano",
  voice: "Röst",
  sea: "Djup stråke",
};

const AIRCRAFT = [
  { type: "Småplan", size: 0.05, altitude: [300, 1500], speed: [170, 250] },
  {
    type: "Regionalplan",
    size: 0.35,
    altitude: [4000, 7000],
    speed: [430, 520],
  },
  { type: "Jetplan", size: 0.65, altitude: [9500, 11800], speed: [780, 880] },
  { type: "Jetplan", size: 0.65, altitude: [9500, 11800], speed: [780, 880] },
  { type: "Jumbo", size: 1, altitude: [9800, 11500], speed: [860, 920] },
];
const SHIP_LENGTHS = [18, 45, 90, 140, 190, 240, 330];
const SHIP_NAMES = ["Tärnan", "Havsörn", "Gråsej", "Vindil", "Sälen", "Måsen"];
const CALLSIGNS = ["KST", "NOR", "VIT", "LYS", "DIS"];
const COMPASS = [
  "norr",
  "nordost",
  "öster",
  "sydost",
  "söder",
  "sydväst",
  "väster",
  "nordväst",
];

const clamp = (value: number, min = 0, max = 1): number =>
  Math.min(max, Math.max(min, value));
const random = (min: number, max: number): number =>
  min + Math.random() * (max - min);
const pick = <T>(items: T[]): T =>
  items[Math.floor(Math.random() * items.length)];

/** East-west position of the shoreline at a given northing */
const coast = (y: number): number =>
  -4 + 7 * Math.sin(y / 19) + 3 * Math.sin(y / 7 + 1) - 3 * Math.sin(1);

/** Fades a craft in and out over the outermost part of the range */
const edge = (craft: Craft): number =>
  clamp((RANGE * 1.03 - craft.distance) / (RANGE * 0.12));
const closeness = (craft: Craft): number =>
  Math.pow(clamp(1 - craft.distance / RANGE), 1.1) * edge(craft);

/** The kind and size of a craft decide its instrument */
function instrumentOf({ kind, size }: Craft): Instrument {
  if (kind === "sea") return "sea";
  if (size < 0.1) return "bell";
  return size > 0.9 ? "voice" : "piano";
}

/** MIDI note: heading picks the chord tone and altitude the octave; for ships, length does both */
function noteOf(craft: Craft, chord: number[]): number {
  if (craft.kind === "sea") {
    const pitch = craft.size > 0.4 ? chord[0] : chord[3];
    return 36 + pitch - (craft.size > 0.9 && pitch > 4 ? 12 : 0);
  }
  const tone = chord[Math.floor((((craft.heading / TAU + 2) % 1) * 5) % 5)];
  if (craft.altitude < 2000) return 72 + tone;
  return (craft.altitude < 8000 || craft.size > 0.9 ? 48 : 60) + tone;
}

/** Seconds between a craft's notes. The id keeps two loops from being equally long. */
function loopLength(craft: Craft, breath: number): number {
  const sea = craft.kind === "sea";
  const pace = sea ? craft.speed / 40 : clamp((craft.speed - 150) / 780);
  const own = ((craft.id * 0.618) % 1) * 8;
  return (((sea ? 24 : 13) + (1 - pace) * 14 + own) * breath) / 100;
}

/** Moves a craft along its route for a number of simulated seconds */
function move(craft: Craft, seconds: number): void {
  const step = (craft.speed / 3600) * seconds;
  if (craft.kind === "sea") {
    const slope = coast(craft.y + 0.5) - coast(craft.y - 0.5);
    craft.heading = Math.atan2(slope * craft.direction, craft.direction);
    craft.y += Math.cos(craft.heading) * step;
    craft.x = coast(craft.y) - craft.offset;
  } else {
    const dx = AIRPORT.x - craft.x;
    const dy = AIRPORT.y - craft.y;
    const toAirport = Math.hypot(dx, dy);
    if (craft.mode === "arr") {
      craft.heading = Math.atan2(dx, dy);
      craft.altitude = 60 + toAirport * 62;
      craft.speed = 240 + toAirport * 5;
      if (toAirport < 1) craft.gone = true;
    }
    if (craft.mode === "dep") {
      craft.altitude = Math.min(80 + toAirport * 150, craft.cruise);
      craft.speed = clamp(280 + toAirport * 14, 280, 860);
    }
    craft.x += Math.sin(craft.heading) * step;
    craft.y += Math.cos(craft.heading) * step;
  }
  craft.distance = Math.hypot(craft.x, craft.y);
  if (craft.distance > RANGE * 1.03) craft.gone = true;
}

const newCraft = (values: globalThis.Partial<Craft>): Craft => ({
  kind: "air",
  id: 0,
  mode: "over",
  type: "",
  name: "",
  size: 0,
  x: 0,
  y: 0,
  heading: 0,
  speed: 0,
  altitude: 0,
  cruise: 0,
  offset: 0,
  direction: 1,
  distance: 0,
  gone: false,
  fade: 0,
  trail: [],
  trailTimer: 0,
  nextNote: null,
  playedAt: -Infinity,
  wasInside: null,
  ...values,
});

/** A new aircraft at the edge, or somewhere along its route when underway */
function createAircraft(id: number, underway: boolean): Craft {
  const model = pick(AIRCRAFT);
  const mode =
    model.size < 0.1
      ? "over"
      : pick<Craft["mode"]>(["over", "over", "arr", "dep"]);
  const angle = random(0, TAU);
  const altitude = random(model.altitude[0], model.altitude[1]);
  const craft = newCraft({
    id,
    mode,
    type: model.type,
    size: model.size,
    name: pick(CALLSIGNS) + Math.floor(random(100, 999)),
    altitude,
    cruise: altitude,
    speed: random(model.speed[0], model.speed[1]),
  });
  if (mode === "dep") {
    Object.assign(craft, { ...AIRPORT, heading: angle });
  } else {
    craft.x = Math.sin(angle) * RANGE;
    craft.y = Math.cos(angle) * RANGE;
    const target =
      mode === "arr" ? AIRPORT : { x: random(-32, 32), y: random(-32, 32) };
    craft.heading = Math.atan2(target.x - craft.x, target.y - craft.y);
  }
  if (underway) {
    const steps = (Math.random() * 2 * RANGE * 3600) / craft.speed / 8;
    for (let i = 0; i < steps && !craft.gone; i++) move(craft, 8);
  }
  return craft;
}

/** A new ship at the north or south edge, or along the coast when underway */
function createShip(id: number, underway: boolean): Craft {
  const length = pick(SHIP_LENGTHS);
  const direction = pick([1, -1]);
  const types: [number, string][] = [
    [30, "Fiskebåt"],
    [100, "Kustfartyg"],
    [200, "Lastfartyg"],
    [Infinity, "Tanker"],
  ];
  const craft = newCraft({
    id,
    kind: "sea",
    mode: "sea",
    type: types.find(([max]) => length < max)?.[1],
    name: `M/S ${pick(SHIP_NAMES)}`,
    size: length / 330,
    direction,
    offset: random(9, 30),
    y: underway ? random(-48, 48) : -direction * RANGE * 0.94,
    speed: random(14, 36),
  });
  move(craft, 0.01);
  return craft;
}

/** Builds the tape, echo and room that all notes pass through */
function createAudio(): Audio {
  const context = new AudioContext();
  const rate = context.sampleRate;
  const gain = (value: number) => new GainNode(context, { gain: value });
  const lowpass = (frequency: number) =>
    new BiquadFilterNode(context, { type: "lowpass", frequency, Q: 0.3 });

  const master = gain(0);
  const bus = gain(1);
  const send = gain(1);
  const wet = gain(0);
  const echoIn = gain(0);
  const feedback = gain(0);

  // An eight second room that gets darker as it rings out
  const impulse = context.createBuffer(2, rate * 8, rate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    let level = 0;
    for (let i = 0; i < data.length; i++) {
      const progress = i / data.length;
      const brightness = 0.5 * Math.pow(1 - progress, 2) + 0.03;
      level += brightness * (Math.random() * 2 - 1 - level);
      data[i] =
        level * Math.pow(1 - progress, 2.4) * Math.min(1, i / rate / 0.04);
    }
  }
  const room = new ConvolverNode(context, { buffer: impulse });

  // Tape: two slow waves pull on a short delay, so the pitch drifts slightly
  const wow = new DelayNode(context, { maxDelayTime: 0.1, delayTime: 0.02 });
  for (const [frequency, depth] of [
    [0.31, 0.0011],
    [0.083, 0.0019],
  ]) {
    const drift = new OscillatorNode(context, { frequency });
    drift.connect(gain(depth)).connect(wow.delayTime);
    drift.start();
  }
  const warm = lowpass(5200);
  const echo = new DelayNode(context, { maxDelayTime: 10, delayTime: 6.3 });
  const echoTone = lowpass(1900);

  // A soft ceiling, so many notes at once never clip
  const compressor = new DynamicsCompressorNode(context, {
    threshold: -20,
    ratio: 3,
    attack: 0.05,
    release: 0.6,
  });
  const ceiling = new WaveShaperNode(context, {
    curve: Float32Array.from(
      { length: 4097 },
      (_, i) => Math.tanh((i / 2048 - 1) * 1.6) / 1.6,
    ),
    oversample: "2x",
  });

  bus.connect(wow).connect(warm).connect(master);
  send.connect(room).connect(wet).connect(master);
  warm.connect(echoIn).connect(echo).connect(echoTone);
  echoTone.connect(feedback).connect(echo);
  echoTone.connect(master);
  echoTone.connect(send);
  master
    .connect(compressor)
    .connect(gain(0.6))
    .connect(ceiling)
    .connect(context.destination);

  return { context, master, bus, send, wet, echoIn, feedback };
}

/** Plays one note. The nodes stop and disconnect by themselves. */
function playNote(
  { context, bus, send }: Audio,
  craft: Craft,
  midi: number,
  volume: number,
): void {
  const start = context.currentTime + 0.03;
  const pitch = 440 * Math.pow(2, (midi - 69) / 12);
  const instrument = instrumentOf(craft);
  const near = closeness(craft);

  const levels: Record<Instrument, number> = {
    bell: 0.3,
    piano: 0.5,
    voice: 1.1,
    sea: 0.6,
  };
  const out = new GainNode(context, {
    gain: volume * (0.12 + 0.88 * near) * edge(craft) * levels[instrument],
  });
  const pan = new StereoPannerNode(context, {
    pan: clamp(craft.x / RANGE, -0.85, 0.85),
  });
  const dry = new GainNode(context, { gain: 0.25 + 0.65 * near });
  const wet = new GainNode(context, { gain: 0.9 - 0.35 * near });
  out.connect(pan);
  pan.connect(dry).connect(bus);
  pan.connect(wet).connect(send);

  let last: OscillatorNode | null = null;
  let lastEnd = 0;
  const tone = (
    type: OscillatorType,
    [ratio, level]: Partial,
    [attack, hold, release]: Envelope,
    target: AudioNode = out,
  ): void => {
    const oscillator = new OscillatorNode(context, {
      type,
      frequency: pitch * ratio,
      detune: random(-4, 4),
    });
    const envelope = new GainNode(context, { gain: 0 });
    const end = start + attack + hold + release * 1.6;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(level, start + attack);
    envelope.gain.setTargetAtTime(0, start + attack + hold, release / 4.5);
    oscillator.connect(envelope).connect(target);
    oscillator.start(start);
    oscillator.stop(end);
    if (end > lastEnd) {
      last = oscillator;
      lastEnd = end;
    }
  };
  const lowpass = (frequency: number) =>
    new BiquadFilterNode(context, { type: "lowpass", frequency });

  if (instrument === "bell") {
    tone("sine", [1, 0.5], [0.006, 0, 6]);
    tone("sine", [2.005, 0.16], [0.006, 0, 4]);
    tone("sine", [3.01, 0.09], [0.006, 0, 2]);
    tone("sine", [5.4, 0.025], [0.006, 0, 0.7]);
  } else if (instrument === "piano") {
    const felt = lowpass(pitch * 5 + 300);
    felt.frequency.setValueAtTime(pitch * 5 + 300, start);
    felt.frequency.setTargetAtTime(pitch * 1.6 + 150, start, 0.6);
    felt.connect(out);
    tone("sine", [1, 0.62], [0.012, 0, 8], felt);
    tone("sine", [2, 0.26], [0.012, 0, 5], felt);
    tone("sine", [3.003, 0.12], [0.012, 0, 3], felt);
    tone("sine", [4.01, 0.06], [0.012, 0, 2], felt);
    tone("triangle", [0.998, 0.2], [0.02, 0, 6], felt);
  } else if (instrument === "voice") {
    // Three resonances shape the saw waves into an open vowel
    const throat = new GainNode(context);
    for (const [frequency, Q, level] of [
      [620, 5, 1],
      [1050, 7, 0.5],
      [2600, 8, 0.12],
    ]) {
      throat
        .connect(
          new BiquadFilterNode(context, { type: "bandpass", frequency, Q }),
        )
        .connect(new GainNode(context, { gain: level }))
        .connect(out);
    }
    throat.connect(lowpass(pitch * 1.6)).connect(out);
    for (const ratio of [0.996, 1, 1.0045]) {
      tone("sawtooth", [ratio, 0.13], [2.8, 1.6, 5], throat);
    }
  } else {
    const bow = lowpass(140);
    bow.frequency.setValueAtTime(140, start);
    bow.frequency.linearRampToValueAtTime(520, start + 6);
    bow.frequency.linearRampToValueAtTime(160, start + 16);
    bow.connect(out);
    tone("sawtooth", [1, 0.2], [5.5, 3, 8], bow);
    tone("sawtooth", [1.003, 0.2], [5.5, 3, 8], bow);
    tone("sawtooth", [2.001, 0.12], [5.5, 3, 8], bow);
    tone("sine", [1, 0.35], [5, 3, 8]);
  }

  (last as OscillatorNode | null)?.addEventListener("ended", () => {
    pan.disconnect();
    dry.disconnect();
    wet.disconnect();
  });
}

/** Traces an aircraft seen from above, nose up */
function tracePlane(g: CanvasRenderingContext2D, s: number): void {
  const half: [number, number][] = [
    [0.16, -0.3],
    [1, 0.25],
    [1, 0.45],
    [0.16, 0.2],
    [0.12, 0.7],
    [0.4, 0.95],
  ];
  g.beginPath();
  g.moveTo(0, -s);
  g.quadraticCurveTo(s * 0.16, -s * 0.8, s * 0.16, -s * 0.3);
  half.forEach(([x, y]) => g.lineTo(x * s, y * s));
  g.lineTo(0, s * 0.86);
  [...half].reverse().forEach(([x, y]) => g.lineTo(-x * s, y * s));
  g.quadraticCurveTo(-s * 0.16, -s * 0.8, 0, -s);
}

/** Traces a hull seen from above, bow up */
function traceShip(g: CanvasRenderingContext2D, s: number): void {
  g.beginPath();
  g.moveTo(0, -s);
  g.quadraticCurveTo(s * 0.36, -s * 0.5, s * 0.3, s * 0.8);
  g.lineTo(-s * 0.3, s * 0.8);
  g.quadraticCurveTo(-s * 0.36, -s * 0.5, 0, -s);
}

const defaults: Settings = {
  mood: "ljus",
  breath: 100,
  room: 65,
  tape: 45,
  nair: 6,
  nsea: 3,
  vair: 75,
  vsea: 65,
  speed: 3,
};

/** Stored settings, or the defaults when there are none or storage is blocked */
function loadSettings(): Settings {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    const settings = { ...defaults, ...stored };
    return settings.mood in MOODS ? settings : defaults;
  } catch {
    return defaults;
  }
}

/**
 * Starts the piece inside its root element.
 * Returns a function that stops the sound, timers and drawing.
 */
export function startHimlen(root: HTMLElement): () => void {
  const find = <T extends HTMLElement>(selector: string): T => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Himlen: ${selector} is missing`);
    return element;
  };
  const canvas = find<HTMLCanvasElement>("canvas");
  const g = canvas.getContext("2d")!;
  const land = document.createElement("canvas");
  const playButton = find<HTMLButtonElement>("[data-play]");
  const nextButton = find<HTMLButtonElement>("[data-next]");
  const title = find("[data-title]");
  const details = find("[data-details]");
  const harmony = find("[data-harmony]");
  const moodInputs = [
    ...root.querySelectorAll<HTMLInputElement>("[name=mood]"),
  ];

  const abort = new AbortController();
  const { signal } = abort;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const dark = matchMedia("(prefers-color-scheme: dark)");

  let settings = { ...loadSettings() };
  let crafts: Craft[] = [];
  let selected: Craft | null = null;
  let nextId = 0;
  let chordIndex = 0;
  let lastShift = -Infinity;
  let ringLit = -Infinity;
  let audio: Audio | null = null;
  let playing = false;
  let lastStep = performance.now();
  let spawnTimer = 0;
  let frame = 0;
  let width = 0;
  let height = 0;
  let scale = 1;
  let colors = { bg: "", fg: "", muted: "", subtle: "", accent: "" };

  const chord = () => MOODS[settings.mood][chordIndex % 4];
  const toX = (x: number) => width / 2 + x * scale;
  const toY = (y: number) => height / 2 - y * scale;

  /** Moves the number of craft of each kind one step towards the setting */
  const balance = (underway: boolean): void => {
    const kinds = [
      ["air", settings.nair, createAircraft],
      ["sea", settings.nsea, createShip],
    ] as const;
    for (const [kind, wanted, create] of kinds) {
      const present = crafts.filter((craft) => craft.kind === kind);
      if (present.length < wanted) {
        const craft = create(++nextId, underway || wanted - present.length > 1);
        if (!craft.gone) crafts.push(craft);
      } else if (present.length > wanted) {
        const farthest = present
          .filter((craft) => craft !== selected)
          .sort((a, b) => b.distance - a.distance)[0];
        crafts = crafts.filter((craft) => craft !== farthest);
      }
    }
  };

  const simulate = (): void => {
    const now = performance.now();
    const elapsed = clamp((now - lastStep) / 1000, 0, 1.5);
    lastStep = now;
    for (const craft of crafts) {
      move(craft, elapsed * settings.speed);
      craft.fade = Math.min(1, craft.fade + elapsed);
      craft.trailTimer += elapsed * settings.speed;
      if (craft.trailTimer > 4) {
        craft.trailTimer = 0;
        craft.trail.push([craft.x, craft.y]);
        if (craft.trail.length > 26) craft.trail.shift();
      }
    }
    if (selected?.gone) selected = null;
    crafts = crafts.filter((craft) => !craft.gone);
    spawnTimer += elapsed;
    if (spawnTimer > 0.7) {
      spawnTimer = 0;
      balance(false);
    }
  };

  const applyRoom = (): void => {
    if (!audio) return;
    const now = audio.context.currentTime;
    const set = (param: AudioParam, value: number) =>
      param.setTargetAtTime(value, now, 0.4);
    set(audio.wet.gain, (settings.room / 100) * 2.2);
    set(audio.echoIn.gain, (settings.tape / 100) * 0.7);
    set(audio.feedback.gain, (settings.tape / 100) * 0.72);
  };

  /** Plays the notes that are due, and changes chord when an aircraft comes close */
  const schedule = (): void => {
    if (!audio || !playing) return;
    const now = audio.context.currentTime;
    let entry = 0;
    for (const craft of crafts) {
      const loop = loopLength(craft, settings.breath);
      // The first notes come one by one, later arrivals anywhere in their loop
      craft.nextNote ??=
        now + (now < 1 ? 0.2 + entry++ * 1.9 : random(1, loop / 2));
      if (craft.nextNote - now > loop * 1.05) craft.nextNote = now + loop;
      if (now >= craft.nextNote) {
        const level = craft.kind === "air" ? settings.vair : settings.vsea;
        const solo = selected && selected !== craft ? 0.15 : 1;
        playNote(audio, craft, noteOf(craft, chord()), (level / 75) * solo);
        craft.playedAt = performance.now();
        craft.nextNote = now + loop;
      }
      const inside = craft.distance < INNER_RING;
      if (
        craft.kind === "air" &&
        inside &&
        craft.wasInside === false &&
        now - lastShift > 45
      ) {
        chordIndex++;
        lastShift = now;
        ringLit = performance.now();
      }
      craft.wasInside = inside;
    }
  };

  /** Draws the land once as a field of glyphs, like the site's other canvases */
  const drawLand = (): void => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    land.width = canvas.width;
    land.height = canvas.height;
    const l = land.getContext("2d")!;
    l.setTransform(ratio, 0, 0, ratio, 0, 0);
    l.font = `12px ${GLYPH_FONT}`;
    l.textAlign = "center";
    l.textBaseline = "middle";
    const cell = 13;
    for (let py = cell / 2; py < height; py += cell) {
      for (let px = cell / 2; px < width; px += cell * 0.8) {
        const x = (px - width / 2) / scale;
        const y = (height / 2 - py) / scale;
        const island = 1 - Math.hypot((x + 49) / 5, (y - 17) / 8);
        const inland = Math.max(x - coast(y), island * 6);
        const relief = Math.sin(x / 6 + Math.sin(y / 9) * 2) + Math.cos(y / 7);
        if (inland > 0) {
          const glyphs = inland < 2.2 ? "#" : relief > 0.7 ? "+" : ":";
          l.fillStyle = inland < 2.2 ? colors.muted : colors.subtle;
          l.fillText(relief < -1 && inland >= 2.2 ? "·" : glyphs, px, py);
        }
      }
    }
    // A quiet patch behind the runway
    l.globalCompositeOperation = "destination-out";
    l.beginPath();
    l.arc(toX(AIRPORT.x), toY(AIRPORT.y), 16, 0, TAU);
    l.fill();
  };

  const readColors = (): void => {
    const style = getComputedStyle(root);
    const read = (name: string) => style.getPropertyValue(name).trim();
    colors = {
      bg: read("--color-bg"),
      fg: read("--color-fg"),
      muted: read("--color-muted"),
      subtle: read("--color-subtle"),
      accent: read("--color-orange-text"),
    };
  };

  const resize = (): void => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    scale = (Math.min(width, height) / 2 / RANGE) * 0.96;
    if (width && height) drawLand();
  };

  const circle = (x: number, y: number, radius: number): void => {
    g.beginPath();
    g.arc(x, y, radius, 0, TAU);
  };

  /** A label on a patch of page colour, so it reads on top of the glyphs */
  const label = (text: string, x: number, y: number, color: string): void => {
    const half = g.measureText(text).width / 2 + 4;
    g.fillStyle = colors.bg;
    g.fillRect(x - half, y - 9, half * 2, 18);
    g.fillStyle = color;
    g.fillText(text, x, y);
  };

  const drawCraft = (craft: Craft, time: number): void => {
    const x = toX(craft.x);
    const y = toY(craft.y);
    const air = craft.kind === "air";
    const dim =
      (selected && selected !== craft ? 0.35 : 1) *
      craft.fade *
      (0.35 + 0.65 * edge(craft));
    g.strokeStyle = g.fillStyle = air ? colors.accent : colors.fg;

    g.globalAlpha = dim * 0.5;
    g.lineWidth = 1.5;
    g.beginPath();
    craft.trail.forEach(([tx, ty]) => g.lineTo(toX(tx), toY(ty)));
    g.lineTo(x, y);
    g.stroke();

    const age = (time - craft.playedAt) / 7000;
    if (age < 1) {
      const rings = still ? [0.4] : [age, age - 0.12];
      for (const ring of rings.filter((value) => value > 0)) {
        g.globalAlpha = (1 - age) * 0.8 * dim;
        circle(x, y, 16 + ring * (30 + closeness(craft) * 70));
        g.stroke();
      }
    }
    if (playing && audio && craft.nextNote !== null) {
      const left = craft.nextNote - audio.context.currentTime;
      const progress = 1 - clamp(left / loopLength(craft, settings.breath));
      g.globalAlpha = dim * 0.8;
      g.beginPath();
      g.arc(x, y, 19, -TAU / 4, -TAU / 4 + progress * TAU);
      g.stroke();
    }

    g.globalAlpha = dim;
    g.save();
    g.translate(x, y);
    g.rotate(craft.heading);
    if (air) tracePlane(g, 8 + craft.size * 9);
    else traceShip(g, 8 + craft.size * 12);
    // An edge in page colour lifts the shape off the glyphs
    g.strokeStyle = colors.bg;
    g.lineWidth = 3;
    g.stroke();
    g.fill();
    g.restore();

    if (selected === craft) {
      g.strokeStyle = air ? colors.accent : colors.fg;
      g.lineWidth = 2;
      circle(x, y, 25);
      g.stroke();
      const nameY = y < 50 ? y + 40 : y - 38;
      label(craft.name, clamp(x, 45, width - 45), nameY, colors.fg);
    }
    g.globalAlpha = 1;
  };

  const draw = (time: number): void => {
    g.clearRect(0, 0, width, height);
    if (land.width && land.height) g.drawImage(land, 0, 0, width, height);
    g.font = `12px ${GLYPH_FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const radius of [20, 40, 60]) {
      const lit =
        radius === INNER_RING ? clamp(1 - (time - ringLit) / 6000) : 0;
      g.strokeStyle = lit ? colors.accent : colors.fg;
      g.globalAlpha = 0.35 + lit * 0.65;
      g.lineWidth = 1 + lit * 3;
      circle(width / 2, height / 2, radius * scale);
      g.stroke();
      g.globalAlpha = 1;
      if (radius < RANGE)
        label(
          `${radius} km`,
          width / 2,
          height / 2 + radius * scale,
          colors.muted,
        );
    }
    g.save();
    g.translate(toX(AIRPORT.x), toY(AIRPORT.y));
    g.rotate(0.6);
    g.fillStyle = colors.fg;
    g.fillRect(-2, -11, 4, 22);
    g.restore();
    label("Flygplats", toX(AIRPORT.x), toY(AIRPORT.y) + 27, colors.muted);
    crafts.forEach((craft) => drawCraft(craft, time));
    g.fillStyle = colors.bg;
    circle(width / 2, height / 2, 9);
    g.fill();
    g.fillStyle = colors.fg;
    circle(width / 2, height / 2, 6);
    g.fill();
  };

  /** Writes what is being followed, or what is closest, under the map */
  const describe = (): void => {
    const craft =
      selected ?? [...crafts].sort((a, b) => a.distance - b.distance)[0];
    if (craft) {
      const direction =
        COMPASS[Math.round((Math.atan2(craft.x, craft.y) / TAU) * 8 + 8) % 8];
      title.textContent = `${selected ? "Följer" : "Närmast"}: ${craft.type} ${craft.name}`;
      details.textContent =
        `${INSTRUMENT_NAMES[instrumentOf(craft)]}, ton ${NOTES[noteOf(craft, chord()) % 12]}, ` +
        `var ${Math.round(loopLength(craft, settings.breath))}:e sekund. ` +
        `${Math.round(craft.distance)} km i ${direction}.`;
    } else {
      title.textContent = "Tom himmel, tyst hav.";
      details.textContent = "";
    }
    harmony.textContent = `Harmoni ${(chordIndex % 4) + 1} av 4: ${chord()
      .map((tone) => NOTES[tone])
      .join(" ")}`;
  };

  const select = (craft: Craft | null): void => {
    selected = craft;
    if (craft && playing && audio) craft.nextNote = audio.context.currentTime;
    describe();
  };

  const showValues = (): void => {
    const speed = settings.speed;
    const texts: globalThis.Partial<Record<Slider, string>> = {
      nair: String(settings.nair),
      nsea: String(settings.nsea),
      speed: speed === 1 ? "verkligt" : `${speed} gånger`,
    };
    for (const [name, text] of Object.entries(texts)) {
      find(`[data-value=${name}]`).textContent = text;
    }
  };

  const save = (): void => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Private browsing: the settings last for this visit only
    }
  };

  const togglePlay = (): void => {
    if (!audio) {
      audio = createAudio();
      applyRoom();
    }
    const { context, master } = audio;
    playing = !playing;
    if (playing) void context.resume();
    const now = context.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(playing ? 2.2 : 0, now, playing ? 0.8 : 0.3);
    if (!playing) {
      setTimeout(() => {
        if (!playing && context.state === "running") void context.suspend();
      }, 1600);
    }
    playButton.textContent = playing ? "Pausa" : "Spela";
  };

  playButton.addEventListener("click", togglePlay, { signal });
  nextButton.addEventListener(
    "click",
    () => {
      const ordered = [...crafts].sort((a, b) => a.id - b.id);
      const index = selected ? ordered.indexOf(selected) : -1;
      select(ordered[index + 1] ?? null);
    },
    { signal },
  );
  canvas.addEventListener(
    "click",
    (event) => {
      const box = canvas.getBoundingClientRect();
      const reach = (craft: Craft) =>
        Math.hypot(
          toX(craft.x) - event.clientX + box.left,
          toY(craft.y) - event.clientY + box.top,
        );
      const hit = [...crafts].sort((a, b) => reach(a) - reach(b))[0];
      select(hit && reach(hit) < 34 && hit !== selected ? hit : null);
    },
    { signal },
  );
  for (const input of moodInputs) {
    input.checked = input.value === settings.mood;
    input.addEventListener(
      "change",
      () => {
        settings.mood = input.value as Mood;
        describe();
        save();
      },
      { signal },
    );
  }
  for (const name of SLIDERS) {
    const input = find<HTMLInputElement>(`[name=${name}]`);
    input.value = String(settings[name]);
    input.addEventListener(
      "input",
      () => {
        settings = { ...settings, [name]: Number(input.value) };
        showValues();
        applyRoom();
        save();
      },
      { signal },
    );
  }

  const recolor = (): void => {
    readColors();
    resize();
  };
  dark.addEventListener("change", recolor, { signal });
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  recolor();

  for (let i = 0; i < 40; i++) balance(true);
  showValues();
  describe();

  const loop = (time: number): void => {
    simulate();
    draw(time);
    frame = requestAnimationFrame(loop);
  };
  frame = requestAnimationFrame(loop);
  // Timers keep the music going when the tab is in the background
  const clock = setInterval(() => {
    if (document.hidden) simulate();
    schedule();
  }, 90);
  const describer = setInterval(describe, 300);

  return () => {
    abort.abort();
    observer.disconnect();
    cancelAnimationFrame(frame);
    clearInterval(clock);
    clearInterval(describer);
    playing = false;
    void audio?.context.close();
    audio = null;
  };
}
