import { describe, expect, it } from 'vitest';
import { CLASSIC_SPECTRUM, createClassicState, cycleClassicHue, horizonAt, stepClassic } from '../src/classic.js';

const SIZE = 800;
const run = (state, seconds, policy) => {
    for (let t = 0; t < seconds; t += 1 / 60) stepClassic(state, 1 / 60, policy(state), SIZE);
    return state;
};

describe('classic mode', () => {
    it('starts the serpent on the horizon, in sync', () => {
        const state = createClassicState();
        stepClassic(state, 1 / 60, false, SIZE);
        expect(state.synced).toBe(true);
    });

    it('sinks toward the core without thrust', () => {
        const state = run(createClassicState(), 10, () => false);
        expect(state.player.radius).toBe(12);
        expect(state.synced).toBe(false);
    });

    it('can ride the horizon by thrusting when below it', () => {
        const state = run(createClassicState(), 10, (s) => s.player.radius < (s.horizon ?? horizonAt(0, SIZE, s.matrix)));
        expect(state.synced).toBe(true);
        expect(state.player.coherence).toBeGreaterThan(0.5);
    });

    it('falls out of sync when the hues differ', () => {
        const state = createClassicState();
        cycleClassicHue(state, 'matrix', 1);
        stepClassic(state, 1 / 60, false, SIZE);
        expect(state.synced).toBe(false);
        cycleClassicHue(state, 'player', 1 + CLASSIC_SPECTRUM.length);
        expect(state.player.colorIndex).toBe(state.matrix.colorIndex);
    });
});
