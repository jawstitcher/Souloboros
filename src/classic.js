/**
 * Classic mode: the original Souloboros toy, ported from the first Netlify
 * deploy. A full-arena Fibonacci (golden-angle) particle bloom breathes
 * around a dashed event horizon; hold thrust to lift the serpent against
 * gravity and keep it on the horizon in the matrix's hue. Decay (D/F) shakes
 * the bloom apart; complexity, mutation and bias reshape it. No gates, no
 * score: it is a sandbox for the pattern.
 */
import { clamp, wrap } from './game.js';

/** The original six-hue spectrum. */
export const CLASSIC_SPECTRUM = [187, 247, 322, 22, 97, 142];
const PHI = (1 + Math.sqrt(5)) / 2;
const TAU = Math.PI * 2;

/** Radius of the breathing event horizon for an arena whose short side is `size`. */
export function horizonAt(time, size, matrix) {
    return size * (0.2 + matrix.complexity * 0.1) * (1 + Math.sin(time * (0.4 + matrix.mutation * PHI)) * (0.02 + matrix.mutation * 0.1));
}

/** Fresh classic-mode state. */
export function createClassicState() {
    return {
        time: 0,
        matrix: { complexity: 0.88, mutation: 0.32, bias: 0.75, decay: 0.05, colorIndex: 0 },
        player: { radius: null, angle: 0, colorIndex: 0, coherence: 1 },
        gravity: 0,
        synced: false,
        size: null,
    };
}

/** Advance classic mode by `dt` seconds in an arena whose short side is `size` px. */
export function stepClassic(state, dt, thrust, size) {
    const { matrix, player } = state;
    state.time += dt;
    if (player.radius === null) player.radius = horizonAt(0, size, matrix);
    if (state.size) player.radius *= size / state.size;
    state.size = size;
    const horizon = horizonAt(state.time, size, matrix);
    const band = Math.max(8, horizon * 0.085);
    state.synced = Math.abs(player.radius - horizon) <= band && player.colorIndex === matrix.colorIndex;
    player.coherence = clamp(player.coherence + (state.synced ? 0.12 : -0.18) * dt, 0, 1);
    const depth = clamp(1 - player.radius / horizon, 0, 1);
    state.gravity = state.synced ? 0.12 : 0.22 * Math.exp((1 - player.coherence) * 2 + depth) * (1 + matrix.decay * 3);
    player.radius = clamp(player.radius + ((thrust ? size * 0.28 : 0) - state.gravity * size * 0.055) * dt, 12, size * 0.47);
    player.angle += dt * (0.4 + matrix.bias * 0.65);
    state.horizon = horizon;
}

/** Shift the player's or the matrix's hue by `step` around the classic spectrum. */
export const cycleClassicHue = (state, who, step) => {
    const target = who === 'matrix' ? state.matrix : state.player;
    target.colorIndex = wrap(target.colorIndex + step, CLASSIC_SPECTRUM.length);
};

/** Follow-the-leader serpent with a neon glow, as in the original. */
class ClassicSerpent {
    constructor(count = 20) {
        this.segments = Array.from({ length: count }, () => null);
        this.gap = 20;
    }

    update(x, y) {
        const s = this.segments;
        if (!s[0]) s.fill(null).forEach((_, i) => { s[i] = { x: x + i * this.gap, y }; });
        s[0].x = x;
        s[0].y = y;
        for (let i = 1; i < s.length; i++) {
            const a = Math.atan2(s[i - 1].y - s[i].y, s[i - 1].x - s[i].x);
            s[i].x = s[i - 1].x - Math.cos(a) * this.gap;
            s[i].y = s[i - 1].y - Math.sin(a) * this.gap;
        }
    }

    draw(ctx, color) {
        const s = this.segments;
        ctx.lineJoin = ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(s[0].x, s[0].y);
        for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
        ctx.strokeStyle = color;
        ctx.globalAlpha = 0.2;
        ctx.lineWidth = 15;
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 4;
        ctx.shadowBlur = 15;
        ctx.shadowColor = color;
        ctx.stroke();
        ctx.shadowBlur = 0;
        for (let i = 0; i < s.length; i += 2) {
            ctx.fillStyle = i === 0 ? '#ffffff' : color;
            ctx.save();
            ctx.translate(s[i].x, s[i].y);
            if (i > 0) ctx.rotate(Math.atan2(s[i].y - s[i - 1].y, s[i].x - s[i - 1].x));
            ctx.fillRect(-4, -4, 8, 8);
            ctx.restore();
        }
    }
}

/** Draws classic mode onto the shared arena canvas. Frames build on each other for trails. */
export class ClassicRenderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.serpent = new ClassicSerpent();
    }

    /** Wipe to the void when classic mode is entered. */
    reset() {
        this.serpent = new ClassicSerpent();
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.fillStyle = '#05050a';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    /** Short side of the arena in CSS pixels. */
    size() {
        const { width, height } = this.canvas.getBoundingClientRect();
        return Math.min(width, height);
    }

    draw(state, dt) {
        const { ctx, canvas } = this;
        const { width, height } = canvas.getBoundingClientRect();
        if (!width || !height) return;
        const dpr = canvas.width / width;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const cx = width / 2;
        const cy = height / 2;
        const { matrix, player, time } = state;
        const hue = CLASSIC_SPECTRUM[matrix.colorIndex];
        const horizon = state.horizon ?? horizonAt(time, Math.min(width, height), matrix);

        ctx.fillStyle = `rgba(5, 5, 10, ${1 - Math.exp(-12 * Math.max(dt, 1 / 120))})`;
        ctx.fillRect(0, 0, width, height);

        // Golden-angle bloom.
        const count = Math.floor(80 + matrix.complexity * 320);
        const turn = Math.PI * (3 - Math.sqrt(5)) + matrix.mutation * 0.05 * Math.sin(time * 0.3);
        const shake = matrix.decay * 16;
        for (let i = 0; i < count; i++) {
            const a = i * turn + time * 0.05;
            const r = Math.sqrt(i / count) * horizon * (0.55 + matrix.bias * 0.35);
            const jx = Math.sin(i * 13.7 + time * 37) * shake;
            const jy = Math.cos(i * 9.3 + time * 29) * shake;
            ctx.fillStyle = `hsla(${hue}, 85%, ${45 + (i % 25)}%, ${0.35 + matrix.bias * 0.4})`;
            ctx.beginPath();
            ctx.arc(cx + Math.cos(a) * r + jx, cy + Math.sin(a) * r + jy, Math.max(0.6, 1.8 - matrix.decay), 0, TAU);
            ctx.fill();
        }

        // Event horizon and core.
        ctx.strokeStyle = `hsla(${hue}, 100%, 65%, ${state.synced ? 0.8 : 0.35})`;
        ctx.lineWidth = state.synced ? 2 : 1;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.arc(cx, cy, horizon, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#05050a';
        ctx.beginPath();
        ctx.arc(cx, cy, 10, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = `hsl(${hue}, 85%, 65%)`;
        ctx.stroke();

        this.serpent.gap = Math.max(4, Math.min(width, height) * 0.014);
        this.serpent.update(cx + Math.cos(player.angle) * player.radius, cy + Math.sin(player.angle) * player.radius);
        this.serpent.draw(ctx, `hsl(${CLASSIC_SPECTRUM[player.colorIndex]}, 100%, 65%)`);
    }
}
