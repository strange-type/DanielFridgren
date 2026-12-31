import { clamp, partOfTurn } from "./airplanes-sound";
import type { Plane } from "./music-by-airplanes";

/**
 * The Pulse mood, after Steve Reich's Music for 18 Musicians. An opening goes
 * through all the chords, two breaths on each. Then every chord gets a section of
 * its own, where the planes come in one at a time with the same rhythm, in canon,
 * and leave in the opposite order. A plane that comes close gives the signal to
 * move on. Time is counted in pulses from the start of the audio.
 */

/** Seconds between the notes of the pulse, and pulses per bar */
export const STEP = 0.15;
export const BAR = 12;
/** Bars per breath and per chord in the opening */
const BREATH_BARS = 2;
const OPENING_BARS = 2 * BREATH_BARS;
/** Bars between two planes that come in, and between two that leave */
const ENTRY_BARS = 2;
/** Bars that each step of the figure is repeated */
const STAGE_BARS = 2;
/** Bars with all the layers before a signal counts, and when it comes by itself */
const FULL_BARS = 8;
const PATIENCE_BARS = 24;
/** The shortest a section with few planes can be before the signal */
const SHORTEST_BARS = 24;

/**
 * The figure, built up by putting notes in place of rests. Each stage adds notes,
 * as places in the bar. The rhythm is the same for all, the melody is the plane's own:
 *
 *     . . . x . . . . . . . .
 *     . . . x . . . . x . . .
 *     x . . x . x . . x . . .
 *     x x . x . x x . x . x .
 */
const STAGES = [[3], [8], [0, 5], [1, 6, 10]];
const FIGURE = STAGES.flat().sort((a, b) => a - b);
/**
 * The solo's own rhythm, two long steps and three short ones across the bar:
 *
 *     x . . x . . x . x . x .
 */
const SOLO = [0, 3, 6, 8, 10];
/**
 * The rhythm of the strings, which falls in the rests of the whole figure:
 *
 *     . . x . x . . x . x . x
 */
const STROKES = [2, 4, 7, 9, 11];
/** The seven notes that all the chords are made of, and two ways to harmonise */
const SCALE = [11, 1, 2, 4, 6, 8, 9];
const THIRD = [3, 4];
const FIFTH = [7, 5];
/** Pulses between two voices in the canon */
const CANON = 3;

/** One plane's part in a section, in pulses */
export interface Layer {
  from: number;
  /** Not known until the signal */
  to: number;
  /** Its turn to come in, counted from 0 */
  rank: number;
}

/** Where the piece is */
export interface Piece {
  /** 0 is the opening, then one section per chord */
  section: number;
  from: number;
  /** When the latest plane came in, and how many have */
  latest: number;
  ranks: number;
  /** The plane that came close and wants to move on */
  signal: Plane | null;
  /** The bar in which the signal sounds, and the pulse where the section is over */
  cue: number | null;
  end: number | null;
}

/** Starts the piece, or its next section, on a pulse. All planes wait for a turn. */
export function startSection(
  section: number,
  from: number,
  planes: Plane[],
  chords: number,
): Piece {
  for (const plane of planes) plane.layer = null;
  return {
    section,
    from,
    latest: from - ENTRY_BARS * BAR,
    ranks: 0,
    signal: null,
    cue: null,
    end: section === 0 ? from + chords * OPENING_BARS * BAR : null,
  };
}

/** Which of the chords is played on a pulse */
export const chordAt = ({ section, from }: Piece, count: number): number =>
  section === 0 ? Math.floor((count - from) / BAR / OPENING_BARS) : section - 1;

/**
 * Leads the players into a new bar: who comes in, when the signal is given and
 * when it is time for the next section. Returns the piece as it is from there.
 */
