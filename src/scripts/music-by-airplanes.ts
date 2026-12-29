import { coastRings } from "../data/oresund-coast";

/**
 * Music by Airplanes: the aircraft around Malmö, where every plane repeats one
 * note on a loop of its own length. Positions come from /api/planes, or from a
 * simulation. All sound is made in the browser with Web Audio, without samples.
 */

type Traffic = "live" | "simulated";
type Mood = "morning" | "dusk" | "haze";
type Instrument = "kalimba" | "piano" | "voice" | "strings" | "lead" | "answer";
type Slider = "breath" | "room" | "tape" | "strings" | "count";

/** What the visitor can set; remembered in localStorage */
type Settings = Record<Slider, number> & { mood: Mood; traffic: Traffic };

/** A plane as /api/planes describes it */
interface Report {
  id: string;
  name: string;
  category: string;
  lat: number;
  lon: number;
  /** Degrees */
  heading: number;
  /** km/h */
  speed: number;
  /** Metres */
  altitude: number;
  /** Feet per minute */
  climb: number;
  /** When the position was measured, in epoch milliseconds */
  time: number;
}

interface Airport {
  city: string;
  lat: number;
  lon: number;
}

/** The leg a plane is flying */
interface Route {
  from: Airport;
  to: Airport;
}

/** Positions are in km from the listener, north is +y */
interface Plane {
  id: number;
  mode: "over" | "arr" | "dep" | "wander" | "live";
  /** Identity in the live data */
  hex: string;
  /** What is left to glide towards the latest live position, in km */
  drift: { x: number; y: number };
  type: string;
  name: string;
  route: Route | null;
  size: number;
  x: number;
  y: number;
  heading: number;
  speed: number;
  altitude: number;
  cruise: number;
  /** 1 while climbing, -1 while descending, 0 in level flight */
  climb: number;
  /** 1 while turning right, -1 while turning left, 0 straight ahead */
  turn: number;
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

/** Where a note is heard: -1 to 1 from left to right, and 0 to 1 in closeness */
interface Place {
  pan: number;
  near: number;
  /** 0 near the ground to 1 at cruising height: more room, less of the plane itself */
  air: number;
  /** Fades notes from planes at the edge of the range */
  presence: number;
}

/** Peak level, then seconds of attack, hold and release */
type Partial = [ratio: number, level: number];
type Envelope = [attack: number, hold: number, release: number];

const RANGE = 150;
const INNER_RING = 50;
const HOME = { lat: 55.605, lon: 13 };
const KM_PER_DEGREE = 111.2;
/** Seconds between requests for live positions, while playing and while silent */
const POLL_PLAYING = 30;
const POLL_SILENT = 300;
/** Simulated planes fly this many times faster than real ones */
const SIMULATED_SPEED = 3;
const TAU = Math.PI * 2;
const STORAGE_KEY = "music-by-airplanes";
const COPENHAGEN: Airport = { city: "Copenhagen", lat: 55.618, lon: 12.656 };
/** Copenhagen Airport on the map */
const AIRPORT = { x: -21.6, y: 1.4 };
/** Destinations for the simulated planes */
const CITIES: Airport[] = [
  { city: "Oslo", lat: 60.19, lon: 11.1 },
  { city: "Stockholm", lat: 59.65, lon: 17.92 },
  { city: "Helsinki", lat: 60.32, lon: 24.96 },
  { city: "Warsaw", lat: 52.17, lon: 20.97 },
  { city: "Vienna", lat: 48.11, lon: 16.57 },
  { city: "Istanbul", lat: 41.28, lon: 28.75 },
  { city: "Munich", lat: 48.35, lon: 11.79 },
  { city: "Rome", lat: 41.8, lon: 12.25 },
  { city: "Paris", lat: 49.01, lon: 2.55 },
  { city: "London", lat: 51.47, lon: -0.45 },
  { city: "Madrid", lat: 40.47, lon: -3.56 },
  { city: "Reykjavik", lat: 63.99, lon: -22.61 },
  { city: "New York", lat: 40.64, lon: -73.78 },
  { city: "Bangkok", lat: 13.69, lon: 100.75 },
  { city: "Tokyo", lat: 35.77, lon: 140.39 },
];
const GLYPH_FONT = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
const NOTES = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
const SLIDERS: Slider[] = ["breath", "room", "tape", "strings", "count"];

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
  kalimba: "Kalimba",
  piano: "Felt piano",
  voice: "Voice",
  strings: "Strings",
  lead: "Lead",
  answer: "Answer",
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

const radians = (degrees: number): number => (degrees / 360) * TAU;
const EAST_SCALE = KM_PER_DEGREE * Math.cos(radians(HOME.lat));

/** Great-circle distance in km between two places */
function distanceBetween(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const [lat1, lat2] = [radians(a.lat), radians(b.lat)];
  const h =
    Math.sin((lat2 - lat1) / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(radians(b.lon - a.lon) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial great-circle direction from one place to another, in radians from north */
function bearing(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const [lat1, lat2] = [radians(a.lat), radians(b.lat)];
  const east = radians(b.lon - a.lon);
  return Math.atan2(
    Math.sin(east) * Math.cos(lat2),
    Math.cos(lat1) * Math.sin(lat2) -
      Math.sin(lat1) * Math.cos(lat2) * Math.cos(east),
  );
}

/** Latitude and longitude of a plane on the map */
const positionOf = ({ x, y }: { x: number; y: number }) => ({
  lat: HOME.lat + y / KM_PER_DEGREE,
  lon: HOME.lon + x / EAST_SCALE,
});

/** How far apart two directions are, from 0 to half a turn */
const turnBetween = (a: number, b: number): number =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/**
 * The leg of a flight that fits where the plane is. Callsigns get reused, so a
 * leg that would be a long detour, or that lies behind the plane, is dropped.
 */
function findLeg(plane: Plane, airports: Airport[]): Route | null {
  const here = positionOf(plane);
  const legs = airports.slice(1).map((to, index) => {
    const from = airports[index];
    const direct = distanceBetween(from, to);
    const flown = distanceBetween(from, here);
    const left = distanceBetween(here, to);
    const away = turnBetween(plane.heading, bearing(here, to)) > TAU / 4;
    // Close to an airport planes circle, so their heading says little there
    const lost = away && flown > 80 && left > 80;
    return { from, to, detour: flown + left - direct, direct, lost };
  });
  const best = legs
    .filter(({ detour, direct, lost }) => !lost && detour < 80 + direct * 0.15)
    .sort((a, b) => a.detour - b.detour)[0];
  return best ? { from: best.from, to: best.to } : null;
}

/** A likely city for a simulated plane in the given direction */
const cityTowards = (place: { x: number; y: number }, heading: number) =>
  [...CITIES].sort(
    (a, b) =>
      turnBetween(heading, bearing(positionOf(place), a)) -
      turnBetween(heading, bearing(positionOf(place), b)),
  )[0];

/** Fades a plane in and out over the outermost part of the range */
const edge = (plane: Plane): number =>
  clamp((RANGE * 1.03 - plane.distance) / (RANGE * 0.12));
const closeness = (plane: Plane): number =>
  Math.pow(clamp(1 - plane.distance / RANGE), 1.1) * edge(plane);

const isLight = ({ size }: Plane): boolean => size < 0.1;

/** The size of a plane decides its instrument */
function instrumentOf(plane: Plane): Instrument {
  const { size } = plane;
  if (isLight(plane)) return "kalimba";
  return size > 0.9 ? "voice" : "piano";
}

/** MIDI note: heading picks the chord tone, and the smaller the plane the higher the octave */
function noteOf(plane: Plane, chord: number[]): number {
  const tone = chord[Math.floor((((plane.heading / TAU + 2) % 1) * 5) % 5)];
  if (isLight(plane)) return 84 + tone;
  if (plane.size < 0.5) return 72 + tone;
  return (plane.size > 0.9 ? 48 : 60) + tone;
}

/**
 * Light aircraft play a small figure instead of one note, as [MIDI note, seconds
 * from start]. It runs up the chord in a right turn, down in a left turn and
 * rocks between two notes straight ahead. Helicopters flutter on one note.
 */
function createFigure(plane: Plane, chord: number[]): [number, number][] {
  const first = noteOf(plane, chord);
  if (plane.type === "Helicopter") {
    return Array.from({ length: 7 }, (_, index) => [first, index * 0.105]);
  }
  const scale = [72, 84, 96]
    .flatMap((octave) => chord.map((tone) => octave + tone))
    .sort((a, b) => a - b);
  const start = scale.indexOf(first);
  const steps = plane.turn
    ? [0, 1, 2, 3, 4].map((step) => step * plane.turn)
    : [0, 2, 0, 2];
  let time = 0;
  return steps.slice(0, Math.floor(random(3, 6))).map((step) => {
    const note: [number, number] = [
      scale[clamp(start + step, 0, scale.length - 1)],
      time,
    ];
    time += random(0.15, 0.24);
    return note;
  });
}

/**
 * The answer from a plane's destination. Every city has its own chord tone, and
 * the farther away it is, the later and softer the answer.
 */
function answerFrom(plane: Plane, { to }: Route, chord: number[]) {
  const here = positionOf(plane);
  const distance = distanceBetween(here, to);
  // 0 for a plane that is landing, 1 on the other side of the earth
  const far = clamp(Math.log10(Math.max(distance, 20) / 20) / 2.7);
  const letters = [...to.city].reduce(
    (sum, letter, index) => sum + letter.charCodeAt(0) * (index + 1),
    0,
  );
  return {
    midi: 72 + chord[letters % chord.length],
    delay: 0.7 + far * 6.3,
    volume: 1 - far * 0.55,
    place: {
      pan: Math.sin(bearing(here, to)) * 0.85,
      near: 0.55 * (1 - far),
      air: 0.6,
      presence: edge(plane),
    },
  };
}

/** Planes on their way up or down get strings, except those too light to carry them */
const hasStrings = (plane: Plane): boolean =>
  plane.climb !== 0 && !isLight(plane);

/** Low note for the strings: the bass going down, a tone above it going up */
const stringNoteOf = (plane: Plane, chord: number[]): number =>
  (plane.size < 0.5 ? 48 : 36) + (plane.climb < 0 ? chord[0] : chord[3]);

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
    plane.speed = clamp(240 + toAirport * 5, 240, 780);
    plane.climb = -1;
    if (toAirport < 1) plane.gone = true;
  }
  if (plane.mode === "dep") {
    plane.altitude = Math.min(80 + toAirport * 150, plane.cruise);
    plane.speed = clamp(280 + toAirport * 14, 280, 860);
    plane.climb = plane.altitude < plane.cruise ? 1 : 0;
  }
  if (plane.mode === "wander") {
    if (Math.random() < seconds / 60) plane.turn = pick([-1, 0, 0, 1]);
    plane.heading += (plane.turn * seconds * TAU) / 400;
  }
  plane.x += Math.sin(plane.heading) * step;
  plane.y += Math.cos(plane.heading) * step;
  plane.distance = Math.hypot(plane.x, plane.y);
  if (plane.distance > RANGE * 1.03) plane.gone = true;
}

const newPlane = (values: globalThis.Partial<Plane>): Plane => ({
  id: 0,
  mode: "over",
  hex: "",
  drift: { x: 0, y: 0 },
  type: "",
  name: "",
  route: null,
  size: 0,
  x: 0,
  y: 0,
  heading: 0,
  speed: 0,
  altitude: 0,
  cruise: 0,
  climb: 0,
  turn: 0,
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
      ? "wander"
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
      mode === "arr" ? AIRPORT : { x: random(-80, 80), y: random(-80, 80) };
    plane.heading = Math.atan2(target.x - plane.x, target.y - plane.y);
  }
  if (model.size > 0.1) {
    const behind = cityTowards(plane, plane.heading + TAU / 2);
    plane.route = {
      from: mode === "dep" ? COPENHAGEN : behind,
      to: mode === "arr" ? COPENHAGEN : cityTowards(plane, plane.heading),
    };
  }
  if (underway) {
    const steps = (Math.random() * 2 * RANGE * 3600) / plane.speed / 8;
    for (let i = 0; i < steps && !plane.gone; i++) move(plane, 8);
  }
  return plane;
}

/** Type and size from the ADS-B category, or a guess when a plane sends none */
function classify({ category, speed, altitude }: Report): {
  type: string;
  size: number;
} {
  if (category === "A7") return { type: "Helicopter", size: 0.05 };
  if (category === "A5") return { type: "Wide-body jet", size: 1 };
  if (category === "A2") return { type: "Regional plane", size: 0.35 };
  if (category === "A3" || category === "A4")
    return { type: "Jet", size: 0.65 };
  const slow = speed < 330 && altitude < 4000;
  return category || slow
    ? { type: "Light aircraft", size: 0.05 }
    : { type: "Jet", size: 0.65 };
}

/** Where a reported plane should be right now, given its heading and speed */
function locate(report: Report): { x: number; y: number } {
  const age = clamp((Date.now() - report.time) / 1000, 0, 120);
  const travelled = (report.speed / 3600) * age;
  const heading = radians(report.heading);
  return {
    x: (report.lon - HOME.lon) * EAST_SCALE + Math.sin(heading) * travelled,
    y: (report.lat - HOME.lat) * KM_PER_DEGREE + Math.cos(heading) * travelled,
  };
}

/** The parts of a plane that every live report updates */
const readReport = (report: Report) => ({
  ...classify(report),
  name: report.name,
  heading: radians(report.heading),
  speed: report.speed,
  altitude: report.altitude,
  climb: Math.abs(report.climb) < 300 ? 0 : Math.sign(report.climb),
});

/** A plane's own notes are heard from where it is on the map */
const placeOf = (plane: Plane): Place => ({
  pan: clamp(plane.x / RANGE, -0.85, 0.85),
  near: closeness(plane),
  air: clamp(plane.altitude / 11000),
  presence: edge(plane),
});

/** Builds the tape, echo and room that all notes pass through */
function createAudio(): Audio {
  // Larger buffers than for games: a short delay is fine, crackles are not
  const context = new AudioContext({ latencyHint: "playback" });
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

  // A six second room that gets darker as it rings out
  const impulse = context.createBuffer(2, rate * 6, rate);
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

  // Evens out busy moments. The ceiling after it leaves normal levels untouched
  // and only rounds off what would otherwise clip.
  const compressor = new DynamicsCompressorNode(context, {
    threshold: -24,
    knee: 20,
    ratio: 4,
    attack: 0.02,
    release: 0.5,
  });
  const linear = 0.8;
  const ceiling = new WaveShaperNode(context, {
    curve: Float32Array.from({ length: 8193 }, (_, i) => {
      const input = i / 4096 - 1;
      const over = Math.max(0, Math.abs(input) - linear);
      const rounded =
        Math.min(Math.abs(input), linear) + 0.12 * Math.tanh(over / 0.12);
      return Math.sign(input) * rounded;
    }),
  });

  bus.connect(wow).connect(warm).connect(master);
  send.connect(room).connect(wet).connect(master);
  warm.connect(echoIn).connect(echo).connect(echoTone);
  echoTone.connect(feedback).connect(echo);
  echoTone.connect(master);
  echoTone.connect(send);
  master
    .connect(compressor)
    .connect(gain(0.5))
    .connect(ceiling)
    .connect(context.destination);

  return { context, master, bus, send, wet, echoIn, feedback };
}

/** Plays one note. The nodes stop and disconnect by themselves. */
function playNote(
  { context, bus, send }: Audio,
  instrument: Instrument,
  midi: number,
  volume: number,
  { pan: side, near: closeBy, air, presence }: Place,
  { climb = 0, delay = 0, size = 0.65 } = {},
): void {
  const start = context.currentTime + 0.06 + delay;
  const pitch = 440 * Math.pow(2, (midi - 69) / 12);
  // The lead stays in front wherever its plane is
  const near = Math.max(closeBy, instrument === "lead" ? 0.7 : 0);

  const levels: Record<Instrument, number> = {
    kalimba: 0.34,
    piano: 0.5,
    voice: 1.1,
    strings: 0.6,
    lead: 0.62,
    answer: 0.42,
  };
  const out = new GainNode(context, {
    gain: volume * (0.12 + 0.88 * near) * presence * levels[instrument],
  });
  const pan = new StereoPannerNode(context, {
    pan: side,
  });
  const dry = new GainNode(context, {
    gain: (0.25 + 0.65 * near) * (1.15 - 0.45 * air),
  });
  const wet = new GainNode(context, {
    gain: (0.9 - 0.35 * near) * (0.75 + 0.35 * air),
  });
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
  } else if (instrument === "answer") {
    // A glass tone without attack, so it reads as a reply and not a new plane
    tone("sine", [1, 0.5], [0.5, 0.1, 5]);
    tone("sine", [1.004, 0.3], [0.9, 0.1, 4]);
    tone("sine", [3.002, 0.05], [0.3, 0, 1.5]);
  } else if (instrument === "kalimba") {
    tone("sine", [1, 0.55], [0.004, 0, 2.2]);
    tone("triangle", [1.001, 0.12], [0.004, 0, 0.9]);
    tone("sine", [2.76, 0.1], [0.003, 0, 0.5]);
    tone("sine", [5.4, 0.05], [0.002, 0, 0.16]);
  } else if (instrument === "piano") {
    // A smaller plane gets a shorter ring and less body
    const ring = 0.4 + size * 0.9;
    const body = clamp(size * 1.5);
    const felt = lowpass(pitch * 5 + 300);
    felt.frequency.setValueAtTime(pitch * 5 + 300, start);
    felt.frequency.setTargetAtTime(pitch * 1.6 + 150, start, 0.6);
    felt.connect(out);
    tone("sine", [1, 0.62], [0.012, 0, 8 * ring], felt);
    tone("sine", [2, 0.26 * body], [0.012, 0, 5 * ring], felt);
    tone("sine", [3.003, 0.12], [0.012, 0, 3 * ring], felt);
    tone("sine", [4.01, 0.06], [0.012, 0, 2 * ring], felt);
    tone("triangle", [0.998, 0.2 * body], [0.02, 0, 6 * ring], felt);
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
    const peak = climb > 0 ? 8 : 4;
    bow.frequency.linearRampToValueAtTime(climb > 0 ? 680 : 440, start + peak);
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
  traffic: "live",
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
  const title = find("[data-title]");
  const details = find("[data-details]");
  const harmony = find("[data-harmony]");
  const notice = find("[data-notice]");
  const trafficInputs = [
    ...root.querySelectorAll<HTMLInputElement>("[name=traffic]"),
  ];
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
  let lastShift = 0;
  let ringLit = -Infinity;
  let audio: Audio | null = null;
  let playing = false;
  let lastStep = performance.now();
  let spawnTimer = 0;
  /** Notes left in the lead phrase, as [MIDI note, audio time] */
  let phrase: [number, number][] = [];
  let nextPhrase = 0;
  /** The latest live planes, or null before the first answer and when it fails */
  let reports: Report[] | null = null;
  let lastPoll = -Infinity;
  /** Airports per callsign, kept while they are on their way as well */
  const lookups = new Map<string, Promise<Airport[]>>();
  /** Whether the first live request is still on its way */
  let waiting = settings.traffic === "live";
  let frame = 0;
  let width = 0;
  let height = 0;
  let scale = 1;
  let colors = { bg: "", fg: "", muted: "", subtle: "", accent: "" };

  const chord = () => MOODS[settings.mood][chordIndex % 4];
  const toX = (x: number) => width / 2 + x * scale;
  const toY = (y: number) => height / 2 - y * scale;

  /** Simulated planes also stand in when the live data does not answer */
  const isLive = (): boolean =>
    settings.traffic === "live" && (waiting || reports !== null);

  /** Looks up where a plane is going, once per callsign and visit */
  const findRoute = async (plane: Plane): Promise<void> => {
    const { name } = plane;
    if (!name) {
      plane.route = null;
      return;
    }
    let lookup = lookups.get(name);
    if (!lookup) {
      lookup = fetch(`/api/route/${encodeURIComponent(name)}`, { signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((answer) => answer?.airports ?? [])
        .catch(() => []);
      lookups.set(name, lookup);
    }
    const airports = await lookup;
    if (plane.name === name) plane.route = findLeg(plane, airports);
  };

  /** A live plane that is not on the map yet, from anywhere in range */
  const createLivePlane = (): Plane | null => {
    const present = new Set(planes.map((plane) => plane.hex));
    const report = pick(
      (reports ?? []).filter((candidate) => {
        const { x, y } = locate(candidate);
        return !present.has(candidate.id) && Math.hypot(x, y) < RANGE;
      }),
    );
    if (!report) return null;
    const plane = newPlane({
      id: ++nextId,
      mode: "live",
      hex: report.id,
      ...readReport(report),
      ...locate(report),
    });
    move(plane, 0);
    void findRoute(plane);
    return plane;
  };

  /** Moves the number of planes one step towards the setting */
  const balance = (underway: boolean): void => {
    const missing = settings.count - planes.length;
    if (missing > 0) {
      const plane = isLive()
        ? createLivePlane()
        : createPlane(++nextId, underway || missing > 1);
      if (plane && !plane.gone) planes.push(plane);
    } else if (missing < 0) {
      const farthest = planes
        .filter((plane) => plane !== selected)
        .sort((a, b) => b.distance - a.distance)[0];
      planes = planes.filter((plane) => plane !== farthest);
    }
  };

  /** Removes every plane; notes that are sounding ring out */
  const clearSky = (): void => {
    planes = [];
    selected = null;
  };

  /** Steers the planes on the map towards a new set of live reports */
  const receive = (next: Report[]): void => {
    reports = next;
    const byId = new Map(next.map((report) => [report.id, report]));
    for (const plane of planes) {
      const report = byId.get(plane.hex);
      if (report) {
        const { x, y } = locate(report);
        const before = plane.heading;
        Object.assign(plane, readReport(report));
        const turned = Math.sin(plane.heading - before);
        plane.turn = Math.abs(turned) < 0.15 ? 0 : Math.sign(turned);
        void findRoute(plane);
        plane.drift = { x: x - plane.x, y: y - plane.y };
      } else {
        plane.gone = true;
      }
    }
  };

  const showNotice = (): void => {
    if (settings.traffic === "simulated") {
      notice.textContent = "Made-up planes over the real map.";
    } else if (waiting) {
      notice.textContent = "Fetching planes.";
    } else if (reports === null) {
      notice.textContent =
        "The live data is not answering, so these planes are simulated.";
    } else {
      const { length } = reports;
      const sky = `${length} ${length === 1 ? "plane" : "planes"} in the air within ${RANGE} km.`;
      notice.textContent =
        length < 4 ? `${sky} Quiet skies make quiet music.` : sky;
    }
  };

  /** Fetches live positions when it is time, more often while playing */
  const poll = async (): Promise<void> => {
    const now = performance.now();
    const pause = playing ? POLL_PLAYING : POLL_SILENT;
    const due = now - lastPoll > pause * 1000;
    if (settings.traffic !== "live" || !due || (document.hidden && !playing)) {
      return;
    }
    lastPoll = now;
    let next: Report[] | null = null;
    try {
      const response = await fetch("/api/planes", { signal });
      if (response.ok) next = (await response.json()).planes ?? null;
    } catch {
      // Handled like an answer without planes
    }
    if (signal.aborted || settings.traffic !== "live") return;
    // Simulated and live planes never share the sky
    if (waiting || (next === null) !== (reports === null)) clearSky();
    waiting = false;
    if (next) receive(next);
    else reports = null;
    for (let i = 0; i < 20; i++) balance(true);
    showNotice();
    describe();
  };

  const simulate = (): void => {
    const now = performance.now();
    const elapsed = clamp((now - lastStep) / 1000, 0, 1.5);
    lastStep = now;
    for (const plane of planes) {
      const seconds = elapsed * (plane.mode === "live" ? 1 : SIMULATED_SPEED);
      const glide = 1 - Math.exp(-elapsed / 4);
      plane.x += plane.drift.x * glide;
      plane.y += plane.drift.y * glide;
      plane.drift.x *= 1 - glide;
      plane.drift.y *= 1 - glide;
      move(plane, seconds);
      plane.fade = Math.min(1, plane.fade + elapsed);
      plane.trailTimer += seconds;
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
      playNote(current, "lead", note, 1, placeOf(selected));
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
        const place = placeOf(plane);
        const { size } = plane;
        const instrument = instrumentOf(plane);
        const notes: [number, number][] = isLight(plane)
          ? createFigure(plane, chord())
          : [[noteOf(plane, chord()), 0]];
        notes.forEach(([midi, delay], index) => {
          // The first note of a figure carries it, the rest trail off
          const level = 1 - Math.min(index, 4) * 0.13;
          playNote(audio!, instrument, midi, level, place, { delay, size });
        });
        if (hasStrings(plane) && settings.strings > 0) {
          const { climb } = plane;
          const level = settings.strings / 75;
          const low = stringNoteOf(plane, chord());
          playNote(audio, "strings", low, level, place, { climb });
        }
        if (plane.route) {
          const answer = answerFrom(plane, plane.route, chord());
          const { midi, volume, delay } = answer;
          playNote(audio, "answer", midi, volume, answer.place, { delay });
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
    // A quiet sky still moves on, just more slowly
    if (now - lastShift > 240) {
      chordIndex++;
      lastShift = now;
    }
  };

  /** Draws the land once as a field of glyphs, like the site's other canvases */
  const drawLand = (): void => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    land.width = canvas.width;
    land.height = canvas.height;
    const l = land.getContext("2d")!;
    l.setTransform(ratio, 0, 0, ratio, 0, 0);
    l.font = `9px ${GLYPH_FONT}`;
    l.textAlign = "center";
    l.textBaseline = "middle";
    const across = 8;
    const down = 10;
    const coastline = new Path2D();
    for (const ring of coastRings) {
      ring.split(" ").forEach((pair, index) => {
        const [x, y] = pair.split(",").map(Number);
        if (index === 0) coastline.moveTo(toX(x), toY(y));
        else coastline.lineTo(toX(x), toY(y));
      });
      coastline.closePath();
    }
    // Tested in page pixels, not in the scaled ones the glyphs are drawn with
    const tester = document.createElement("canvas").getContext("2d")!;
    // Outside the map counts as land, so its edge is not drawn as a shore
    const isLand = (px: number, py: number): boolean =>
      px < 0 ||
      py < 0 ||
      px > width ||
      py > height ||
      tester.isPointInPath(coastline, px, py, "evenodd");
    for (let py = down / 2; py < height; py += down) {
      for (let px = across / 2; px < width; px += across) {
        if (!isLand(px, py)) continue;
        const shore = !(
          isLand(px - across, py) &&
          isLand(px + across, py) &&
          isLand(px, py - down) &&
          isLand(px, py + down)
        );
        const x = px / 38;
        const y = py / 38;
        const relief = Math.sin(x + Math.sin(y * 0.8) * 2) + Math.cos(y);
        const inland = relief > 0.7 ? "+" : relief < -1 ? "·" : ":";
        l.fillStyle = shore ? colors.muted : colors.subtle;
        l.fillText(shore ? "#" : inland, px, py);
      }
    }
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

    if (hasStrings(plane)) {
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

    g.globalAlpha = 1;
  };

  /** Marks the lead on top of all other planes: where it is, and where it is going */
  const drawLead = (plane: Plane): void => {
    const x = toX(plane.x);
    const y = toY(plane.y);
    g.strokeStyle = colors.accent;
    if (plane.route) {
      const { to } = plane.route;
      const direction = bearing(positionOf(plane), to);
      const reach = Math.min(
        distanceBetween(positionOf(plane), to) * scale,
        width + height,
      );
      if (reach > 34) {
        g.lineWidth = 1;
        g.setLineDash([1, 5]);
        g.beginPath();
        g.moveTo(x + Math.sin(direction) * 30, y - Math.cos(direction) * 30);
        g.lineTo(
          x + Math.sin(direction) * reach,
          y - Math.cos(direction) * reach,
        );
        g.stroke();
        g.setLineDash([]);
      }
    }
    g.lineWidth = 2;
    circle(x, y, 28);
    g.stroke();
    const lines = [plane.name || plane.type];
    if (plane.route) {
      lines.push(`${plane.route.from.city} → ${plane.route.to.city}`);
    }
    const half =
      Math.max(...lines.map((line) => g.measureText(line).width)) / 2;
    const middle = clamp(x, half + 8, Math.max(half + 8, width - half - 8));
    const top =
      y < 40 + lines.length * 18 ? y + 42 : y - 20 - lines.length * 18;
    lines.forEach((line, index) =>
      label(line, middle, top + index * 18, colors.fg),
    );
  };

  const draw = (time: number): void => {
    g.clearRect(0, 0, width, height);
    if (land.width && land.height) g.drawImage(land, 0, 0, width, height);
    g.font = `12px ${GLYPH_FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const radius of [50, 100, 150]) {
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
    g.fillRect(-1.5, -7, 3, 14);
    g.restore();

    planes.forEach((plane) => drawPlane(plane, time));
    g.fillStyle = colors.bg;
    circle(width / 2, height / 2, 9);
    g.fill();
    g.fillStyle = colors.fg;
    circle(width / 2, height / 2, 6);
    g.fill();
    if (selected) drawLead(selected);
  };

  /** Writes what is being followed, or what is closest, under the map */
  const describe = (): void => {
    const plane =
      selected ?? [...planes].sort((a, b) => a.distance - b.distance)[0];
    if (plane) {
      const direction =
        COMPASS[Math.round((Math.atan2(plane.x, plane.y) / TAU) * 8 + 8) % 8];
      let manner = "";
      if (hasStrings(plane)) {
        manner = ` and strings, ${plane.climb > 0 ? "climbing" : "descending"}`;
      } else if (isLight(plane) && plane.turn) {
        manner = `, turning ${plane.turn > 0 ? "right" : "left"}`;
      }
      title.textContent =
        `${selected ? "Lead" : "Nearest"}: ${plane.type} ${plane.name}`.trim();
      const route = plane.route
        ? `${plane.route.from.city} to ${plane.route.to.city}. `
        : "";
      details.textContent =
        `${route}${INSTRUMENT_NAMES[instrumentOf(plane)]}${manner}. ` +
        `${NOTES[noteOf(plane, chord()) % 12]} every ${Math.round(loopLength(plane, settings.breath))} seconds, ` +
        `${Math.round(plane.distance)} km ${direction}.`;
    } else {
      title.textContent = waiting && isLive() ? "Looking up." : "Empty sky.";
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
    find("[data-value=count]").textContent = String(settings.count);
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
    master.gain.setTargetAtTime(playing ? 1.1 : 0, now, playing ? 0.8 : 0.3);
    if (!playing) {
      setTimeout(() => {
        if (!playing && context.state === "running") void context.suspend();
      }, 1600);
    }
    playButton.textContent = playing ? "Pause" : "Play";
  };

  playButton.addEventListener("click", togglePlay, { signal });
  canvas.addEventListener(
    "keydown",
    (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (event.key === "Escape") select(null);
      if (!step || !planes.length) return;
      event.preventDefault();
      const ordered = [...planes].sort((a, b) => a.x - b.x);
      const start = selected ? ordered.indexOf(selected) : step > 0 ? -1 : 0;
      select(ordered.at((start + step) % ordered.length) ?? null);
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
  for (const input of trafficInputs) {
    input.checked = input.value === settings.traffic;
    input.addEventListener(
      "change",
      () => {
        settings.traffic = input.value as Traffic;
        waiting = settings.traffic === "live";
        reports = null;
        lastPoll = -Infinity;
        clearSky();
        for (let i = 0; i < 40; i++) balance(true);
        void poll();
        showNotice();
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
  showNotice();
  describe();
  void poll();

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
  const describer = setInterval(() => {
    describe();
    void poll();
  }, 300);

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
