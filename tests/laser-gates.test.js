import { describe, expect, it } from 'vitest';
import { SPECTRUM, createState, fibonacciRamp, gateAt, gateColor, hitsGate, serpentLength, step } from '../src/game.js';
import { ARM_COUNTS, galaxyFor } from '../src/galaxy.js';
import { eyeOpenness } from '../src/eye.js';

const DT = 1 / 120;
const steerTo = (s) => {
    const target = gateAt(s.gates).offset;
    return s.offset < target ? 1 : 0;
};

describe('gate colours', () => {
    it('opens with blue, red, yellow, green', () => {
        const state = createState(1);
        const names = [0, 1, 2, 3].map((i) => SPECTRUM[gateColor(state, i)].name);
        expect(names).toEqual(['Blue', 'Red', 'Yellow', 'Green']);
    });

    it('starts the serpent blue so the first gate needs no switch', () => {
        const state = createState(1);
        expect(state.playerColor).toBe(gateColor(state, 0));
    });

    it('never repeats a colour on consecutive gates after the opening', () => {
        const state = createState(42);
        for (let i = 1; i < 200; i++) expect(gateColor(state, i)).not.toBe(gateColor(state, i - 1));
    });

    it('is reproducible for a seed and varies between seeds', () => {
        const seq = (seed) => Array.from({ length: 30 }, (_, i) => gateColor(createState(seed), i));
        expect(seq(7)).toEqual(seq(7));
        expect(seq(7)).not.toEqual(seq(8));
    });
});

describe('laser gate rules', () => {
    it('clears a gate when the serpent hits the bar in its colour', () => {
        const state = createState(3);
        while (!state.loss && state.gates < 1) step(state, DT, steerTo(state));
        expect(state.loss).toBe('');
        expect(state.matrix.colorIndex).toBe(gateColor(state, 1));
    });

    it('ends the run when the serpent misses the laser bar', () => {
        const state = createState(3);
        // Gate 0's bar is on the outer half; hover on the inner half instead.
        while (!state.loss) step(state, DT, state.offset > -0.45 ? -1 : 1);
        expect(state.gates).toBe(0);
        expect(state.loss).toBe('You missed the blue gate.');
    });

    it('counts a glancing hit on the end of the bar', () => {
        const gate = gateAt(0);
        expect(hitsGate(gate, gate.offset - gate.span - 0.2)).toBe(true);
        expect(hitsGate(gate, gate.offset - gate.span - 0.3)).toBe(false);
    });

    it('counts the nose of the head clipping the bar before the head centre reaches it', () => {
        const state = createState(3);
        const gate = gateAt(0);
        state.angle = gate.angle - 0.08;
        state.offset = gate.offset - gate.span - 0.2;
        step(state, 1 / 120, 0);
        expect(state.loss).toBe('');
        expect(state.gates).toBe(1);
    });

    it('burns the serpent that enters a gate in the wrong colour', () => {
        const state = createState(3);
        while (!state.loss && state.gates < 1) step(state, DT, steerTo(state));
        // Gate 1 is red; stay blue.
        while (!state.loss && state.gates < 2) step(state, DT, steerTo(state));
        expect(state.loss).toBe('The red gate burned your blue soul.');
    });

    it('clears the opening sequence when switching colour before each gate', () => {
        const state = createState(3);
        for (let t = 0; t < 40 && !state.loss && state.gates < 6; t += DT) {
            state.playerColor = gateColor(state, state.gates);
            step(state, DT, steerTo(state));
        }
        expect(state.loss).toBe('');
        expect(state.gates).toBe(6);
    });

    it('grows the serpent from a lone head by two segments per gate', () => {
        expect(serpentLength(0)).toBe(1);
        expect(serpentLength(1)).toBe(3);
        expect(serpentLength(100)).toBe(25);
    });
});

describe('one-button flight', () => {
    it('rises while held and sinks when released', () => {
        const state = createState(1);
        for (let i = 0; i < 30; i++) step(state, DT, 1);
        const risen = state.offset;
        expect(risen).toBeGreaterThan(0);
        for (let i = 0; i < 120; i++) step(state, DT, 0);
        expect(state.offset).toBeLessThan(risen);
    });

    it('ramps difficulty along the Fibonacci sequence', () => {
        const ramps = [0, 2, 4, 6, 8, 20].map(fibonacciRamp);
        expect(ramps[0]).toBeCloseTo(1.04);
        for (let i = 1; i < ramps.length; i++) expect(ramps[i]).toBeGreaterThanOrEqual(ramps[i - 1]);
        expect(ramps.at(-1)).toBeCloseTo(2.36);
    });

    it('stays playable at full ramp with just one button', () => {
        const state = createState(9);
        for (let t = 0; t < 90 && !state.loss; t += DT) {
            state.playerColor = gateColor(state, state.gates);
            step(state, DT, steerTo(state));
        }
        expect(state.loss).toBe('');
        expect(state.level).toBeGreaterThanOrEqual(8);
    });
});

describe('galaxy per gate', () => {
    it('uses the gate colour and Fibonacci arm counts', () => {
        for (let i = 0; i < 20; i++) {
            const galaxy = galaxyFor(i, 123, 99);
            expect(galaxy.hue).toBe(123);
            expect(ARM_COUNTS).toContain(galaxy.arms);
            expect([-1, 1]).toContain(galaxy.direction);
        }
    });

    it('changes direction and shape across gates', () => {
        const galaxies = Array.from({ length: 12 }, (_, i) => galaxyFor(i, 0, 5));
        expect(new Set(galaxies.map((g) => g.direction)).size).toBe(2);
        expect(new Set(galaxies.map((g) => g.arms)).size).toBeGreaterThan(1);
    });
});

describe('eye blink', () => {
    it('is open most of the time and closes once per window', () => {
        let shut = 0;
        let closedFrames = 0;
        for (let t = 0; t < 40; t += 1 / 60) {
            const open = eyeOpenness(t);
            if (open < 0.2) closedFrames++;
            if (open < 0.05) shut++;
        }
        expect(closedFrames / (40 * 60)).toBeLessThan(0.05);
        expect(shut).toBeGreaterThanOrEqual(5);
    });
});
