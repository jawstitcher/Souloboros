/**
 * Souloboros game model: pure simulation state and rules, no DOM or canvas.
 * Angles are radians around the Naga eye; `offset` is the serpent's position
 * across the orbit lane, from -1 (pupil side) to +1 (event horizon side).
 */

/** Hues (HSL degrees) the serpent and the matrix can take. */
export const HUES = [187, 38, 322, 112, 252, 12];
/** Fibonacci numbers that drive the eye's iris pattern per sector. */
export const FIB = [13, 21, 34, 55, 89, 144];
/** Launch angle: twelve o'clock. */
export const START_ANGLE = -Math.PI / 2;

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
/** Modulo that stays positive for negative inputs. */
export const wrap = (value, size) => ((value % size) + size) % size;
/** Score: one point per 100 ms survived plus 100 per gate cleared. */
export const scoreFor = (durationMs, gates) => Math.floor(durationMs / 100) + gates * 100;

/** Fresh state for a new run. */
export function createState() {
    return {
        time: 0,
        angle: START_ANGLE,
        offset: 0,
        velocity: 0,
        coherence: 1,
        gravity: 0.12,
        playerColor: 0,
        gates: 0,
        level: 0,
        loss: '',
        matrix: { complexity: 0.88, mutation: 0.32, bias: 0.75, decay: 0.05, colorIndex: 0 },
    };
}

/**
 * Geometry of gate number `index`: the angle it sits at, the centre of its
 * open gap across the lane, and the half-width of that gap.
 */
export function gateAt(index) {
    const sector = Math.min(Math.floor(index / 3), 8);
    return {
        angle: START_ANGLE + 2.85 + 2.38 * index + 0.045 * Math.sin(index * 2.4),
        offset: (index % 2 === 0 ? 1 : -1) * (0.36 + sector * 0.012),
        opening: 0.41 - sector * 0.015,
    };
}

/** Radius of the orbit's centre line and half-width of the lane at `theta`. */
export function orbitAt(theta, time, matrix, level) {
    const phase = time * (0.65 + matrix.mutation * 1.62);
    const breathe = Math.sin(phase) * (0.009 + matrix.complexity * 0.015);
    const ripple = Math.sin(theta * (2 + (level % 3)) - phase) * (0.01 + matrix.mutation * 0.023);
    return { radius: 0.7 + breathe + ripple, lane: 0.17 - Math.min(level, 8) * 0.004 };
}

/**
 * Advance the run by `dt` seconds. `steer` is -1 (inward), 0 or +1 (outward).
 * Sets `state.loss` to a message when the run ends.
 */
export function step(state, dt, steer) {
    if (state.loss) return;
    const { matrix } = state;
    const aligned = state.playerColor === matrix.colorIndex && Math.abs(state.offset) <= 0.55;
    const sector = Math.min(state.level, 8);
    state.time += dt;
    state.coherence = clamp(state.coherence + dt * (aligned ? 0.25 : -0.16), 0, 1);
    state.gravity = aligned
        ? 0.12
        : 0.22 * Math.exp((1 - state.coherence) * 1.65 + Math.max(0, -state.offset) * 0.45) * (1 + matrix.decay * 1.5);

    const speed = 0.69 + matrix.bias * 0.2 + sector * 0.1;
    const target = steer === 0 ? -0.2 : steer * 1.2;
    state.velocity += ((target - state.offset) * 19 - state.velocity * 7.8 - state.gravity * 1.6) * dt;
    state.offset += state.velocity * dt;
    state.angle += speed * dt;

    const gate = gateAt(state.gates);
    if (state.offset <= -1) state.loss = 'The pupil pulled you in.';
    else if (state.offset >= 1) state.loss = 'You drifted beyond the horizon.';
    else if (Math.abs(state.angle - gate.angle) <= 0.115 && Math.abs(state.offset - gate.offset) > gate.opening - 0.055) {
        state.loss = 'You hit the asteroid belt.';
    } else if (state.angle > gate.angle + 0.115) {
        state.gates += 1;
        state.level = Math.floor(state.gates / 3);
        if (state.gates % 3 === 0) matrix.colorIndex = wrap(matrix.colorIndex + 1, HUES.length);
    }
}
