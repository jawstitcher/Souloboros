/**
 * Canvas renderer for the arena: scale-patterned backdrop, the Naga eye with
 * its Fibonacci iris, the orbit lane, the gates and the serpent. Drawing works
 * in "orbit units": the canvas is scaled so 1 unit is about half the arena.
 */
import { HUES, FIB, clamp, gateAt, orbitAt } from './game.js';

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const hsla = (hue, light, alpha = 1) => `hsla(${hue}, 79%, ${light}%, ${alpha})`;
/** Deterministic pseudo-random number in [0, 1) for a seed. */
const noise = (seed) => ((Math.sin(seed * 127.1 + 311.7) * 43758.5453 % 1) + 1) % 1;

export class Renderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.backdrop = document.createElement('canvas');
        this.history = [];
        this.resize();
        new ResizeObserver(() => this.resize()).observe(canvas);
    }

    /** Re-size both canvases and repaint the static backdrop. */
    resize() {
        const { width, height } = this.canvas.getBoundingClientRect();
        if (!width || !height) return;
        this.dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.width = width;
        this.height = height;
        this.size = Math.min(width * 0.53, height * 0.54);
        this.backdrop.width = this.canvas.width = Math.round(width * this.dpr);
        this.backdrop.height = this.canvas.height = Math.round(height * this.dpr);

        const ctx = this.backdrop.getContext('2d');
        ctx.scale(this.dpr, this.dpr);
        const glow = ctx.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.max(width, height) * 0.62);
        glow.addColorStop(0, '#272032');
        glow.addColorStop(0.44, '#100e1a');
        glow.addColorStop(1, '#070810');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);

        // Faint serpent-scale tiling.
        const tile = 28;
        for (let row = -1; row <= Math.ceil(height / 15); row++) {
            for (let col = -1; col <= Math.ceil(width / tile); col++) {
                const x = (col + (row % 2) * 0.5) * tile;
                const y = row * 15;
                const seed = col * 61 + row * 31;
                const fade = Math.min(1, Math.abs(x - width / 2) / (width * 0.5) + 0.16);
                ctx.beginPath();
                ctx.moveTo(x - tile / 2, y);
                ctx.quadraticCurveTo(x, y - 15, x + tile / 2, y);
                ctx.quadraticCurveTo(x + tile * 0.26, y + 7, x, y + 13);
                ctx.quadraticCurveTo(x - tile * 0.26, y + 7, x - tile / 2, y);
                ctx.fillStyle = hsla(286 + noise(seed) * 32, 42, 0.07 * fade * noise(seed + 1));
                ctx.fill();
                ctx.strokeStyle = hsla(258, 70, 0.1 * fade);
                ctx.stroke();
            }
        }
        // Stars.
        for (let i = 0; i < 190; i++) {
            const radius = noise(i + 387) ** 4 * 1.35 + 0.25;
            ctx.fillStyle = hsla(i % 3 ? 185 : 39, 84, 0.12 + noise(i + 190) * 0.5);
            ctx.beginPath();
            ctx.arc(noise(i + 31) * width, noise(i + 227) * height, radius, 0, TAU);
            ctx.fill();
        }
    }

    /**
     * Draw one frame. `time` drives ambient motion; `collapse` (0..1) pulls
     * the serpent into the pupil after a loss.
     */
    update(state, time, collapse = 0) {
        const { ctx, size, history } = this;
        if (!size) return;
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.drawImage(this.backdrop, 0, 0, this.width, this.height);
        ctx.save();
        ctx.translate(this.width / 2, this.height / 2);
        ctx.scale(size, size);

        const hue = HUES[state.matrix.colorIndex];
        const orbit = (theta) => orbitAt(theta, time, state.matrix, state.level);
        this.drawEye(state, time, hue);
        this.drawOrbit(orbit, hue);
        this.drawGates(state, orbit, hue);

        // Keep a short trail of (angle, offset) samples for the serpent body.
        if (history.length && (state.angle < history.at(-1).angle || state.time === 0)) history.length = 0;
        if (!history.length || state.angle > history.at(-1).angle) history.push({ angle: state.angle, offset: state.offset });
        while (history.length > 2 && history[1].angle < state.angle - 1.95) history.shift();

        this.drawSerpent(state, orbit, collapse);
        ctx.restore();
    }

    drawEye(state, time, hue) {
        const { ctx } = this;
        const almond = () => {
            ctx.beginPath();
            ctx.moveTo(-1.55, 0.1);
            ctx.bezierCurveTo(-0.83, -0.07, -0.87, -0.73, 0, -0.7);
            ctx.bezierCurveTo(0.69, -0.75, 1.07, -0.03, 1.55, -0.13);
            ctx.bezierCurveTo(0.96, 0.06, 0.67, 0.76, 0, 0.7);
            ctx.bezierCurveTo(-0.79, 0.72, -0.96, 0.22, -1.55, 0.1);
            ctx.closePath();
        };
        const iris = ctx.createRadialGradient(-0.06, -0.05, 0.05, 0, 0, 0.74);
        iris.addColorStop(0, '#ffe5a0');
        iris.addColorStop(0.32, '#ad552d');
        iris.addColorStop(0.63, '#6d263e');
        iris.addColorStop(0.87, '#2c1528');
        iris.addColorStop(1, '#120e19');

        ctx.save();
        almond();
        ctx.clip();
        ctx.fillStyle = iris;
        ctx.fillRect(-1.6, -0.8, 3.2, 1.6);
        // Iris fibres.
        for (let i = 0; i < 210; i++) {
            const a = (i * TAU) / 210;
            const reach = 0.54 + noise(i + 12) * 0.32;
            const bend = (noise(i + 571) - 0.5) * 0.26;
            ctx.beginPath();
            ctx.moveTo(Math.cos(a) * 0.15, Math.sin(a) * 0.15);
            ctx.quadraticCurveTo(Math.cos(a + bend) * 0.48, Math.sin(a + bend) * 0.48, Math.cos(a + bend * 0.6) * reach, Math.sin(a + bend * 0.6) * reach);
            ctx.lineWidth = 0.002 + noise(i) * 0.005;
            ctx.strokeStyle = hsla(17 + noise(i + 312) * 47, 35 + noise(i + 222) * 38, 0.18 + noise(i + 85) * 0.38);
            ctx.stroke();
        }
        // Fibonacci phyllotaxis dots, one pattern per sector.
        const { matrix } = state;
        const pattern = state.level % FIB.length;
        const fib = FIB[pattern];
        const petals = [0, 3, 5, 8, 13, 21][pattern];
        const count = fib * Math.round(3 + matrix.complexity * 3);
        const turn = GOLDEN_ANGLE + matrix.mutation * 0.035 * Math.sin(time * 0.7);
        for (let i = 0; i < count; i++) {
            const t = i / count;
            const a = i * turn + time * 0.12 + (pattern % 2 ? t * 1.2 : -t * 0.4);
            const petal = petals ? 1 + (0.16 - pattern * 0.014) * Math.cos(a * petals + t * 3 - time * 0.22) : 1;
            const r = 0.13 + Math.sqrt(t) * (0.33 + matrix.bias * 0.15) * petal;
            const jitter = Math.sin(i * 23.1 + time * 31) * matrix.decay * 0.05;
            ctx.fillStyle = hsla(hue, i % 7 === 0 ? 86 : 63, i % 7 === 0 ? 0.78 : 0.48);
            ctx.beginPath();
            ctx.arc(Math.cos(a) * r + jitter, Math.sin(a) * r - jitter, (i % 7 === 0 ? 0.008 : 0.004) + 0.035 / fib, 0, TAU);
            ctx.fill();
        }
        ctx.restore();

        almond();
        ctx.lineWidth = 0.013;
        ctx.strokeStyle = hsla(348, 58, 0.62);
        ctx.stroke();
        // Slit pupil.
        ctx.beginPath();
        ctx.moveTo(0.025, -0.39);
        ctx.bezierCurveTo(0.12, -0.18, 0.165, 0.18, -0.018, 0.4);
        ctx.bezierCurveTo(-0.13, 0.16, -0.13, -0.14, 0.025, -0.39);
        ctx.fillStyle = '#07060e';
        ctx.fill();
        ctx.lineWidth = 0.009;
        ctx.strokeStyle = hsla(38, 71, 0.7);
        ctx.stroke();
        // Catchlight.
        ctx.save();
        ctx.rotate(-0.5);
        ctx.beginPath();
        ctx.ellipse(-0.2, -0.27, 0.102, 0.025, 0, 0, TAU);
        ctx.fillStyle = 'rgba(255, 230, 209, 0.47)';
        ctx.fill();
        ctx.restore();
    }

    drawOrbit(orbit, hue) {
        const { ctx } = this;
        const trace = (side, reverse = false) => {
            for (let i = 0; i <= 120; i++) {
                const theta = ((reverse ? 120 - i : i) * TAU) / 120;
                const { radius, lane } = orbit(theta);
                const r = radius + side * lane;
                if (i === 0) ctx.moveTo(Math.cos(theta) * r, Math.sin(theta) * r);
                else ctx.lineTo(Math.cos(theta) * r, Math.sin(theta) * r);
            }
            ctx.closePath();
        };
        ctx.beginPath();
        trace(-1, true);
        trace(1);
        ctx.fillStyle = hsla(hue, 54, 0.12);
        ctx.fill();
        ctx.strokeStyle = hsla(hue, 70, 0.47);
        ctx.lineWidth = 0.004;
        ctx.stroke();
        ctx.beginPath();
        trace(0);
        ctx.setLineDash([0.012, 0.022]);
        ctx.strokeStyle = hsla(hue, 76, 0.34);
        ctx.stroke();
        ctx.setLineDash([]);
    }

    /** Current gate and the one after it, with asteroids filling the blocked lane. */
    drawGates(state, orbit, hue) {
        const { ctx } = this;
        for (let index = state.gates + 1; index >= state.gates; index--) {
            const { angle, offset, opening } = gateAt(index);
            const { radius, lane } = orbit(angle);
            ctx.save();
            ctx.rotate(angle);
            ctx.globalAlpha = index === state.gates ? 1 : 0.56;
            ctx.strokeStyle = hsla(hue, 76, 0.92);
            ctx.lineWidth = 0.012;
            ctx.beginPath();
            ctx.moveTo(radius + lane * (offset - opening), 0);
            ctx.lineTo(radius + lane * (offset + opening), 0);
            ctx.stroke();

            const blocked = [[-1.06, offset - opening], [offset + opening, 1.06]];
            for (const [from, to] of blocked) {
                const rocks = Math.ceil((to - from) * 3);
                for (let k = 0; k < rocks; k++) {
                    const seed = index * 17 + k + from * 6;
                    const cx = radius + lane * (from + ((to - from) * (k + 0.5)) / rocks);
                    const cy = (noise(seed) - 0.5) * 0.035;
                    const rx = ((lane * (to - from)) / rocks) * 0.62;
                    const ry = 0.026 + noise(seed + 12) * 0.031;
                    ctx.beginPath();
                    for (let v = 0; v < 8; v++) {
                        const a = (v * TAU) / 8;
                        const lump = 0.8 + noise(seed + v) * 0.3;
                        const x = cx + Math.cos(a) * rx * lump;
                        const y = cy + Math.sin(a) * ry * lump;
                        if (v === 0) ctx.moveTo(x, y);
                        else ctx.lineTo(x, y);
                    }
                    ctx.closePath();
                    ctx.fillStyle = hsla(17 + noise(seed + 2) * 20, 19 + noise(seed + 3) * 13);
                    ctx.fill();
                    ctx.lineWidth = 0.005;
                    ctx.strokeStyle = hsla(25, 73, 0.75);
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.moveTo(cx - rx * 0.6, cy + ry * 0.2);
                    ctx.lineTo(cx + rx * 0.1, cy - ry * 0.48);
                    ctx.lineTo(cx + rx * 0.61, cy - ry * 0.15);
                    ctx.strokeStyle = hsla(35, 72, 0.43);
                    ctx.stroke();
                }
            }
            ctx.restore();
        }
    }

    drawSerpent(state, orbit, collapse) {
        const { ctx, history } = this;
        const hue = HUES[state.playerColor];
        const points = [];
        let cursor = history.length - 1;
        for (let i = 0; i < 25; i++) {
            const angle = state.angle - i * 0.064;
            while (cursor > 0 && history[cursor].angle > angle) cursor--;
            const a = history[cursor];
            const b = history[cursor + 1];
            const t = b ? clamp((angle - a.angle) / (b.angle - a.angle), 0, 1) : 0;
            const offset = a.offset + ((b?.offset ?? a.offset) - a.offset) * t;
            const { radius, lane } = orbit(angle);
            const r = (radius + offset * lane) * (1 - collapse * Math.exp(-i * 0.12));
            points.push([Math.cos(angle) * r, Math.sin(angle) * r]);
        }

        ctx.lineJoin = ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(...points[0]);
        points.slice(1).forEach((p) => ctx.lineTo(...p));
        ctx.lineWidth = 0.058;
        ctx.strokeStyle = hsla(hue, 48, 0.22);
        ctx.stroke();
        ctx.lineWidth = 0.033;
        ctx.strokeStyle = hsla(hue, 21);
        ctx.stroke();
        ctx.lineWidth = 0.008;
        ctx.strokeStyle = hsla(hue, 75);
        ctx.stroke();

        for (let i = points.length - 1; i >= 0; i--) {
            const [x, y] = points[i];
            const toward = i > 0 ? points[i - 1] : points[1];
            const s = i ? 0.022 - i * 0.00055 : 0.039;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(Math.atan2(toward[1] - y, toward[0] - x) + (i === 0 ? Math.PI : 0));
            ctx.beginPath();
            ctx.moveTo(s * 1.38, 0);
            ctx.lineTo(0, -s);
            ctx.lineTo(-s, 0);
            ctx.lineTo(0, s);
            ctx.closePath();
            ctx.fillStyle = hsla(hue, i ? (i % 2 ? 41 : 62) : 83);
            ctx.fill();
            ctx.lineWidth = 0.003;
            ctx.strokeStyle = hsla(hue, 87, 0.84);
            ctx.stroke();
            ctx.fillStyle = '#131222';
            if (i === 0) {
                ctx.fillRect(s * 0.26, -s * 0.49, 0.009, 0.009);
                ctx.fillRect(s * 0.26, s * 0.27, 0.009, 0.009);
            } else {
                ctx.fillRect(-s * 0.18, -s * 0.23, s * 0.41, s * 0.46);
            }
            ctx.restore();
        }
    }
}
