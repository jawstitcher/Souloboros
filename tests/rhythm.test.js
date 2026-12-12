import { describe, expect, it } from 'vitest';
import { analyzeTrack, buildChart, createRhythmRun, judge, multiplier, stepRhythm, targetAt } from '../src/rhythm.js';

const SR = 22050;

/** Synthetic track: a decaying click on every beat at `bpm`, louder in the second half. */
function clickTrack(bpm, seconds, startAt = 0.25) {
    const samples = new Float32Array(SR * seconds);
    const period = 60 / bpm;
    for (let t = startAt; t < seconds; t += period) {
        const start = Math.floor(t * SR);
        const gain = t > seconds / 2 ? 0.9 : 0.3;
        for (let i = 0; i < 2000 && start + i < samples.length; i++) {
            samples[start + i] += gain * Math.sin(i * 0.3) * Math.exp(-i / 300);
        }
    }
    return samples;
}

describe('track analysis', () => {
    it.each([96, 120, 140])('finds %i BPM and lands beats on the clicks', (bpm) => {
        const analysis = analyzeTrack(clickTrack(bpm, 20), SR);
        expect(analysis.bpm).toBeGreaterThan(bpm * 0.98);
        expect(analysis.bpm).toBeLessThan(bpm * 1.02);
        const period = 60 / bpm;
        const drift = analysis.beats.slice(0, 20).map((t) => {
            const phase = ((t - 0.25) % period + period) % period;
            return Math.min(phase, period - phase);
        });
        expect(Math.max(...drift)).toBeLessThan(0.06);
    });

    it('rates the loud half louder', () => {
        const analysis = analyzeTrack(clickTrack(120, 20), SR);
        const half = Math.floor(analysis.energy.length / 2);
        const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
        expect(avg(analysis.energy.slice(half + 2))).toBeGreaterThan(avg(analysis.energy.slice(0, half - 2)));
    });
});

describe('chart', () => {
    const chart = buildChart(analyzeTrack(clickTrack(120, 30), SR), 4);

    it('has one keyframe per beat, inside the lane', () => {
        expect(chart.keys.length).toBeGreaterThan(50);
        for (const key of chart.keys) {
            expect(key.offset).toBeGreaterThanOrEqual(-0.7);
            expect(key.offset).toBeLessThanOrEqual(0.78);
        }
    });

    it('eases between keyframes', () => {
        const [a, b] = chart.keys.slice(10, 12);
        const mid = targetAt(chart, (a.time + b.time) / 2);
        expect(mid).toBeCloseTo((a.offset + b.offset) / 2, 5);
        expect(targetAt(chart, a.time)).toBeCloseTo(a.offset, 5);
    });

    it('is reproducible for a seed', () => {
        const again = buildChart(analyzeTrack(clickTrack(120, 30), SR), 4);
        expect(again.keys.map((k) => k.offset)).toEqual(chart.keys.map((k) => k.offset));
    });
});

describe('rhythm play', () => {
    const chart = buildChart(analyzeTrack(clickTrack(120, 30), SR), 4);

    it('judges distance to the target ring', () => {
        expect(judge(0.05)).toBe('perfect');
        expect(judge(0.2)).toBe('good');
        expect(judge(0.5)).toBe('miss');
        expect(multiplier(0)).toBe(1);
        expect(multiplier(40)).toBe(4);
    });

    it('scores well when tracking the target and finishes the song', () => {
        const run = createRhythmRun(chart, 4);
        for (let t = 0; t <= 32 && !run.done; t += 1 / 60) {
            const lookahead = targetAt(chart, t + 0.12);
            stepRhythm(run, t, run.state.offset < lookahead);
        }
        expect(run.state.loss).toBe('');
        expect(run.done).toBe(true);
        expect(run.counts.perfect + run.counts.good).toBeGreaterThan(run.counts.miss * 3);
        expect(run.score).toBeGreaterThan(0);
    });

    it('loses coherence and ends when never pressing', () => {
        const run = createRhythmRun(chart, 4);
        for (let t = 0; t <= 32 && !run.done && !run.state.loss; t += 1 / 60) stepRhythm(run, t, false);
        expect(run.state.loss).toBe('The rhythm slipped away.');
    });
});
