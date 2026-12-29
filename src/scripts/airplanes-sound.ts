/**
 * The sounds in Music by Airplanes, made with Web Audio and without samples.
 * The piece and its studio play through the same code.
 */

export type Instrument =
  "kalimba" | "piano" | "voice" | "marimba" | "strings" | "lead" | "answer";

/** How an instrument is set. Everything but the octave is a factor, 1 as built. */
export interface Sound {
  level: number;
  attack: number;
  release: number;
  brightness: number;
  overtones: number;
  octave: number;
  room: number;
  echo: number;
}

export type Sounds = Record<Instrument, Sound>;

/** What a piece plays with. The studio changes its own desk while it plays. */
export interface Desk {
  sounds: Sounds;
  silent: Set<Instrument>;
}

/** The parts of the audio graph that are used after setup */
/** The part of the graph that rings: the notes, their echo and their room */
interface Scene {
  /** Where notes go: straight ahead, to the echo and to the room */
  bus: GainNode;
  echoBus: GainNode;
  send: GainNode;
  wet: GainNode;
  echoIn: GainNode;
  feedback: GainNode;
  /** Fades the scene in from silence */
  enter: () => void;
  /** Fades the scene out, with everything that still rings or waits in it */
  leave: () => void;
}

export interface Audio extends Scene {
  context: AudioContext;
  master: GainNode;
  impulse: AudioBuffer;
  /** The finished sound, for the caller to connect to the speakers */
  output: AudioNode;
  desk: Desk;
}

