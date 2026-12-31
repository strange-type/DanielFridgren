import { coastRings } from "../data/oresund-coast";
import { createPlayer, type Player } from "./airplanes-player";
import { melodyOf, numbersOf, stepsFrom } from "./airplanes-melody";
import {
  BAR,
  STEP,
  breathOf,
  chordAt,
  conduct,
  fadeOf,
  figureNote,
  groupAt,
  stageOf,
  soloNotes,
  startSection,
  stringNotes,
  strokeNotes,
  type Layer,
  type Piece,
} from "./airplanes-pulse";
import {
  LEAD_NEAR,
  TAU,
  clamp,
  createAudio,
  partOfTurn,
  playNote,
  random,
  setRoom,
  startScene,
  type Audio,
  type Desk,
  type Instrument,
  type Place,
} from "./airplanes-sound";

/**
 * Music by Airplanes: the aircraft around Malmö, where every plane repeats one
 * note on a loop of its own length. Positions come from /api/planes, or from a
 * simulation. The sounds are in airplanes-sound.ts.
 */

type Traffic = "live" | "simulated";
export type Mood = "morning" | "dusk" | "pulse";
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
  /** Degrees per second to the right, when the plane sends it */
  turn: number | null;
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
export interface Plane {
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
  /** When the plane plays in the current section of the Pulse mood */
  layer: Layer | null;
}

