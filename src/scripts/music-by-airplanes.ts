/**
 * Music by Airplanes: simulated airplane around a listener, where every plane
 * repeats one note on a loop of its own length. Everything runs in the browser
 * with Web Audio, without samples or network calls.
 */

type Mood = "morning" | "dusk" | "haze";
type Instrument = "bell" | "piano" | "voice" | "strings" | "lead";
type Slider = "breath" | "room" | "tape" | "strings" | "count" | "speed";

/** What the visitor can set; remembered in localStorage */
type Settings = Record<Slider, number> & { mood: Mood };

/** Positions are in km from the listener, north is +y */
interface Plane {
  id: number;
  mode: "over" | "arr" | "dep";
  type: string;
  name: string;
  size: number;
  x: number;
  y: number;
  heading: number;
  speed: number;
  altitude: number;
  cruise: number;
  /** 1 while climbing, -1 while descending, 0 in level flight */
  climb: number;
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
const STORAGE_KEY = "music-by-airplanes";
const AIRPORT = { x: 24, y: -14 };
const GLYPH_FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const SLIDERS: Slider[] = [
  "breath",
  "room",
  "tape",
  "strings",
  "count",
  "speed",
];

/** Four chords per mood, as pitch classes. The first one is the bass. */
const MOODS: Record<Mood, number[][]> = {
  morning: [
    [0, 2, 4, 7, 11],
    [9, 0, 4, 7, 11],
    [5, 7, 9, 0, 4],
    [7, 9, 0, 2, 4],
  ],
  dusk: [
    [2, 4, 5, 9, 0],
    [10, 0, 2, 5, 9],
    [7, 9, 10, 2, 5],
    [5, 7, 9, 0, 2],
  ],
  haze: [
    [0, 2, 6, 7, 11],
    [4, 6, 7, 11, 2],
    [9, 11, 2, 4, 6],
    [2, 4, 6, 9, 11],
  ],
};

const INSTRUMENT_NAMES: Record<Instrument, string> = {
  bell: "Bell",
  piano: "Felt piano",
  voice: "Voice",
  strings: "Strings",
  lead: "Lead",
};

const AIRCRAFT = [
  {
    type: "Light aircraft",
    size: 0.05,
    altitude: [300, 1500],
    speed: [170, 250],
  },
  {
    type: "Regional plane",
    size: 0.35,
    altitude: [4000, 7000],
    speed: [430, 520],
  },
  { type: "Jet", size: 0.65, altitude: [9500, 11800], speed: [780, 880] },
  { type: "Jet", size: 0.65, altitude: [9500, 11800], speed: [780, 880] },
  { type: "Jumbo jet", size: 1, altitude: [9800, 11500], speed: [860, 920] },
];
const CALLSIGNS = ["KST", "NOR", "VIT", "LYS", "DIS"];
const COMPASS = [
  "north",
  "northeast",
  "east",
  "southeast",
  "south",
  "southwest",
  "west",
  "northwest",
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

/** Fades a plane in and out over the outermost part of the range */
const edge = (plane: Plane): number =>
  clamp((RANGE * 1.03 - plane.distance) / (RANGE * 0.12));
const closeness = (plane: Plane): number =>
  Math.pow(clamp(1 - plane.distance / RANGE), 1.1) * edge(plane);

/** The size of a plane decides its instrument */
function instrumentOf({ size }: Plane): Instrument {
  if (size < 0.1) return "bell";
  return size > 0.9 ? "voice" : "piano";
}

/** MIDI note: heading picks the chord tone and altitude the octave */
function noteOf(plane: Plane, chord: number[]): number {
  const tone = chord[Math.floor((((plane.heading / TAU + 2) % 1) * 5) % 5)];
  if (plane.altitude < 2000) return 72 + tone;
  return (plane.altitude < 8000 || plane.size > 0.9 ? 48 : 60) + tone;
}

/** Low note for the strings: the bass going down, a tone above it going up */
const stringNoteOf = (plane: Plane, chord: number[]): number =>
  36 + (plane.climb < 0 ? chord[0] : chord[3]);

/**
 * A short improvised phrase for the lead, as [MIDI note, seconds from start].
 * It moves in small steps through the chord: upwards when the plane climbs,
 * downwards when it descends, and wandering in level flight.
 */
function createPhrase(plane: Plane, chord: number[]): [number, number][] {
  const scale = [60, 72]
    .flatMap((octave) => chord.map((tone) => octave + tone))
    .sort((a, b) => a - b);
  const pace = clamp((plane.speed - 150) / 780);
  const length = Math.floor(random(3, 7));
  const last = scale.length - 1;
  let index = Math.round(last * (0.5 - plane.climb * 0.3) + random(-1, 1));
  let time = 0;
  return Array.from({ length }, () => {
    const note: [number, number] = [scale[clamp(index, 0, last)], time];
    index = clamp(
      index + (plane.climb || pick([-1, 1])) * pick([1, 1, 2]),
      0,
      last,
    );
    time += (1.5 - pace * 0.9) * pick([1, 1, 1.5, 2]);
    return note;
  });
}

/** Seconds between a plane's notes. The id keeps two loops from being equally long. */
function loopLength(plane: Plane, breath: number): number {
  const pace = clamp((plane.speed - 150) / 780);
  const own = ((plane.id * 0.618) % 1) * 8;
  return ((13 + (1 - pace) * 14 + own) * breath) / 100;
}

/** Moves a plane along its route for a number of simulated seconds */
function move(plane: Plane, seconds: number): void {
  const step = (plane.speed / 3600) * seconds;
  const dx = AIRPORT.x - plane.x;
  const dy = AIRPORT.y - plane.y;
  const toAirport = Math.hypot(dx, dy);
  if (plane.mode === "arr") {
    plane.heading = Math.atan2(dx, dy);
    plane.altitude = 60 + toAirport * 62;
    plane.speed = 240 + toAirport * 5;
    plane.climb = -1;
    if (toAirport < 1) plane.gone = true;
  }
  if (plane.mode === "dep") {
    plane.altitude = Math.min(80 + toAirport * 150, plane.cruise);
    plane.speed = clamp(280 + toAirport * 14, 280, 860);
    plane.climb = plane.altitude < plane.cruise ? 1 : 0;
  }
  plane.x += Math.sin(plane.heading) * step;
  plane.y += Math.cos(plane.heading) * step;
  plane.distance = Math.hypot(plane.x, plane.y);
  if (plane.distance > RANGE * 1.03) plane.gone = true;
}

const newPlane = (values: globalThis.Partial<Plane>): Plane => ({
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
  climb: 0,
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

/** A new plane at the edge, or somewhere along its route when underway */
function createPlane(id: number, underway: boolean): Plane {
  const model = pick(AIRCRAFT);
  const mode =
    model.size < 0.1
      ? "over"
      : pick<Plane["mode"]>(["over", "over", "arr", "dep"]);
  const angle = random(0, TAU);
  const altitude = random(model.altitude[0], model.altitude[1]);
  const plane = newPlane({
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
    Object.assign(plane, { ...AIRPORT, heading: angle });
  } else {
    plane.x = Math.sin(angle) * RANGE;
    plane.y = Math.cos(angle) * RANGE;
    const target =
      mode === "arr" ? AIRPORT : { x: random(-32, 32), y: random(-32, 32) };
    plane.heading = Math.atan2(target.x - plane.x, target.y - plane.y);
  }
  if (underway) {
    const steps = (Math.random() * 2 * RANGE * 3600) / plane.speed / 8;
    for (let i = 0; i < steps && !plane.gone; i++) move(plane, 8);
  }
  return plane;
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
  plane: Plane,
  instrument: Instrument,
  midi: number,
  volume: number,
): void {
  const start = context.currentTime + 0.03;
  const pitch = 440 * Math.pow(2, (midi - 69) / 12);
  // The lead stays in front wherever its plane is
  const near = Math.max(closeness(plane), instrument === "lead" ? 0.7 : 0);

  const levels: Record<Instrument, number> = {
    bell: 0.3,
    piano: 0.5,
    voice: 1.1,
    strings: 0.6,
    lead: 0.62,
  };
  const out = new GainNode(context, {
    gain: volume * (0.12 + 0.88 * near) * edge(plane) * levels[instrument],
  });
  const pan = new StereoPannerNode(context, {
    pan: clamp(plane.x / RANGE, -0.85, 0.85),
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

  if (instrument === "lead") {
    const breath = lowpass(pitch * 3 + 400);
    breath.connect(out);
    tone("sine", [1, 0.55], [0.22, 0.5, 4.5], breath);
    tone("triangle", [1.002, 0.22], [0.35, 0.4, 3.5], breath);
    tone("sine", [2.001, 0.1], [0.5, 0.2, 2.5], breath);
  } else if (instrument === "bell") {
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
    // Climbing planes open up late in the stroke, descending ones close early
    const peak = plane.climb > 0 ? 8 : 4;
    bow.frequency.linearRampToValueAtTime(
      plane.climb > 0 ? 680 : 440,
      start + peak,
    );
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

/** Traces an airplane seen from above, nose up */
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

const defaults: Settings = {
  mood: "morning",
  breath: 100,
  room: 65,
  tape: 45,
  strings: 65,
  count: 8,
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
export function startMusicByAirplanes(root: HTMLElement): () => void {
  const find = <T extends HTMLElement>(selector: string): T => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Music by Airplanes: ${selector} is missing`);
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
  let planes: Plane[] = [];
  let selected: Plane | null = null;
  let nextId = 0;
  let chordIndex = 0;
  let lastShift = -Infinity;
  let ringLit = -Infinity;
  let audio: Audio | null = null;
  let playing = false;
  let lastStep = performance.now();
  let spawnTimer = 0;
  /** Notes left in the lead phrase, as [MIDI note, audio time] */
  let phrase: [number, number][] = [];
  let nextPhrase = 0;
  let frame = 0;
  let width = 0;
  let height = 0;
  let scale = 1;
  let colors = { bg: "", fg: "", muted: "", subtle: "", accent: "" };

  const chord = () => MOODS[settings.mood][chordIndex % 4];
  const toX = (x: number) => width / 2 + x * scale;
  const toY = (y: number) => height / 2 - y * scale;

  /** Moves the number of planes one step towards the setting */
  const balance = (underway: boolean): void => {
    const missing = settings.count - planes.length;
    if (missing > 0) {
      const plane = createPlane(++nextId, underway || missing > 1);
      if (!plane.gone) planes.push(plane);
    } else if (missing < 0) {
      const farthest = planes
        .filter((plane) => plane !== selected)
        .sort((a, b) => b.distance - a.distance)[0];
      planes = planes.filter((plane) => plane !== farthest);
    }
  };

  const simulate = (): void => {
    const now = performance.now();
    const elapsed = clamp((now - lastStep) / 1000, 0, 1.5);
    lastStep = now;
    for (const plane of planes) {
      move(plane, elapsed * settings.speed);
      plane.fade = Math.min(1, plane.fade + elapsed);
      plane.trailTimer += elapsed * settings.speed;
      if (plane.trailTimer > 4) {
        plane.trailTimer = 0;
        plane.trail.push([plane.x, plane.y]);
        if (plane.trail.length > 26) plane.trail.shift();
      }
    }
    // The lead passes to the nearest plane when its own leaves
    if (selected?.gone) {
      const [heir] = planes
        .filter((plane) => !plane.gone)
        .sort((a, b) => a.distance - b.distance);
      select(heir ?? null);
    }
    planes = planes.filter((plane) => !plane.gone);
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

  /** Lets the chosen plane play its phrase, then rest before the next one */
  const playLead = (current: Audio, now: number): void => {
    if (!selected) return;
    if (!phrase.length && now >= nextPhrase) {
      phrase = createPhrase(selected, chord()).map(([note, at]) => [
        note,
        now + at,
      ]);
      const end = phrase[phrase.length - 1][1];
      nextPhrase = end + (random(4, 9) * settings.breath) / 100;
    }
    while (phrase.length && now >= phrase[0][1]) {
      const [note] = phrase.shift()!;
      playNote(current, selected, "lead", note, 1);
      selected.playedAt = performance.now();
    }
  };

  /** Plays the notes that are due, and changes chord when a plane comes close */
  const schedule = (): void => {
    if (!audio || !playing) return;
    const now = audio.context.currentTime;
    playLead(audio, now);
    let entry = 0;
    for (const plane of planes) {
      const loop = loopLength(plane, settings.breath);
      // The first notes come one by one, later arrivals anywhere in their loop
      plane.nextNote ??=
        now + (now < 1 ? 0.2 + entry++ * 1.9 : random(1, loop / 2));
      if (plane.nextNote - now > loop * 1.05) plane.nextNote = now + loop;
      if (now >= plane.nextNote) {
        playNote(audio, plane, instrumentOf(plane), noteOf(plane, chord()), 1);
        if (plane.climb !== 0 && settings.strings > 0) {
          const level = settings.strings / 75;
          playNote(
            audio,
            plane,
            "strings",
            stringNoteOf(plane, chord()),
            level,
          );
        }
        plane.playedAt = performance.now();
        plane.nextNote = now + loop;
      }
      const inside = plane.distance < INNER_RING;
      if (inside && plane.wasInside === false && now - lastShift > 45) {
        chordIndex++;
        lastShift = now;
        ringLit = performance.now();
      }
      plane.wasInside = inside;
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

  const drawPlane = (plane: Plane, time: number): void => {
    const x = toX(plane.x);
    const y = toY(plane.y);
    const dim = plane.fade * (0.35 + 0.65 * edge(plane));
    g.strokeStyle = g.fillStyle = colors.accent;

    g.globalAlpha = dim * 0.5;
    g.lineWidth = 1.5;
    g.beginPath();
    plane.trail.forEach(([tx, ty]) => g.lineTo(toX(tx), toY(ty)));
    g.lineTo(x, y);
    g.stroke();

    const age = (time - plane.playedAt) / 7000;
    if (age < 1) {
      const rings = still ? [0.4] : [age, age - 0.12];
      for (const ring of rings.filter((value) => value > 0)) {
        g.globalAlpha = (1 - age) * 0.8 * dim;
        circle(x, y, 16 + ring * (30 + closeness(plane) * 70));
        g.stroke();
      }
    }
    if (playing && audio && plane.nextNote !== null) {
      const left = plane.nextNote - audio.context.currentTime;
      const progress = 1 - clamp(left / loopLength(plane, settings.breath));
      g.globalAlpha = dim * 0.8;
      g.beginPath();
      g.arc(x, y, 19, -TAU / 4, -TAU / 4 + progress * TAU);
      g.stroke();
    }

    if (plane.climb !== 0) {
      g.globalAlpha = dim * 0.7;
      g.setLineDash([2, 4]);
      circle(x, y, 23);
      g.stroke();
      g.setLineDash([]);
    }

    g.globalAlpha = dim;
    g.save();
    g.translate(x, y);
    g.rotate(plane.heading);
    tracePlane(g, 8 + plane.size * 9);
    // An edge in page colour lifts the shape off the glyphs
    g.strokeStyle = colors.bg;
    g.lineWidth = 3;
    g.stroke();
    g.fill();
    g.restore();

    if (selected === plane) {
      g.strokeStyle = colors.accent;
      g.lineWidth = 2;
      circle(x, y, 28);
      g.stroke();
      const nameY = y < 50 ? y + 40 : y - 38;
      label(plane.name, clamp(x, 45, width - 45), nameY, colors.fg);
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
    label("Airport", toX(AIRPORT.x), toY(AIRPORT.y) + 27, colors.muted);
    planes.forEach((plane) => drawPlane(plane, time));
    g.fillStyle = colors.bg;
    circle(width / 2, height / 2, 9);
    g.fill();
    g.fillStyle = colors.fg;
    circle(width / 2, height / 2, 6);
    g.fill();
  };

  /** Writes what is being followed, or what is closest, under the map */
  const describe = (): void => {
    const plane =
      selected ?? [...planes].sort((a, b) => a.distance - b.distance)[0];
    if (plane) {
      const direction =
        COMPASS[Math.round((Math.atan2(plane.x, plane.y) / TAU) * 8 + 8) % 8];
      const strings =
        plane.climb === 0
          ? ""
          : ` and strings, ${plane.climb > 0 ? "climbing" : "descending"}`;
      title.textContent = `${selected ? "Lead" : "Nearest"}: ${plane.type} ${plane.name}`;
      details.textContent =
        `${INSTRUMENT_NAMES[instrumentOf(plane)]}${strings}. ` +
        `${NOTES[noteOf(plane, chord()) % 12]} every ${Math.round(loopLength(plane, settings.breath))} seconds, ` +
        `${Math.round(plane.distance)} km ${direction}.`;
    } else {
      title.textContent = "Empty sky.";
      details.textContent = "";
    }
    harmony.textContent = `Chord ${(chordIndex % 4) + 1} of 4: ${chord()
      .map((tone) => NOTES[tone])
      .join(" ")}`;
  };

  const select = (plane: Plane | null): void => {
    selected = plane;
    phrase = [];
    nextPhrase = 0;
    describe();
  };

  const showValues = (): void => {
    const speed = settings.speed;
    const texts = {
      count: String(settings.count),
      speed: speed === 1 ? "real time" : `${speed} times`,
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
    playButton.textContent = playing ? "Pause" : "Play";
  };

  playButton.addEventListener("click", togglePlay, { signal });
  nextButton.addEventListener(
    "click",
    () => {
      const ordered = [...planes].sort((a, b) => a.id - b.id);
      const index = selected ? ordered.indexOf(selected) : -1;
      select(ordered[index + 1] ?? null);
    },
    { signal },
  );
  canvas.addEventListener(
    "click",
    (event) => {
      const box = canvas.getBoundingClientRect();
      const reach = (plane: Plane) =>
        Math.hypot(
          toX(plane.x) - event.clientX + box.left,
          toY(plane.y) - event.clientY + box.top,
        );
      const hit = [...planes].sort((a, b) => reach(a) - reach(b))[0];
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
