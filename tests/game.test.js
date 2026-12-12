import { describe, expect, it } from 'vitest';
import { createState, gateAt, gateColor, scoreFor, step, wrap } from '../src/game.js';

/** Run the sim with a steering policy until it ends or time runs out. */
function fly(state, policy, seconds = 30) {
    for (let t = 0; t < seconds && !state.loss; t += 1 / 120) step(state, 1 / 120, policy(state));
    return state;
}

describe('game rules', () => {
    it('scores time and gates', () => {
        expect(scoreFor(2500, 3)).toBe(325);
    });

    it('wraps negative indices', () => {
        expect(wrap(-1, 6)).toBe(5);
    });

    it('alternates gate gaps between outer and inner', () => {
        expect(gateAt(0).offset).toBeGreaterThan(0);
        expect(gateAt(1).offset).toBeLessThan(0);
    });

    it('falls into the pupil when never steering', () => {
        const state = fly(createState(), () => -1);
        expect(state.loss).toMatch(/pupil/);
    });

    it('clears gates when steering toward each gap in the matching colour', () => {
        const state = fly(createState(), (s) => {
            s.playerColor = gateColor(s, s.gates);
            const target = gateAt(s.gates).offset;
            return s.offset < target - 0.05 ? 1 : s.offset > target + 0.05 ? -1 : 0;
        }, 12);
        expect(state.gates).toBeGreaterThan(2);
    });
});