/** Where a note is heard: -1 to 1 from left to right, and 0 to 1 in closeness */
export interface Place {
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

export const TAU = Math.PI * 2;

const AS_BUILT: Sound = {
  level: 1,
  attack: 1,
  release: 1,
  brightness: 1,
  overtones: 1,
  octave: 0,
  room: 1,
  echo: 1,
};

/** The settings visitors hear. Values from the studio go here. */
export const SOUNDS: Sounds = {
  kalimba: { ...AS_BUILT },
  piano: { ...AS_BUILT, attack: 0.25 },
  voice: { ...AS_BUILT },
  // A fast pulse needs a drier sound
  marimba: { ...AS_BUILT, room: 0.5, echo: 0.3 },
  strings: { ...AS_BUILT },
  lead: { ...AS_BUILT },
  answer: { ...AS_BUILT },
};

const SITE_DESK: Desk = { sounds: SOUNDS, silent: new Set() };

export const clamp = (value: number, min = 0, max = 1): number =>
  Math.min(max, Math.max(min, value));
/** A direction in radians as a part of a full turn, from 0 up to 1 */
export const partOfTurn = (heading: number): number =>
  (((heading / TAU) % 1) + 1) % 1;
export const random = (min: number, max: number): number =>
  min + Math.random() * (max - min);

/** How close the lead sounds at least, however far away its plane is */
export const LEAD_NEAR = 0.7;

/** Seconds it takes to go from one mood to another */
const CROSSFADE = 1.5;

/** Builds an empty scene with its own tape, echo and room, silent until setRoom */
function createScene(
  context: AudioContext,
  master: GainNode,
  impulse: AudioBuffer,
): Scene {
  const gain = (value: number) => new GainNode(context, { gain: value });
  const lowpass = (frequency: number) =>
    new BiquadFilterNode(context, { type: "lowpass", frequency, Q: 0.3 });
  const bus = gain(1);
  const echoBus = gain(1);
  const send = gain(1);
  const wet = gain(0);
  const echoIn = gain(0);
  const feedback = gain(0);
  const mix = gain(1);
  const room = new ConvolverNode(context, { buffer: impulse });

  // Tape: two slow waves pull on a short delay, so the pitch drifts slightly
  const wow = new DelayNode(context, { maxDelayTime: 0.1, delayTime: 0.02 });
  const echoWow = new DelayNode(context, {
    maxDelayTime: 0.1,
    delayTime: 0.02,
  });
  const drifts = [
    [0.31, 0.0011],
    [0.083, 0.0019],
  ].map(([frequency, depth]) => {
    const drift = new OscillatorNode(context, { frequency });
    const pull = gain(depth);
    drift.connect(pull).connect(wow.delayTime);
    pull.connect(echoWow.delayTime);
    drift.start();
    return drift;
  });
  const warm = lowpass(5200);
  const echo = new DelayNode(context, { maxDelayTime: 10, delayTime: 6.3 });
  const echoTone = lowpass(1900);

  bus.connect(wow).connect(warm).connect(mix);
  send.connect(room).connect(wet).connect(mix);
  echoBus.connect(echoWow).connect(lowpass(5200)).connect(echoIn);
  echoIn.connect(echo).connect(echoTone);
  echoTone.connect(feedback).connect(echo);
  echoTone.connect(mix);
  echoTone.connect(send);
  mix.connect(master);

  return {
    bus,
    echoBus,
    send,
    wet,
    echoIn,
    feedback,
    enter: () => {
      const now = context.currentTime;
      mix.gain.setValueAtTime(0, now);
      mix.gain.linearRampToValueAtTime(1, now + CROSSFADE / 4);
    },
    leave: () => {
      const now = context.currentTime;
      mix.gain.cancelAndHoldAtTime?.(now);
      mix.gain.setTargetAtTime(0, now, CROSSFADE / 2);
      drifts[0].addEventListener("ended", () => {
        mix.disconnect();
        feedback.disconnect();
      });
      for (const drift of drifts) drift.stop(now + CROSSFADE * 4);
    },
  };
}

/** Crossfades from all that sounds to an empty scene. Call setRoom after it. */
export function startScene(audio: Audio): void {
  audio.leave();
  Object.assign(audio, createScene(audio.context, audio.master, audio.impulse));
  audio.enter();
}

/** Builds the tape, echo and room that all notes pass through */
export function createAudio(desk: Desk = SITE_DESK): Audio {
  // Larger buffers than for games: a short delay is fine, crackles are not
  const context = new AudioContext({ latencyHint: "playback" });
  const rate = context.sampleRate;
  const gain = (value: number) => new GainNode(context, { gain: value });

  const master = gain(0);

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

  master.connect(compressor).connect(gain(0.5)).connect(ceiling);

  return {
    context,
    master,
    impulse,
    ...createScene(context, master, impulse),
    output: ceiling,
    desk,
  };
}

/** Sets the amount of room and tape echo, both from 0 to 100 */
export function setRoom(audio: Audio, room: number, tape: number): void {
  const set = (param: AudioParam, value: number) =>
    param.setTargetAtTime(value, audio.context.currentTime, 0.4);
  set(audio.wet.gain, (room / 100) * 2.2);
  set(audio.echoIn.gain, (tape / 100) * 0.7);
  set(audio.feedback.gain, (tape / 100) * 0.72);
}

/**
 * Plays one note. The nodes stop and disconnect by themselves. Returns the
 * note's volume, or null when its instrument is silent. Voice, piano, strings, lead
 * and answer have a staccato of their own, for the Pulse mood.
 */
export function playNote(
  { context, bus, echoBus, send, desk }: Audio,
  instrument: Instrument,
  midi: number,
  volume: number,
  { pan: side, near: closeBy, air, presence }: Place,
  {
    climb = 0,
    delay = 0,
    at = undefined as number | undefined,
    size = 0.65,
    staccato = false,
  } = {},
): GainNode | null {
  if (desk.silent.has(instrument)) return null;
  const sound = desk.sounds[instrument];
  const { brightness, overtones } = sound;
  // Many notes on one beat share a time, since the clock moves while they are made
  const start = Math.max(
    context.currentTime,
    at === undefined ? context.currentTime + 0.06 + delay : at + 0.06,
  );
  const pitch = 440 * Math.pow(2, (midi - 69) / 12 + sound.octave);
  // The lead stays in front wherever its plane is
  const near = Math.max(closeBy, instrument === "lead" ? LEAD_NEAR : 0);

  // Short notes would drown in a room made for long ones
  const dryness = staccato ? 0.45 : 1;

  const levels: Record<Instrument, number> = {
    kalimba: 0.34,
    piano: 0.5,
    voice: 1.1,
    marimba: 0.34,
    strings: 0.6,
    lead: 0.62,
    answer: 0.42,
  };
  const out = new GainNode(context, {
    gain:
      volume *
      (0.12 + 0.88 * near) *
      presence *
      levels[instrument] *
      sound.level,
  });
  const pan = new StereoPannerNode(context, {
    pan: side,
  });
  const dry = new GainNode(context, {
    gain: (0.25 + 0.65 * near) * (1.15 - 0.45 * air),
  });
  const wet = new GainNode(context, {
    gain: (0.9 - 0.35 * near) * (0.75 + 0.35 * air) * sound.room * dryness,
  });
  out.connect(pan);
  const echo = new GainNode(context, { gain: sound.echo * dryness });
  pan.connect(dry).connect(bus);
  dry.connect(echo).connect(echoBus);
  pan.connect(wet).connect(send);

  let last: OscillatorNode | null = null;
  let lastEnd = 0;
  const tone = (
    type: OscillatorType,
    [ratio, level]: Partial,
    envelopeTimes: Envelope,
    target: AudioNode = out,
  ): void => {
    const attack = envelopeTimes[0] * sound.attack;
    const hold = envelopeTimes[1];
    const release = envelopeTimes[2] * sound.release;
    const peak = level * (ratio > 1.5 ? overtones : 1);
    const oscillator = new OscillatorNode(context, {
      type,
      frequency: pitch * ratio,
      detune: random(-4, 4),
    });
    const envelope = new GainNode(context, { gain: 0 });
    const end = start + attack + hold + release * 1.6;
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(peak, start + attack);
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
    new BiquadFilterNode(context, {
      type: "lowpass",
      frequency: frequency * brightness,
    });
  /** For instruments that have no filter until they are made darker */
  const shade = (): AudioNode => {
    if (brightness >= 1) return out;
    const filter = lowpass(pitch * 6);
    filter.connect(out);
    return filter;
  };

  if (staccato && instrument === "strings") {
    // A short stroke near the frog: the bite closes before the string stops
    const bow = lowpass(pitch * 3);
    const bite = (pitch * 7 + 500) * brightness;
    bow.frequency.setValueAtTime(bite, start);
    bow.frequency.setTargetAtTime(pitch * 2 * brightness, start + 0.02, 0.05);
    bow.connect(out);
    tone("sawtooth", [1, 0.26], [0.012, 0.04, 0.26], bow);
    tone("sawtooth", [1.004, 0.22], [0.016, 0.04, 0.26], bow);
    tone("sine", [1, 0.3], [0.01, 0.03, 0.3]);
  } else if (staccato && instrument === "lead") {
    const breath = lowpass(pitch * 4 + 600);
    breath.connect(out);
    tone("sine", [1, 0.55], [0.012, 0.07, 0.4], breath);
    tone("triangle", [1.002, 0.3], [0.012, 0.05, 0.3], breath);
    tone("sine", [2.001, 0.14], [0.008, 0.02, 0.2], breath);
  } else if (staccato && instrument === "answer") {
    const glass = shade();
    tone("sine", [1, 0.55], [0.006, 0.02, 0.5], glass);
    tone("sine", [3.002, 0.08], [0.004, 0, 0.2], glass);
  } else if (staccato && instrument === "voice") {
    // One saw wave through two resonances, since these notes come close together
    const throat = lowpass(pitch * 4);
    for (const [frequency, Q, level] of [
      [620, 3, 0.9],
      [1050, 5, 0.5],
    ]) {
      throat
        .connect(
          new BiquadFilterNode(context, {
            type: "bandpass",
            frequency: frequency * brightness,
            Q,
          }),
        )
        .connect(new GainNode(context, { gain: level * overtones }))
        .connect(out);
    }
    tone("sawtooth", [1, 0.22], [0.03, 0.08, 0.22], throat);
    tone("sine", [1, 0.2], [0.03, 0.08, 0.25]);
  } else if (staccato && instrument === "piano") {
    const felt = lowpass(pitch * 5 + 300);
    felt.connect(out);
    tone("sine", [1, 0.62], [0.006, 0.02, 0.45], felt);
    tone("sine", [2, 0.26], [0.006, 0, 0.3], felt);
    tone("triangle", [3.003, 0.08], [0.004, 0, 0.15], felt);
  } else if (instrument === "lead") {
    const breath = lowpass(pitch * 3 + 400);
    breath.connect(out);
    tone("sine", [1, 0.55], [0.22, 0.5, 4.5], breath);
    tone("triangle", [1.002, 0.22], [0.35, 0.4, 3.5], breath);
    tone("sine", [2.001, 0.1], [0.5, 0.2, 2.5], breath);
  } else if (instrument === "answer") {
    // A glass tone without attack, so it reads as a reply and not a new plane
    const glass = shade();
    tone("sine", [1, 0.5], [0.5, 0.1, 5], glass);
    tone("sine", [1.004, 0.3], [0.9, 0.1, 4], glass);
    tone("sine", [3.002, 0.05], [0.3, 0, 1.5], glass);
  } else if (instrument === "kalimba") {
    const tine = shade();
    tone("sine", [1, 0.55], [0.004, 0, 2.2], tine);
    tone("triangle", [1.001, 0.12], [0.004, 0, 0.9], tine);
    tone("sine", [2.76, 0.1], [0.003, 0, 0.5], tine);
    tone("sine", [5.4, 0.05], [0.002, 0, 0.16], tine);
  } else if (instrument === "marimba") {
    // Tuned like the bars of a marimba, where low ones ring longer
    const ring = clamp(1.7 - (midi - 48) / 40, 0.5, 1.7);
    const bar = shade();
    tone("sine", [1, 0.7], [0.003, 0, ring], bar);
    tone("sine", [3.98, 0.14], [0.002, 0, ring * 0.2], bar);
    tone("sine", [9.6, 0.035], [0.001, 0, 0.06], bar);
  } else if (instrument === "piano") {
    // A smaller plane gets a shorter ring and less body
    const ring = 0.4 + size * 0.9;
    const body = clamp(size * 1.5);
    const felt = lowpass(pitch * 5 + 300);
    felt.frequency.setValueAtTime((pitch * 5 + 300) * brightness, start);
    felt.frequency.setTargetAtTime(
      (pitch * 1.6 + 150) * brightness,
      start,
      0.6,
    );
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
          new BiquadFilterNode(context, {
            type: "bandpass",
            frequency: frequency * brightness,
            Q,
          }),
        )
        .connect(new GainNode(context, { gain: level * overtones }))
        .connect(out);
    }
    throat.connect(lowpass(pitch * 1.6)).connect(out);
    for (const ratio of [0.996, 1, 1.0045]) {
      tone("sawtooth", [ratio, 0.13], [2.8, 1.6, 5], throat);
    }
  } else {
    const bow = lowpass(140);
    // Climbing planes open up late in the stroke, descending ones close early
    const peak = climb > 0 ? 8 : 4;
    const open = start + peak * sound.attack;
    const closed = open + (16 - peak) * sound.release;
    const top = (climb > 0 ? 680 : 440) * brightness;
    bow.frequency.setValueAtTime(140 * brightness, start);
    bow.frequency.linearRampToValueAtTime(top, open);
    bow.frequency.linearRampToValueAtTime(160 * brightness, closed);
    bow.connect(out);
    tone("sawtooth", [1, 0.2], [5.5, 3, 8], bow);
    tone("sawtooth", [1.003, 0.2], [5.5, 3, 8], bow);
    tone("sawtooth", [2.001, 0.12], [5.5, 3, 8], bow);
    tone("sine", [1, 0.35], [5, 3, 8]);
  }

  (last as OscillatorNode | null)?.addEventListener("ended", () => {
    pan.disconnect();
    dry.disconnect();
    echo.disconnect();
    wet.disconnect();
  });
  return out;
}
