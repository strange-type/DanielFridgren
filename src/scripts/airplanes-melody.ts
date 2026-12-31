import type { Plane } from "./music-by-airplanes";

/** The notes of a chord in some octaves, given as MIDI notes, from low to high */
export const stepsFrom = (octaves: number[], chord: number[]): number[] =>
  octaves
    .flatMap((octave) => chord.map((tone) => octave + tone))
    .sort((a, b) => a - b);

/**
 * Numbers that a flight's call sign decides, so that it plays the same thing every
 * time and hardly shares it with any other. Each part it plays has its own.
 * Returns a function that gives the next number from 0 up to a number of choices.
 */
export function numbersOf(
  plane: Plane,
  part: string,
): (choices: number) => number {
  // A hash of the name (FNV-1a), then a small generator of numbers from it
  let state = 2166136261;
  for (const letter of `${part} ${plane.name || plane.id}`) {
    state = Math.imul(state ^ letter.charCodeAt(0), 16777619);
  }
  return (choices) => {
    state = Math.imul(state ^ (state >>> 15), 2246822519) + 1831565813;
    return ((state ^ (state >>> 13)) >>> 0) % choices;
  };
}

/** What a melody keeps to, in steps of the chord */
interface Shape {
  length: number;
  low: number;
  high: number;
  /** 1 to go mostly up, -1 mostly down, 0 for either */
  direction?: number;
  /** The first step, or the call sign decides it */
  start?: number;
}

/**
 * A plane's own melody, as steps in the chord. It moves one or two at a time, and
 * turns back at the ends, so that no note is played twice in a row.
 */
export function melodyOf(
  plane: Plane,
  part: string,
  { length, low, high, direction = 0, start }: Shape,
): number[] {
  const next = numbersOf(plane, part);
  const moves = direction
    ? [direction, direction, 2 * direction, -direction]
    : [1, -1, 2, -2];
  let step = low + next(high - low + 1);
  if (direction) step = direction > 0 ? low + next(3) : high - next(3);
  step = start ?? step;
  return Array.from({ length }, () => {
    const now = step;
    const move = moves[next(moves.length)];
    const inside = step + move >= low && step + move <= high;
    step += inside ? move : -move;
    return now;
  });
}