export function conduct(
  piece: Piece,
  planes: Plane[],
  count: number,
  chords: number,
): Piece {
  let next = piece;
  if (next.end !== null && count >= next.end) {
    const section = (next.section + 1) % (chords + 1);
    next = startSection(section, count, planes, chords);
  }
  if (next.cue !== null) return next;
  // The largest and lowest come in first, and new arrivals last
  const waiting = planes
    .filter((plane) => !plane.layer)
    .sort((a, b) => b.size - a.size);
  for (const plane of waiting) {
    next.latest = Math.max(count, next.latest + ENTRY_BARS * BAR);
    plane.layer = {
      from: next.latest,
      to: next.end ?? Infinity,
      rank: next.ranks++,
    };
  }
  if (next.section === 0) return next;
  const full = Math.max(
    next.latest + FULL_BARS * BAR,
    next.from + SHORTEST_BARS * BAR,
  );
  if (count < full) return next;
  if (!next.signal && count < full + PATIENCE_BARS * BAR) return next;
  next.signal ??=
    [...planes].sort((a, b) => a.distance - b.distance)[0] ?? null;
  next.cue = count;
  // An arch: the last one in is the first one out
  const down = count + BAR;
  for (const { layer } of planes) {
    if (layer) layer.to = down + (next.ranks - layer.rank) * ENTRY_BARS * BAR;
  }
  next.end = down + next.ranks * ENTRY_BARS * BAR;
  return next;
}

/** The place in the canon where a plane starts, one for each quarter of the compass */
export const placeInFigure = (plane: Plane): number =>
  (Math.round(partOfTurn(plane.heading) * 4) % 4) * CANON;

/** How many stages of its figure a plane has reached, from 0 when it is silent */
export function stageOf(plane: Plane, count: number): number {
  const { layer } = plane;
  if (!layer || count < layer.from || count >= layer.to) return 0;
  const bar = Math.floor((count - layer.from) / BAR);
  const reached = Math.min(STAGES.length, 1 + Math.floor(bar / STAGE_BARS));
  if (plane.climb >= 0) return reached;
  // A plane on its way down takes the figure apart again before it leaves
  return Math.min(reached, 1 + Math.floor((layer.to - 1 - count) / BAR));
}

/** Layers come in over a bar. They fade over two, unless they are taken apart. */
export function fadeOf({ layer, climb }: Plane, count: number): number {
  if (!layer) return 0;
  const out = climb < 0 ? 1 : (layer.to - count) / (2 * BAR);
  return clamp(Math.min((count - layer.from + 1) / BAR, out));
}

/** The notes of a chord over two octaves, from low to high */
const stepsFrom = (low: number, chord: number[]): number[] =>
  [low, low + 12]
    .flatMap((octave) => chord.map((tone) => octave + tone))
    .sort((a, b) => a - b);

/**
 * A plane's own melody, as steps in the chord between a lowest and a highest. The
 * call sign decides it, so a flight keeps its melody and hardly shares it with any
 * other. It moves one or two steps at a time, mostly up in a climb and down in a
 * descent.
 */
function melodyOf(
  plane: Plane,
  part: string,
  length: number,
  low: number,
  high: number,
  climb = 0,
): number[] {
  // A hash of the name (FNV-1a), then a small generator of numbers from it
  let state = 2166136261;
  for (const letter of `${part} ${plane.name || plane.id}`) {
    state = Math.imul(state ^ letter.charCodeAt(0), 16777619);
  }
  const next = (choices: number): number => {
    state = Math.imul(state ^ (state >>> 15), 2246822519) + 1831565813;
    return ((state ^ (state >>> 13)) >>> 0) % choices;
  };
  const moves = climb ? [climb, climb, 2 * climb, -climb] : [1, -1, 2, -2];
  let step = low + next(high - low + 1);
  if (climb) step = climb > 0 ? low + next(3) : high - next(3);
  return Array.from({ length }, () => {
    const now = step;
    const move = moves[next(moves.length)];
    // Turns back at the ends, so that no note is played twice in a row
    const inside = step + move >= low && step + move <= high;
    step += inside ? move : -move;
    return now;
  });
}

/**
 * The solo's rhythm on a pulse: a pattern of its own that stays the same while it
 * slides one pulse ahead at a time, until it has gone round the whole bar. Pulses
 * are counted from when the solo began, and place is where in the bar it is. The
 * faster the plane, the sooner it slides. Returns the melody note and the one that
 * goes with it below, or null for a rest.
 */
export function soloNotes(
  plane: Plane,
  chord: number[],
  pulses: number,
  place: number,
): [upper: number, lower: number] | null {
  const bar = Math.floor(pulses / BAR);
  const pace = clamp((plane.speed - 150) / 780);
  const slid = Math.floor(bar / Math.round(6 - 4 * pace));
  const index = SOLO.indexOf((place + slid) % BAR);
  // The rhythm is stated in part before it is whole
  if (index < 0 || (bar < 2 && index > 2)) return null;
  // Two bars long
  const line = melodyOf(plane, "solo", 2 * SOLO.length, 2, 8, plane.climb);
  const step = line[(bar % 2) * SOLO.length + index];
  const scale = stepsFrom(72, chord);
  return [scale[step], scale[step - 2]];
}

