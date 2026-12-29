import { clamp, partOfTurn } from "./airplanes-sound";
import type { Plane } from "./music-by-airplanes";

/**
 * The Pulse mood, after Steve Reich: all planes play the same figure in the same
 * fast pulse, each from its own place in it. They come in one at a time and lie
 * in layers on top of each other, then leave in the same order. A plane slides
 * ahead of the others while it plays.
 */

/** Seconds between the notes of the pulse, and pulses per bar */
export const STEP = 0.15;
export const BAR = 12;
/** Bars between two planes that come in, and between two that leave */
const ENTRY_BARS = 2;
/** Bars in which all the layers sound together */
const FULL_BARS = 8;
/** Bars that a new round overlaps the end of the last one */
const OVERLAP_BARS = 4;

/** The figure, as steps in the chord from low to high. Null rests. */
const FIGURE = [4, 2, null, 3, 1, null, 3, 4, null, 2, null, 1];
/** The order in which notes join the figure while a plane climbs */
const ENTRIES = [0, 6, 3, 9, 1, 7, 4, 11];

/** A span in the piece, in pulses counted from the start of it */
export interface Span {
  from: number;
  to: number;
}

/** One layer: the figure from one plane, for as long as it takes part */
export interface Wave {
  /** The pulse it starts on, counted from the start of the piece */
  first: number;
  /** How many pulses it lasts */
  steps: number;
  /** Where in the figure pulse 0 is, for this plane */
  offset: number;
  /** The bars in which the plane slides one pulse ahead */
  slides: number[];
  /** The next pulse to play in the figure, counted from the start of the wave */
  next: number;
  /** The next pulse for the parts that stay in place, counted the same way */
  steady: number;
}

/** A pulse for the parts that stay in place, like the strings */
export interface Pulse {
  /** Counted from the start of the piece */
  count: number;
  /** Bars since the wave started */
  bar: number;
  /** How far the wave has faded in or out, from 0 to 1 */
  fade: number;
  time: number;
}

/** When each of a number of planes comes in and leaves, and when to start over */
export function createRound(
  from: number,
  count: number,
): { spans: Span[]; next: number } {
  const length = ((count - 1) * ENTRY_BARS + FULL_BARS) * BAR;
  const spans = Array.from({ length: count }, (_, index) => {
    const start = from + index * ENTRY_BARS * BAR;
    return { from: start, to: start + length };
  });
  const end = spans[count - 1].to;
  return { spans, next: end - OVERLAP_BARS * BAR };
}

/** The marimba that goes with the lead for as long as a plane has it */
export interface Ostinato {
  /** The pulse it starts on, counted from the start of the piece */
  first: number;
  /** Where in the figure pulse 0 is */
  offset: number;
  /** The next pulse to play, counted from the start of the piece */
  next: number;
}

/** The bars in which the lead's figure grows, stays whole and thins out again */
const OSTINATO_BARS = 24;

/** The place in the figure where a plane starts: its heading, as on a clock */
export const placeInFigure = (plane: Plane): number =>
  Math.floor(partOfTurn(plane.heading) * BAR);

/** A wave over a span of the piece. Fast planes slide more. */
export function createWave(plane: Plane, { from, to }: Span): Wave {
  const count = clamp(Math.round(plane.speed / 350), 1, 3);
  const bars = (to - from) / BAR;
  return {
    first: from,
    steps: to - from,
    offset: placeInFigure(plane) + plane.slid,
    slides: Array.from({ length: count }, (_, index) =>
      Math.floor(((index + 1) * bars) / (count + 1)),
    ),
    next: 0,
    steady: 0,
  };
}

/** A wave comes in over a bar and fades over two */
const fadeAt = ({ steps }: Wave, pulse: number): number =>
  clamp(Math.min((pulse + 1) / BAR, (steps - pulse) / (2 * BAR)));

/** When a pulse in the wave sounds. During a slide they come a little closer. */
function timeOf({ first, slides }: Wave, pulse: number): number {
  const ahead = slides.reduce((sum, bar) => sum + clamp(pulse / BAR - bar), 0);
  return (first + pulse - ahead) * STEP;
}

