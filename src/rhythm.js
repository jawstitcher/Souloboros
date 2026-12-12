/**
 * Rhythm mode core (pure, no audio or DOM): turn any track into a level and
 * judge play against it.
 *
 * 1. `analyzeTrack` finds the tempo and beat grid of mono samples from an
 *    onset-strength envelope (rises in short-time energy), using
 *    autocorrelation for the tempo and a phase search for the downbeat.
 * 2. `buildChart` turns the beats into horizon keyframes: the target ring
 *    moves in Fibonacci-length phrases (2, 3, 5, 8 beats), sitting wider
 *    when the music is louder.
 * 3. `createRhythmRun` / `stepRhythm` play it: hold to widen your ring,
 *    and on every beat your ring is judged against the target.
 */
import { createRandom, createState, fly, clamp, serpentLength, SPECTRUM } from './game.js';

/** Analysis frames per second (about 5.8 ms per hop). */
const FRAME_RATE = 172;
/** Phrase lengths in beats. */
export const PHRASES = [2, 3, 5, 8, 5, 3];
/** Lane-offset limits for the target ring. */
const LOW = -0.7;
const HIGH = 0.78;
/** Judgement windows, in lane units of distance between your ring and the target. */
export const PERFECT = 0.12;
export const GOOD = 0.26;

/** Short-time energy (mean square) per hop, over windows two hops long. */
function energyEnvelope(samples, hop) {
    const window = hop * 2;
    const frames = Math.max(0, Math.floor((samples.length - window) / hop) + 1);
    const energy = new Float32Array(frames);
    for (let f = 0; f < frames; f++) {
        let sum = 0;
        const start = f * hop;
        for (let i = 0; i < window; i++) sum += samples[start + i] ** 2;
        energy[f] = sum / window;
    }
    return energy;
}

/** Onset strength: positive change in log energy, minus its local average. */
function onsetEnvelope(energy) {
    const n = energy.length;
    const flux = new Float32Array(n);
    for (let i = 1; i < n; i++) {
        flux[i] = Math.max(0, Math.log1p(1000 * energy[i]) - Math.log1p(1000 * energy[i - 1]));
    }
    const out = new Float32Array(n);
    const half = 16;
    for (let i = 0; i < n; i++) {
        let sum = 0;
        let count = 0;
        for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
            sum += flux[j];
            count++;
        }
        out[i] = Math.max(0, flux[i] - sum / count);
    }
    // Light smoothing so fractional-lag lookups don't miss narrow peaks.
    const smooth = new Float32Array(n);
    for (let i = 1; i < n - 1; i++) smooth[i] = 0.25 * out[i - 1] + 0.5 * out[i] + 0.25 * out[i + 1];
    return smooth;
}

/** Linear interpolation into an array at fractional index `x`. */
const sampleAt = (arr, x) => {
    const i = Math.floor(x);
    if (i < 0 || i + 1 >= arr.length) return 0;
    return arr[i] + (arr[i + 1] - arr[i]) * (x - i);
};

/**
 * Tempo and beat grid of a track. `samples` is mono audio in [-1, 1].
 * Returns `{ bpm, beats, energy, duration }`: beat times in seconds and a
 * 0..1 loudness for each beat.
 */
export function analyzeTrack(samples, sampleRate) {
    const duration = samples.length / sampleRate;
    const hop = Math.max(1, Math.round(sampleRate / FRAME_RATE));
    const frameRate = sampleRate / hop;
    const energy = energyEnvelope(samples, hop);
    const onset = onsetEnvelope(energy);
    const n = onset.length;

    // Tempo: autocorrelation over 70–180 BPM, gently preferring ~120 BPM.
    let bestBpm = 120;
    let bestScore = -Infinity;
    for (let bpm = 70; bpm <= 180; bpm += 0.25) {
        const lag = (60 * frameRate) / bpm;
        let score = 0;
        for (let i = 0; i + lag + 1 < n; i++) score += onset[i] * sampleAt(onset, i + lag);
        score *= Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
        if (score > bestScore) {
            bestScore = score;
            bestBpm = bpm;
        }
    }

    // Phase: where the beat grid lines up with the most onset energy.
    const period = (60 * frameRate) / bestBpm;
    let bestPhase = 0;
    let bestPhaseScore = -Infinity;
    for (let phase = 0; phase < period; phase += 0.5) {
        let score = 0;
        for (let x = phase; x < n; x += period) score += sampleAt(onset, x);
        if (score > bestPhaseScore) {
            bestPhaseScore = score;
            bestPhase = phase;
        }
    }

    const beats = [];
    for (let x = bestPhase; x / frameRate < duration; x += period) beats.push(x / frameRate);

    // Loudness per beat (RMS over the beat), normalised between the 10th and 90th percentile.
    const loud = beats.map((t) => {
        const from = Math.floor(t * frameRate);
        const to = Math.min(energy.length, Math.max(from + 1, Math.floor(from + period)));
        let sum = 0;
        for (let i = from; i < to; i++) sum += energy[i];
        return Math.sqrt(sum / Math.max(1, to - from));
    });
    const sorted = [...loud].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.1)] ?? 0;
    const hi = sorted[Math.floor(sorted.length * 0.9)] ?? 1;
    const norm = loud.map((v) => clamp((v - lo) / Math.max(1e-9, hi - lo), 0, 1));

    return { bpm: bestBpm, beats, energy: norm, duration };
}

