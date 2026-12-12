/**
 * Souloboros game model: pure simulation state and rules, no DOM or canvas.
 * Angles are radians around the Naga eye; `offset` is the serpent's position
 * across the orbit lane, from -1 (pupil side) to +1 (event horizon side).
 */

/**
 * The soul spectrum: every gate is a laser in one of these colours, and the
 * serpent (and its ring) automatically take on the colour of the next gate.
 */
export const SPECTRUM = [
    { name: 'Blue', hue: 205 },
    { name: 'Red', hue: 355 },
    { name: 'Yellow', hue: 50 },
    { name: 'Green', hue: 135 },
];
/** Hues (HSL degrees) of the spectrum, by colour index. */
export const HUES = SPECTRUM.map((colour) => colour.hue);
/** Gate colours for the first gates of every run: blue, red, yellow, green. */
export const OPENING_SEQUENCE = [0, 1, 2, 3];
/** Serpent body: one head segment at launch, two more per gate, up to this many. */
export const MAX_SEGMENTS = 25;
/** Fibonacci numbers that drive the eye's iris pattern per sector. */
export const FIB = [13, 21, 34, 55, 89, 144];
/** Launch angle: twelve o'clock. */
export const START_ANGLE = -Math.PI / 2;

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
/** Modulo that stays positive for negative inputs. */
export const wrap = (value, size) => ((value % size) + size) % size;
/** Score: one point per 100 ms survived plus 100 per gate cleared. */
export const scoreFor = (durationMs, gates) => Math.floor(durationMs / 100) + gates * 100;