/** The MIDI note a plane plays at a place in the figure, or null for a rest */
export function figureNote(
  plane: Plane,
  chord: number[],
  place: number,
  bar = 0,
): number | null {
  // The largest planes keep the pulse in the bass, between E2 and D♯3
  if (plane.size > 0.9) return place % 2 ? null : 40 + ((chord[0] + 8) % 12);
  const step = FIGURE[place];
  if (step === null) return null;
  // The figure grows by a note per bar in a climb, and shrinks in a descent
  let entered = ENTRIES.length;
  if (plane.climb > 0) entered = bar + 2;
  if (plane.climb < 0) entered -= bar;
  if (ENTRIES.indexOf(place) >= entered) return null;
  const register = plane.size < 0.1 ? 84 : plane.size < 0.5 ? 72 : 60;
  return register + [...chord].sort((a, b) => a - b)[step];
}

/**
 * Takes the notes that are due before the horizon out of a plane's wave, as MIDI
 * note, volume and time. The wave is cleared when it has faded.
 */
export function takeNotes(
  plane: Plane,
  chord: number[],
  horizon: number,
): { midi: number; volume: number; time: number }[] {
  const { wave } = plane;
  const notes: { midi: number; volume: number; time: number }[] = [];
  if (!wave) return notes;
  while (wave.next < wave.steps) {
    const pulse = wave.next;
    const time = timeOf(wave, pulse);
    if (time > horizon) return notes;
    wave.next++;
    const place = (wave.first + pulse + wave.offset) % BAR;
    // A climb builds the figure up from the start, a descent takes it down at the end
    const bar = Math.floor(pulse / BAR);
    const left = Math.floor((wave.steps - 1 - pulse) / BAR);
    const steps = plane.climb < 0 ? Math.max(0, 7 - left) : bar;
    const midi = figureNote(plane, chord, place, steps);
    if (midi !== null) {
      const volume = fadeAt(wave, pulse) * (0.85 + 0.15 * Math.random());
      notes.push({ midi, volume, time });
    }
  }
  plane.slid = (plane.slid + wave.slides.length) % BAR;
  plane.wave = null;
  return notes;
}

/** Takes the pulses that are due before the horizon for the parts that stay in place */
export function takePulses(wave: Wave, horizon: number): Pulse[] {
  const pulses: Pulse[] = [];
  while (wave.steady < wave.steps) {
    const count = wave.first + wave.steady;
    if (count * STEP > horizon) break;
    pulses.push({
      count,
      bar: Math.floor(wave.steady / BAR),
      fade: fadeAt(wave, wave.steady),
      time: count * STEP,
    });
    wave.steady++;
  }
  return pulses;
}

/** The lead's marimba from the first pulse after the given time */
export function createOstinato(plane: Plane, time: number): Ostinato {
  const first = Math.ceil(time / STEP);
  return { first, offset: placeInFigure(plane) + plane.slid, next: first };
}

/**
 * Takes the lead's notes that are due before the horizon, as MIDI note, volume
 * and time. They never slide, so the plane's own waves drift against them.
 */
export function takeOstinato(
  ostinato: Ostinato,
  plane: Plane,
  chord: number[],
  now: number,
  horizon: number,
): { midi: number; volume: number; time: number }[] {
  const notes: { midi: number; volume: number; time: number }[] = [];
  // Every lead plays the whole figure in the same register, above the jets
  const player = { ...plane, size: 0.35, climb: 1 };
  // After a hiccup it goes on from the pulse where the others are
  ostinato.next = Math.max(ostinato.next, Math.ceil(now / STEP));
  while (ostinato.next * STEP <= horizon) {
    const pulse = ostinato.next++;
    const bar = Math.floor((pulse - ostinato.first) / BAR) % OSTINATO_BARS;
    const midi = figureNote(
      player,
      chord,
      (pulse + ostinato.offset) % BAR,
      Math.min(bar, OSTINATO_BARS - 1 - bar),
    );
    if (midi !== null) {
      const volume = 0.85 + 0.15 * Math.random();
      notes.push({ midi, volume, time: pulse * STEP });
    }
  }
  return notes;
}