const RANGE = 150;
const INNER_RING = 50;
const HOME = { lat: 55.605, lon: 13 };
const KM_PER_DEGREE = 111.2;
/** Seconds between requests for live positions, while playing and while silent */
const POLL_PLAYING = 90;
const POLL_SILENT = 300;
/** Seconds of music written ahead while hidden, when phones slow down the page */
const HIDDEN_LEAD_TIME = 10;
/** The same for the pulse while visible, since a late note is heard there */
const PULSE_LEAD_TIME = 0.3;
/** Simulated planes fly this many times faster than real ones */
const SIMULATED_SPEED = 3;
/** Milliseconds between drawings of the map, while playing and while silent */
const DRAW_PLAYING = 33;
const DRAW_SILENT = 100;
const STORAGE_KEY = "music-by-airplanes";
export const COPENHAGEN: Airport = {
  city: "Copenhagen",
  lat: 55.618,
  lon: 12.656,
};
/** Copenhagen Airport on the map */
const AIRPORT = { x: -21.6, y: 1.4 };
/** Destinations for the simulated planes */
export const CITIES: Airport[] = [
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
export const NOTES = [
  "C",
  "C♯",
  "D",
  "D♯",
  "E",
  "F",
  "F♯",
  "G",
  "G♯",
  "A",
  "A♯",
  "B",
];
const SLIDERS: Slider[] = ["breath", "room", "tape", "strings", "count"];

/** The chords of each mood, as five pitch classes. The first one is the bass. */
export const MOODS: Record<Mood, number[][]> = {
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
  // Eleven chords from the same seven notes, so that each shares most with the next
  pulse: [
    [11, 1, 2, 4, 6],
    [4, 11, 1, 2, 6],
    [6, 9, 11, 1, 4],
    [8, 11, 1, 4, 6],
    [9, 11, 1, 4, 8],
    [2, 9, 11, 1, 6],
    [1, 4, 6, 8, 11],
    [6, 8, 9, 1, 4],
    [4, 6, 8, 11, 1],
    [2, 4, 6, 9, 1],
    [11, 2, 4, 6, 9],
  ],
};

export const INSTRUMENT_NAMES: Record<Instrument, string> = {
  kalimba: "Kalimba",
  piano: "Felt piano",
  voice: "Voice",
  marimba: "Marimba",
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
export function noteOf(plane: Plane, chord: number[]): number {
  const tone = chord[Math.floor(partOfTurn(plane.heading) * chord.length)];
  if (isLight(plane)) return 84 + tone;
  if (plane.size < 0.5) return 72 + tone;
  return (plane.size > 0.9 ? 48 : 60) + tone;
}

/** Seconds between the notes of a melody, of which the call sign picks one at a time */
const GAPS: Partial<Record<Instrument, number[]>> = {
  kalimba: [0.19, 0.19, 0.38],
  piano: [0.6, 0.9, 1.35],
  voice: [2.6, 3.4],
};

/**
 * The short melody a plane repeats in the calm moods, as [MIDI note, seconds from
 * start]. The heading picks the first note and the call sign the rest. Light
 * aircraft go mostly up in a right turn and down in a left, the others mostly up in
 * a climb and down in a descent. Helicopters flutter on one note.
 */
export function createMelody(
  plane: Plane,
  chord: number[],
): [number, number][] {
  const first = noteOf(plane, chord);
  if (plane.type === "Helicopter") {
    return Array.from({ length: 7 }, (_, index) => [first, index * 0.105]);
  }
  const part = instrumentOf(plane);
  const next = numbersOf(plane, `${part} rhythm`);
  const length = { kalimba: 4 + next(2), voice: 2 }[part as string];
  const octave = first - (first % 12);
  const scale = stepsFrom([octave - 12, octave, octave + 12], chord);
  const start = scale.indexOf(first);
  const steps = melodyOf(plane, part, {
    length: length ?? 2 + next(3),
    low: start - 3,
    high: start + 4,
    direction: isLight(plane) ? plane.turn : plane.climb,
    start,
  });
  const gaps = GAPS[part]!;
  let time = 0;
  return steps.map((step) => {
    const note: [number, number] = [scale[step], time];
    time += gaps[next(gaps.length)] * random(0.96, 1.04);
    return note;
  });
}

/**
 * The answer from a plane's destination. Every city has its own chord tone, and
 * the farther away it is, the later and softer the answer.
 */
export function answerFrom(plane: Plane, { to }: Route, chord: number[]) {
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
 * A phrase of the plane's own for the lead, as [MIDI note, seconds from start]. It
 * has two, a question and an answer, and plays them by turns. They move in small
 * steps through the chord, mostly up when the plane climbs and down when it
 * descends, and faster the faster it flies.
 */
function createPhrase(
  plane: Plane,
  chord: number[],
  turn = 0,
): [number, number][] {
  const scale = stepsFrom([60, 72], chord);
  const pace = clamp((plane.speed - 150) / 780);
  const part = `lead ${turn % 2}`;
  const next = numbersOf(plane, `${part} rhythm`);
  const steps = melodyOf(plane, part, {
    length: 4 + next(3),
    low: 0,
    high: scale.length - 1,
    direction: plane.climb,
  });
  let time = 0;
  return steps.map((step) => {
    const note: [number, number] = [scale[step], time];
    time += (1.5 - pace * 0.9) * [1, 1, 1.5, 2][next(4)] * random(0.97, 1.03);
    return note;
  });
}

/** Seconds between a plane's notes. The id keeps two loops from being equally long. */
function loopLength(plane: Plane, breath: number): number {
  const pace = clamp((plane.speed - 150) / 780);
  const own = ((plane.id * 0.618) % 1) * 2;
  return ((13 + (1 - pace) * 20 + own) * breath) / 100;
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

export const newPlane = (values: globalThis.Partial<Plane>): Plane => ({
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
  layer: null,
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
  // A0 means that the plane does not say what it is
  const known = category !== "" && category !== "A0";
  const slow = speed < 330 && altitude < 4000;
  return known || slow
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
export const placeOf = (plane: Plane): Place => ({
  pan: clamp(plane.x / RANGE, -1, 1),
  near: closeness(plane),
  air: clamp(plane.altitude / 11000),
  presence: edge(plane),
});

/** Bars after a plane comes in before its long notes follow, and its answer */
const BREATHS_AFTER = 4;
const ANSWER_AFTER = 6;
/** Bars that the answer from a city goes on */
const ANSWER_BARS = 4;

/** One pulse of the Pulse mood, and what goes for all who play on it */
interface Beat {
  audio: Audio;
  piece: Piece;
  chord: number[];
  /** The chord after this one, for the signal */
  following: number[];
  count: number;
  /** When it sounds, in the time of the audio */
  at: number;
  /** The volume of the strings, from 0 to 100 */
  strings: number;
}

/**
 * The pulse that never stops: the two largest planes take every other note each.
 * The bass moves between two notes, and trades places when the grouping changes.
 */
function playPulse(
  { audio, piece, chord, count, at }: Beat,
  planes: Plane[],
): void {
  const players = [...planes]
    .sort((a, b) => b.size - a.size || a.id - b.id)
    .slice(0, 2);
  const player = players[count % 2] ?? players[0];
  if (!player) return;
  const place = { ...placeOf(player), near: 0.5, presence: 1 };
  const pulse = count - piece.from;
  const group = groupAt(piece, count);
  const accent = (pulse % BAR) % group === 0;
  const part = count % 2 && players.length > 1 ? "piano" : "marimba";
  // Two notes of the chord on the beat, and two others off it
  for (const tone of count % 2 ? [4, 1] : [2, 3]) {
    const midi = 52 + ((chord[tone] + 8) % 12);
    playNote(audio, part, midi, accent ? 0.85 : 0.58, place, {
      at,
      staccato: true,
    });
  }
  if (!accent) return;
  const bars = group === 3 ? 2 : 1;
  const second = Math.floor(pulse / BAR / bars) % 2 === (group === 3 ? 1 : 0);
  const bass = 40 + ((chord[second ? 3 : 0] + 8) % 12);
  playNote(audio, "marimba", bass, 0.95, place, { at });
}

/**
 * Plays one plane's layer on one pulse: its voice in the canon, notes repeated for
 * as long as a breath lasts, and the answer from its city.
 */
function playLayer(
  { audio, piece, chord, count, at, strings }: Beat,
  plane: Plane,
  planes: Plane[],
): void {
  const stage = stageOf(plane, count);
  if (!plane.layer || !stage) return;
  const place = placeOf(plane);
  const fade = fadeOf(plane, count);
  const opening = piece.section === 0;
  const bar = Math.floor((count - plane.layer.from) / BAR);
  const own = count + plane.id;
  const short = { at, staccato: true };

  if (!opening) {
    const pulse = (count - piece.from) % BAR;
    const midi = figureNote(plane, chord, pulse, stage);
    if (midi !== null) {
      const volume = 1.25 * fade * random(0.9, 0.95);
      playNote(audio, "marimba", midi, volume, place, { at });
    }
  }

  // Light planes only breathe in the opening, where nobody plays the figure
  const breathes = opening || (!isLight(plane) && bar >= BREATHS_AFTER);
  const stringed = hasStrings(plane);
  if (breathes && (stringed || own % 2 === 0)) {
    const volume = 1.4 * fade * breathOf(plane, piece, count);
    if (volume > 0.02 && stringed) {
      const notes = stringNotes(plane, planes, piece, chord, count);
      const level = (volume * strings) / 75 / Math.sqrt(notes.length || 1);
      if (level) {
        for (const midi of notes) {
          playNote(audio, "strings", midi, level, place, short);
        }
      }
    } else if (volume > 0.02) {
      const register = isLight(plane) ? 72 : 60;
      const midi = register + chord[plane.layer.rank % chord.length];
      playNote(audio, "voice", midi, volume, place, short);
    }
  }

  if (!opening && plane.route && own % 3 === 0) {
    const answer = answerFrom(plane, plane.route, chord);
    // The farther away the city, the later it comes in
    const since = bar - ANSWER_AFTER - Math.round(answer.delay / (BAR * STEP));
    if (since >= 0 && since < ANSWER_BARS) {
      const volume = answer.volume * fade * (1 - since / ANSWER_BARS);
      playNote(audio, "answer", answer.midi, volume, answer.place, short);
    }
  }
}

/** The places in the bar and steps in the coming chord of the signal to move on */
const SIGNAL = [
  [0, 4],
  [3, 2],
  [6, 3],
  [8, 0],
];

/** The signal, like the vibraphone's, from the plane that came close */
function playSignal({ audio, piece, following, count, at }: Beat): void {
  const { cue, signal } = piece;
  if (cue === null || !signal || count >= cue + BAR) return;
  const note = SIGNAL.find(([at]) => at === count - cue);
  if (!note) return;
  const place = { ...placeOf(signal), near: 0.8, presence: 1 };
  const midi = 72 + [...following].sort((a, b) => a - b)[note[1]];
  playNote(audio, "answer", midi, 1, place, { at, staccato: true });
}

/**
 * Plays what a plane has to say on one instrument. The strings have a volume of
 * their own, from 0 to 100, and wait is in seconds. Strings and lead can be
 * played staccato, as in the Pulse mood. Returns the notes that were started.
 */
export function playPart(
  audio: Audio,
  part: Instrument,
  plane: Plane,
  chord: number[],
  strings: number,
  wait = 0,
  staccato = false,
): (GainNode | null)[] {
  const place = placeOf(plane);
  const { size, climb } = plane;
  if (part === "strings") {
    if (staccato) {
      // Two bars of their own rhythm
      return Array.from({ length: 2 * BAR }, (_, pulse) =>
        strokeNotes(plane, chord, pulse).map((midi) =>
          playNote(audio, part, midi, strings / 75 / Math.SQRT2, place, {
            delay: wait + pulse * STEP,
            staccato,
          }),
        ),
      ).flat();
    }
    const low = stringNoteOf(plane, chord);
    return [
      playNote(audio, part, low, strings / 75, place, { climb, delay: wait }),
    ];
  }
  if (part === "answer") {
    if (!plane.route) return [];
    const answer = answerFrom(plane, plane.route, chord);
    const { midi, volume, delay } = answer;
    return [
      playNote(audio, part, midi, volume, answer.place, {
        delay: wait + delay,
      }),
    ];
  }
  if (part === "lead") {
    if (staccato) {
      // Two bars of the solo, after it has become whole
      return Array.from({ length: 2 * BAR }, (_, pulse) => {
        const notes = soloNotes(plane, chord, pulse + 2 * BAR, pulse % BAR);
        const delay = wait + pulse * STEP;
        return (
          notes &&
          playNote(audio, part, notes[0], 1, place, { delay, staccato })
        );
      });
    }
    return createPhrase(plane, chord).map(([midi, delay]) =>
      playNote(audio, part, midi, 1, place, { delay: wait + delay }),
    );
  }
  if (part === "marimba") {
    // One bar of the figure
    return Array.from({ length: 12 }, (_, pulse) => {
      const midi = figureNote(plane, chord, pulse);
      const delay = wait + pulse * STEP;
      return midi !== null && playNote(audio, part, midi, 1, place, { delay });
    }).filter((note) => note !== false);
  }
  return createMelody(plane, chord).map(([midi, delay], index) => {
    // The first note of a melody carries it, the rest trail off
    const level = 1 - Math.min(index, 4) * 0.13;
    return playNote(audio, part, midi, level, place, {
      delay: wait + delay,
      size,
    });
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

export const defaults: Settings = {
  mood: "pulse",
  breath: 100,
  room: 65,
  tape: 45,
  strings: 65,
  count: 8,
  traffic: "live",
};

/** Stored settings, or nothing when there are none or storage is blocked */
function readStored(): Partial<Settings> {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
    return stored.mood in MOODS ? stored : {};
  } catch {
    return {};
  }
}

/**
 * Starts the piece inside its root element, with the sounds on the given desk.
 * Returns a function that stops the sound, timers and drawing.
 */
export function startMusicByAirplanes(
  root: HTMLElement,
  desk?: Desk,
): () => void {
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
  const harmony = root.querySelector("[data-harmony]");
  const notice = find("[data-notice]");
  const announcement = find("[data-announcement]");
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

  // Only what can be set on this page: the studio's choices stay in the studio
  const controls = [...SLIDERS, "mood", "traffic"].filter((name) =>
    root.querySelector(`[name=${name}]`),
  );
  const pickControls = (values: Partial<Settings>): Partial<Settings> =>
    Object.fromEntries(
      Object.entries(values).filter(([name]) => controls.includes(name)),
    );
  let settings: Settings = { ...defaults, ...pickControls(readStored()) };
  let planes: Plane[] = [];
  let selected: Plane | null = null;
  let nextId = 0;
  let chordIndex = 0;
  let lastShift = 0;
  /** Where the calm moods were in their chords when Pulse took over */
  let calmIndex = 0;
  /** Where the Pulse mood is, and the next pulse to play */
  let piece: Piece | null = null;
  let nextPulse = 0;
  let ringLit = -Infinity;
  let audio: Audio | null = null;
  let player: Player | null = null;
  let playing = false;
  let lastStep = performance.now();
  let spawnTimer = 0;
  /** Notes left in the lead phrase, as [MIDI note, audio time] */
  let phrase: [number, number][] = [];
  let nextPhrase = 0;
  let phrases = 0;
  /** The pulse where the lead's marimba came in, in the Pulse mood */
  let leadFrom: number | null = null;
  /** The latest live planes, or null before the first answer and when it fails */
  let reports: Report[] | null = null;
  let lastPoll = -Infinity;
  /** Airports per callsign, kept while they are on their way as well */
  const lookups = new Map<string, Promise<Airport[]>>();
  /** Whether the first live request is still on its way */
  let waiting = settings.traffic === "live";
  let frame = 0;
  let lastDraw = -Infinity;
  /** Whether any of the map is on screen */
  let visible = true;
  let width = 0;
  let height = 0;
  let scale = 1;
  let colors = { bg: "", fg: "", muted: "", subtle: "", accent: "" };

  const chords = () => MOODS[settings.mood];
  const chord = () => chords()[chordIndex % chords().length];
  const isPulse = () => settings.mood === "pulse";
  /** Seconds between a plane's notes in the calm moods */
  const loopOf = (plane: Plane): number => loopLength(plane, settings.breath);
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
        // Without a turn rate, the change since the last report has to do
        const turned = Math.sin(plane.heading - before);
        plane.turn =
          report.turn === null
            ? Math.sign(Math.abs(turned) < 0.15 ? 0 : turned)
            : Math.sign(Math.abs(report.turn) < 0.5 ? 0 : report.turn);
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
    if (audio) setRoom(audio, settings.room, settings.tape);
  };

  /** Crossfades to the chosen mood, where the planes come in right away */
  const changeScene = (): void => {
    phrase = [];
    nextPhrase = 0;
    leadFrom = null;
    for (const plane of planes) {
      plane.layer = null;
      plane.nextNote = null;
    }
    piece = null;
    if (!audio) return;
    startScene(audio);
    applyRoom();
    const now = audio.context.currentTime;
    lastShift = now;
    if (isPulse()) return;
    planes.forEach((plane, index) => {
      plane.nextNote = now + 0.05 + index * 0.35 + random(0, 0.3);
    });
  };

  /**
   * Lets the chosen plane play its phrase, then rest before the next one. Notes
   * that are due before the horizon are written now.
   */
  const playLead = (current: Audio, now: number, horizon: number): void => {
    if (!selected) return;
    if (!phrase.length && horizon >= nextPhrase) {
      const start = Math.max(now, nextPhrase);
      phrase = createPhrase(selected, chord(), phrases++).map(([note, at]) => [
        note,
        start + at,
      ]);
      const end = phrase[phrase.length - 1][1];
      nextPhrase = end + (random(4, 9) * settings.breath) / 100;
    }
    while (phrase.length && horizon >= phrase[0][1]) {
      const [note, at] = phrase.shift()!;
      const delay = Math.max(0, at - now);
      playNote(current, "lead", note, 1, placeOf(selected), {
        delay,
      });
      selected.playedAt = performance.now();
    }
  };

  /** The solo in the Pulse mood lays a rhythm of its own over the others */
  const playSolo = ({ audio, piece, chord, count, at }: Beat): void => {
    if (!selected) return;
    const place = (count - piece.from) % BAR;
    // From the bar it came in on, so that the melody follows the bars
    leadFrom ??= count - place;
    const notes = soloNotes(selected, chord, count - leadFrom, place);
    if (!notes) return;
    // In front wherever the plane is
    const from = placeOf(selected);
    from.near = Math.max(from.near, LEAD_NEAR);
    playNote(audio, "lead", notes[0], 1.25, from, { at, staccato: true });
    playNote(audio, "marimba", notes[1], random(1.1, 1.15), from, { at });
    selected.playedAt = performance.now();
  };

  /** Plays the Pulse mood up to the horizon, one pulse at a time */
  const playPiece = (current: Audio, now: number, horizon: number): void => {
    const all = chords();
    if (!piece) {
      nextPulse = Math.ceil(now / STEP);
      piece = startSection(0, nextPulse, planes, all.length);
    }
    if (nextPulse * STEP < now - 0.1) {
      // After a hiccup it goes on from the next bar instead of catching up
      const bars = Math.ceil((now / STEP - piece.from) / BAR);
      nextPulse = piece.from + bars * BAR;
    }
    for (; nextPulse * STEP <= horizon; nextPulse++) {
      const count = nextPulse;
      if ((count - piece.from) % BAR === 0) {
        piece = conduct(piece, planes, count, all.length);
        chordIndex = chordAt(piece, count);
        if (piece.cue === count) ringLit = performance.now();
      }
      const beat: Beat = {
        audio: current,
        piece,
        chord: chord(),
        following: all[(chordIndex + 1) % all.length],
        count,
        at: count * STEP,
        strings: settings.strings,
      };
      playPulse(beat, planes);
      playSignal(beat);
      playSolo(beat);
      for (const plane of planes) {
        playLayer(beat, plane, planes);
        const played = count - (plane.layer?.from ?? Infinity);
        if (played >= 0 && played % (4 * BAR) === 0) {
          plane.playedAt = performance.now();
        }
      }
    }
  };

  /** Plays a plane's note in the calm moods, when its loop has come around */
  const playLoop = (
    current: Audio,
    plane: Plane,
    now: number,
    ahead: number,
    nextEntry: () => number,
  ): void => {
    const loop = loopOf(plane);
    // The first notes come one by one, later arrivals anywhere in their loop
    plane.nextNote ??=
      now + (now < 1 ? 0.2 + nextEntry() * 1.9 : random(1, loop / 2));
    if (plane.nextNote - now > loop * 1.05 + ahead) plane.nextNote = now + loop;
    if (now + ahead < plane.nextNote) return;
    const wait = Math.max(0, plane.nextNote - now);
    const parts: Instrument[] = [instrumentOf(plane)];
    if (hasStrings(plane) && settings.strings > 0) parts.push("strings");
    if (plane.route) parts.push("answer");
    for (const part of parts) {
      playPart(current, part, plane, chord(), settings.strings, wait);
    }
    plane.playedAt = performance.now();
    plane.nextNote = now + wait + loop;
  };

  /** Plays the notes that are due, and changes chord when a plane comes close */
  const schedule = (): void => {
    if (!audio || !playing) return;
    const now = audio.context.currentTime;
    const lead = isPulse() ? PULSE_LEAD_TIME : 0;
    const ahead = document.hidden ? HIDDEN_LEAD_TIME : lead;
    if (isPulse()) playPiece(audio, now, now + ahead);
    else playLead(audio, now, now + ahead);
    let entry = 0;
    for (const plane of planes) {
      if (!isPulse()) playLoop(audio, plane, now, ahead, () => entry++);
      const inside = plane.distance < INNER_RING;
      if (inside && plane.wasInside === false) {
        if (isPulse()) {
          // The signal to move on, when the section has come far enough
          if (piece?.section && piece.cue === null) piece.signal = plane;
        } else if (now - lastShift > 45) {
          chordIndex++;
          lastShift = now;
          ringLit = performance.now();
        }
      }
      plane.wasInside = inside;
    }
    // A quiet sky still moves on, just more slowly
    if (!isPulse() && now - lastShift > 240) {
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
    lastDraw = -Infinity;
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
    if (playing && audio) {
      const now = audio.context.currentTime;
      const { nextNote } = plane;
      // How far the plane has come in its loop, or in its figure in the Pulse mood
      const waited =
        nextNote === null ? 0 : 1 - clamp((nextNote - now) / loopOf(plane));
      const progress = isPulse()
        ? stageOf(plane, Math.floor(now / STEP)) / 4
        : waited;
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
      const count = Math.floor((audio?.context.currentTime ?? 0) / STEP);
      const layers = planes.filter((one) => stageOf(one, count)).length;
      const part = piece?.section
        ? `Section ${piece.section} of ${chords().length}`
        : "Opening";
      const rhythm = isPulse()
        ? `${part}, ${layers} of ${planes.length} planes playing`
        : `Melody from ${NOTES[noteOf(plane, chord()) % 12]} every ${Math.round(loopOf(plane))} seconds`;
      details.textContent =
        `${route}${INSTRUMENT_NAMES[isPulse() ? "marimba" : instrumentOf(plane)]}${manner}. ` +
        `${rhythm}, ` +
        `${Math.round(plane.distance)} km ${direction}.`;
    } else {
      title.textContent = waiting && isLive() ? "Looking up." : "Empty sky.";
      details.textContent = "";
    }
    if (harmony) {
      harmony.textContent = `Chord ${(chordIndex % chords().length) + 1} of ${chords().length}: ${chord()
        .map((tone) => NOTES[tone])
        .join(" ")}`;
    }
  };

  const select = (plane: Plane | null): void => {
    selected = plane;
    phrase = [];
    phrases = 0;
    nextPhrase = 0;
    leadFrom = null;
    lastDraw = -Infinity;
    describe();
  };

  /** Reads the choice of lead aloud in screen readers */
  const announce = (): void => {
    announcement.textContent = selected
      ? `${title.textContent}. ${details.textContent}`
      : "No lead.";
  };

  const showValues = (): void => {
    const count = root.querySelector("[data-value=count]");
    if (count) count.textContent = String(settings.count);
  };

  const save = (): void => {
    try {
      const stored = { ...readStored(), ...pickControls(settings) };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // Private browsing: the settings last for this visit only
    }
  };

  const togglePlay = (): void => {
    if (!audio) {
      audio = createAudio(desk);
      player = createPlayer(audio, (wanted) => {
        if (wanted !== playing) togglePlay();
      });
      applyRoom();
    }
    const { context, master } = audio;
    playing = !playing;
    if (playing) void context.resume();
    player?.setPlaying(playing);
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
  document.addEventListener(
    "visibilitychange",
    () => {
      // Writes ahead before the phone slows down, and wakes up after an interruption
      if (document.hidden) schedule();
      else if (playing) void audio?.context.resume();
    },
    { signal },
  );
  canvas.addEventListener(
    "keydown",
    (event) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (event.key === "Escape") {
        select(null);
        announce();
      }
      if (!step || !planes.length) return;
      event.preventDefault();
      const ordered = [...planes].sort((a, b) => a.x - b.x);
      const start = selected ? ordered.indexOf(selected) : step > 0 ? -1 : 0;
      select(ordered.at((start + step) % ordered.length) ?? null);
      announce();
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
        const wasPulse = isPulse();
        settings.mood = input.value as Mood;
        if (wasPulse !== isPulse()) {
          // The calm moods go on from the chord where they were left
          if (isPulse()) calmIndex = chordIndex;
          chordIndex = isPulse() ? 0 : calmIndex;
        }
        changeScene();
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
    const input = root.querySelector<HTMLInputElement>(`[name=${name}]`);
    if (!input) continue;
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
    frame = requestAnimationFrame(loop);
    // A few milliseconds of slack, since frames do not come exactly on time
    if (time - lastDraw < (playing ? DRAW_PLAYING : DRAW_SILENT) - 4) return;
    lastDraw = time;
    simulate();
    draw(time);
  };
  // The map rests while it is scrolled out of view
  const sight = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    cancelAnimationFrame(frame);
    if (visible) frame = requestAnimationFrame(loop);
  });
  sight.observe(canvas);
  // Timers keep the music going when the map is out of view or the tab in the background
  const clock = setInterval(() => {
    if (document.hidden || !visible) simulate();
    schedule();
  }, 90);
  const describer = setInterval(() => {
    describe();
    void poll();
  }, 300);

  return () => {
    abort.abort();
    observer.disconnect();
    sight.disconnect();
    cancelAnimationFrame(frame);
    clearInterval(clock);
    clearInterval(describer);
    playing = false;
    player?.stop();
    player = null;
    void audio?.context.close();
    audio = null;
  };
}