/**
 * Horizon keyframes for a track: one per beat, `{ time, offset, phrase }`.
 * Phrases follow PHRASES; each takes a shape (rise, fall, pulse, hold or
 * zigzag) around a centre set by the phrase's loudness.
 */
export function buildChart(analysis, seed = 1) {
    const random = createRandom(seed);
    const { beats, energy } = analysis;
    const keys = [];
    let index = 0;
    let phrase = 0;
    // Count-in: the first beats sit near the start position.
    for (; index < Math.min(4, beats.length); index++) keys.push({ time: beats[index], offset: 0.05 * (index % 2), phrase: 0 });
    while (index < beats.length) {
        phrase++;
        const length = Math.min(PHRASES[phrase % PHRASES.length], beats.length - index);
        let loud = 0;
        for (let k = 0; k < length; k++) loud += energy[index + k];
        loud /= length;
        const centre = -0.35 + loud * 0.75;
        const reach = 0.22 + random() * 0.25;
        const shape = ['rise', 'fall', 'pulse', 'hold', 'zigzag'][Math.floor(random() * 5)];
        for (let k = 0; k < length; k++) {
            const t = length === 1 ? 0 : k / (length - 1);
            const offset = {
                rise: centre - reach + 2 * reach * t,
                fall: centre + reach - 2 * reach * t,
                pulse: centre + (k % 2 ? reach : -reach * 0.5),
                hold: centre + reach * 0.3,
                zigzag: centre + reach * Math.sin(t * Math.PI * 2),
            }[shape];
            keys.push({ time: beats[index + k], offset: clamp(offset, LOW, HIGH), phrase });
        }
        index += length;
    }
    return { bpm: analysis.bpm, duration: analysis.duration, keys };
}

/** Target ring offset at `time`: eases between beat keyframes. */
export function targetAt(chart, time) {
    const { keys } = chart;
    if (!keys.length) return 0;
    if (time <= keys[0].time) return keys[0].offset;
    let lo = 0;
    let hi = keys.length - 1;
    if (time >= keys[hi].time) return keys[hi].offset;
    while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (keys[mid].time <= time) lo = mid;
        else hi = mid;
    }
    const a = keys[lo];
    const b = keys[hi];
    const t = (time - a.time) / (b.time - a.time);
    return a.offset + (b.offset - a.offset) * (0.5 - 0.5 * Math.cos(Math.PI * t));
}

/** 'perfect', 'good' or 'miss' for a ring `distance` from the target. */
export const judge = (distance) => (distance <= PERFECT ? 'perfect' : distance <= GOOD ? 'good' : 'miss');

/** Fresh rhythm run for a chart. Reuses the orbit state shape so the renderer can draw it. */
export function createRhythmRun(chart, seed = 1) {
    const state = createState(seed);
    state.gateColors = [0];
    state.segments = 1;
    return {
        chart,
        state,
        score: 0,
        streak: 0,
        bestStreak: 0,
        counts: { perfect: 0, good: 0, miss: 0 },
        next: 0,
        last: null,
        done: false,
    };
}

/** Score multiplier for a streak: ×1, then +1 every 8 hits, up to ×4. */
export const multiplier = (streak) => Math.min(4, 1 + Math.floor(streak / 8));

/**
 * Advance a rhythm run to song time `time` (seconds) with the button
 * `holding`. Physics runs in fixed 1/120 s steps; every beat passed is
 * judged. Sets `run.done` when the song ends, or `state.loss` when
 * coherence runs out.
 */
export function stepRhythm(run, time, holding) {
    const { state, chart } = run;
    if (run.done || state.loss) return;
    const STEP = 1 / 120;
    const beat = 60 / chart.bpm;
    while (state.time + STEP <= time) {
        state.time += STEP;
        fly(state, STEP, holding);
        if (state.offset > 1) {
            state.offset = 1;
            state.velocity = Math.min(0, state.velocity);
        } else if (state.offset < -1) {
            state.offset = -1;
            state.velocity = Math.max(0, state.velocity);
        }
        state.angle += (Math.PI * 2) / (beat * 8) * STEP;

        while (run.next < chart.keys.length && chart.keys[run.next].time <= state.time) {
            const key = chart.keys[run.next++];
            const kind = judge(Math.abs(state.offset - key.offset));
            run.counts[kind]++;
            if (kind === 'miss') {
                run.streak = 0;
                state.coherence = clamp(state.coherence - 0.12, 0, 1);
            } else {
                run.streak++;
                run.bestStreak = Math.max(run.bestStreak, run.streak);
                run.score += (kind === 'perfect' ? 300 : 100) * multiplier(run.streak);
                state.coherence = clamp(state.coherence + (kind === 'perfect' ? 0.04 : 0.01), 0, 1);
            }
            run.last = { kind, time: key.time };
            // The serpent grows with the streak and snaps back to a lone head on a miss.
            state.segments = serpentLength(run.streak);
            // Each phrase gets its own colour, which recolours the eye, galaxy and ring.
            state.gateColors[0] = key.phrase % SPECTRUM.length;
            state.matrix.colorIndex = state.gateColors[0];
            state.playerColor = state.gateColors[0];
            state.galaxyIndex = key.phrase;
            if (state.coherence <= 0) {
                state.loss = 'The rhythm slipped away.';
                return;
            }
        }
    }
    if (time > chart.duration || (chart.keys.length && time > chart.keys.at(-1).time + 1.5)) run.done = true;
}