/** Small seeded PRNG (mulberry32) so a run's random gate colours are reproducible. */
export function createRandom(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Fresh state for a new run. `seed` fixes the random gate colours after the opening sequence. */
export function createState(seed = Math.floor(Math.random() * 2 ** 32)) {
    return {
        seed,
        random: createRandom(seed),
        gateColors: [...OPENING_SEQUENCE],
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
 * Colour index of gate number `index`. The first gates follow
 * OPENING_SEQUENCE; after that each gate gets a random colour that differs
 * from the gate before it, so the player always has to switch.
 */
export function gateColor(state, index) {
    const colours = state.gateColors;
    while (colours.length <= index) {
        const previous = colours.at(-1);
        const pick = Math.floor(state.random() * (SPECTRUM.length - 1));
        colours.push(pick >= previous ? pick + 1 : pick);
    }
    return colours[index];
}

/** Number of body segments (including the head) after clearing `gates` gates. */
export const serpentLength = (gates) => Math.min(1 + gates * 2, MAX_SEGMENTS);

/**
 * Geometry of gate number `index`: the angle it sits at, the centre of its
 * laser bar across the lane, and the bar's half-length. Bars alternate
 * between the outer half (even gates) and the inner half (odd gates).
 */
export function gateAt(index) {
    const sector = Math.min(Math.floor(index / 3), 8);
    return {
        angle: START_ANGLE + 2.85 + 2.38 * index + 0.045 * Math.sin(index * 2.4),
        offset: (index % 2 === 0 ? 1 : -1) * (0.36 + sector * 0.012),
        span: 0.41 - sector * 0.015,
    };
}

/**
 * Extra lane width around a laser bar that still counts as a hit, so any
 * touch counts: the bar's glow and its end emitters (about 0.1 lane units)
 * plus the serpent head's own half-width (about 0.15).
 */
export const HIT_MARGIN = 0.25;
/**
 * Half the arc (radians) over which the serpent's head overlaps a gate: the
 * head's nose reaches the bar this far before the head's centre does, and its
 * tail is still on it this far after.
 */
export const HIT_ANGLE = 0.09;

/** Whether a serpent at lane `offset` hits `gate`'s laser bar. */
export const hitsGate = (gate, offset) => Math.abs(offset - gate.offset) <= gate.span + HIT_MARGIN;

/** Radius of the orbit's centre line and half-width of the lane at `theta`. */
export function orbitAt(theta, time, matrix, level) {
    const phase = time * (0.65 + matrix.mutation * 1.62);
    const breathe = Math.sin(phase) * (0.009 + matrix.complexity * 0.015);
    const ripple = Math.sin(theta * (2 + (level % 3)) - phase) * (0.01 + matrix.mutation * 0.023);
    return { radius: 0.7 + breathe + ripple, lane: 0.17 - Math.min(level, 8) * 0.004 };
}

/** Outward acceleration while the button is held (lane units/s²), before the ramp. */
export const THRUST = 7;
/** Inward pull of entropy while the button is up, before the ramp. */
export const PULL = 3.2;
/** Velocity damping, so the serpent eases rather than slingshots. */
export const DAMPING = 3.2;
/** Fibonacci numbers that set how much harder each sector pushes and pulls. */
export const RAMP_FIB = [1, 1, 2, 3, 5, 8, 13, 21, 34];

/**
 * Difficulty multiplier for a sector (every 3 gates): 1 + 4% of the
 * sector's Fibonacci number, so it barely moves at first and then climbs
 * (1.04, 1.04, 1.08, 1.12, 1.2, 1.32, 1.52, 1.84, 2.36). Both thrust and pull
 * scale with it, so the serpent gets twitchier rather than impossible.
 */
export const fibonacciRamp = (level) => 1 + 0.04 * RAMP_FIB[Math.min(level, RAMP_FIB.length - 1)];

/**
 * One-button physics shared by every mode: holding thrusts the serpent
 * outward across the lane, letting go lets entropy (plus any `extraPull`)
 * drag it back in. `ramp` scales both.
 */
export function fly(body, dt, holding, ramp = 1, extraPull = 0) {
    const accel = holding ? THRUST * ramp : -(PULL * ramp + extraPull);
    body.velocity += (accel - body.velocity * DAMPING) * dt;
    body.offset += body.velocity * dt;
}

/**
 * Advance the run by `dt` seconds. `steer` > 0 means the button is held
 * (thrust outward); anything else lets entropy pull the serpent inward.
 * Sets `state.loss` to a message when the run ends: falling into the pupil,
 * drifting past the horizon, or sweeping past a gate without touching its
 * laser bar. Touching the bar anywhere while the head overlaps the gate
 * clears it. Colour is automatic: the serpent always wears the next gate's colour.
 */
export function step(state, dt, steer) {
    if (state.loss) return;
    const { matrix } = state;
    // The matrix (eye, orbit, HUD accent) always shows the colour of the next
    // laser gate, and the serpent takes that colour on its own.
    matrix.colorIndex = gateColor(state, state.gates);
    state.playerColor = matrix.colorIndex;
    const aligned = state.playerColor === matrix.colorIndex && Math.abs(state.offset) <= 0.55;
    const sector = Math.min(state.level, 8);
    state.time += dt;
    state.coherence = clamp(state.coherence + dt * (aligned ? 0.25 : -0.16), 0, 1);
    state.gravity = aligned
        ? 0.12
        : 0.22 * Math.exp((1 - state.coherence) * 1.65 + Math.max(0, -state.offset) * 0.45) * (1 + matrix.decay * 1.5);

    const speed = 0.69 + matrix.bias * 0.2 + sector * 0.1;
    fly(state, dt, steer > 0, fibonacciRamp(state.level), state.gravity * 0.8);
    state.angle += speed * dt;

    const gate = gateAt(state.gates);
    if (state.offset <= -1) state.loss = 'The pupil pulled you in.';
    else if (state.offset >= 1) state.loss = 'You drifted beyond the horizon.';
    else if (state.angle >= gate.angle - HIT_ANGLE) {
        // The head overlaps the gate's angle: any touch of the bar in this window is a hit.
        const laser = SPECTRUM[matrix.colorIndex].name.toLowerCase();
        if (hitsGate(gate, state.offset)) {
            state.gates += 1;
            state.level = Math.floor(state.gates / 3);
            matrix.colorIndex = gateColor(state, state.gates);
            state.playerColor = matrix.colorIndex;
        } else if (state.angle > gate.angle + HIT_ANGLE) {
            state.loss = `You missed the ${laser} gate.`;
        }
    }
}