/** The MIDI note a plane plays on a pulse in the bar, or null for a rest */
export function figureNote(
  plane: Plane,
  chord: number[],
  pulse: number,
  stage = STAGES.length,
): number | null {
  const place = (pulse - placeInFigure(plane) + BAR) % BAR;
  if (!STAGES.slice(0, stage).flat().includes(place)) return null;
  const step = melodyOf(plane, "figure", FIGURE.length, 0, 5)[
    FIGURE.indexOf(place)
  ];
  const register = plane.size < 0.1 ? 84 : plane.size < 0.5 ? 72 : 60;
  return stepsFrom(register, chord)[step];
}

/** The note a third or a fifth above or below another, whichever kind is in the scale */
const harmonise = (midi: number, interval: number[], direction: 1 | -1) =>
  midi +
  direction *
    interval.find((size) => SCALE.includes((midi + direction * size) % 12))!;

/**
 * The MIDI notes of the strings in their own rhythm, on a pulse counted from the
 * start of a section: a melody in fifths, or fourths where the scale has none. It
 * is in canon like the figure, and mostly goes up when the plane climbs and down
 * when it descends.
 */
export function strokeNotes(
  plane: Plane,
  chord: number[],
  pulse: number,
): number[] {
  const at = pulse + BAR - placeInFigure(plane);
  const index = STROKES.indexOf(at % BAR);
  if (index < 0) return [];
  const line = melodyOf(
    plane,
    "strings",
    2 * STROKES.length,
    0,
    6,
    plane.climb,
  );
  const step = line[(Math.floor(at / BAR) % 2) * STROKES.length + index];
  const midi = stepsFrom(plane.size < 0.5 ? 60 : 48, chord)[step];
  return [midi, harmonise(midi, FIFTH, 1)];
}

/**
 * How the twelve pulses are grouped under the figure, which does not change: four
 * groups of three for eight bars, then three groups of four.
 */
export const groupAt = ({ from }: Piece, count: number): number =>
  Math.floor((count - from) / BAR / 8) % 2 ? 4 : 3;

/** Which breath a plane is on, how far into it in pulses, and how long it sounds */
function breathAt(plane: Plane, { section, from }: Piece, count: number) {
  const together = section === 0;
  // Silent while the player draws a new breath
  const inhale = together ? 2 : 8;
  const sounding = together
    ? BREATH_BARS * BAR - inhale
    : 24 + ((plane.id * 7) % 13);
  const length = sounding + inhale;
  const turn = Math.floor((count - from) / length);
  return { turn, at: ((count - from) % length) + 1, sounding };
}

/**
 * The MIDI notes of the strings on a pulse of the piece. Every other breath they
 * play their own rhythm. In between they join the figure of another plane, by turns
 * a third and a fifth below it, and add its notes until they play all of it.
 */
export function stringNotes(
  plane: Plane,
  planes: Plane[],
  piece: Piece,
  chord: number[],
  count: number,
): number[] {
  const pulse = count - piece.from;
  const { turn, at } = breathAt(plane, piece, count);
  // The jet that came in last, since its figure is the newest to the ear
  const [partner] = planes
    .filter(
      (one) => one !== plane && one.size >= 0.1 && stageOf(one, count) > 1,
    )
    .sort((a, b) => b.layer!.rank - a.layer!.rank);
  if (turn % 2 === 0 || !partner || piece.section === 0) {
    return strokeNotes(plane, chord, pulse);
  }
  const reached = Math.min(stageOf(partner, count), 2 + Math.floor(at / 8));
  const note = figureNote(partner, chord, pulse % BAR, reached);
  if (note === null) return [];
  return [harmonise(note, turn % 4 === 1 ? THIRD : FIFTH, -1)];
}

/**
 * How loud a repeated note is within a breath, from 0 to 1. Every plane breathes in
 * a time of its own, but together in the opening. The peak comes late in a climb
 * and early in a descent.
 */
export function breathOf(plane: Plane, piece: Piece, count: number): number {
  const { at, sounding } = breathAt(plane, piece, count);
  if (at > sounding) return 0;
  const peak = sounding * (0.5 + 0.2 * plane.climb);
  const rise = at <= peak ? at / peak : (sounding + 1 - at) / (sounding - peak);
  return Math.sin((clamp(rise) * Math.PI) / 2);
}
