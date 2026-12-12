/**
 * Canvas renderer for the arena: scale-patterned backdrop, the Fibonacci
 * spiral galaxy, drifting motes, the Naga eye (which watches the serpent,
 * blinks, and glows in the next gate's colour), the orbit lane, the laser
 * gates and the glowing serpent. Drawing works in "orbit units": the canvas
 * is scaled so 1 unit is about half the arena.
 */
import { HUES, clamp, gateAt, gateColor, orbitAt, serpentLength } from './game.js';
import { drawGalaxy, galaxyFor } from './galaxy.js';
import { drawEye } from './eye.js';
import { noise } from './noise.js';

const TAU = Math.PI * 2;
const hsla = (hue, light, alpha = 1) => `hsla(${hue}, 79%, ${light}%, ${alpha})`;
/** Move hue `from` toward `to` along the shorter way round the colour wheel. */
const approachHue = (from, to, amount) => {
    const delta = ((to - from + 540) % 360) - 180;
    return (from + delta * amount + 360) % 360;
};

export class Renderer {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.backdrop = document.createElement('canvas');
        this.history = [];
        this.clock = undefined;
        this.eyeHue = HUES[0];
        this.galaxy = null;
        this.previousGalaxy = null;
        this.galaxyFade = 1;
        this.galaxyKey = '';
        this.motes = Array.from({ length: 140 }, (_, i) => ({
            radius: 0.3 + noise(i + 901) * 1.6,
            angle: noise(i + 77) * TAU,
            burst: 0,
            size: 0.003 + noise(i + 5) * 0.006,
        }));
        this.flared = false;
        this.flash = null;
        this.lastGates = 0;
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
        const now = performance.now() / 1000;
        const dt = this.clock === undefined ? 0 : Math.min(now - this.clock, 0.05);
        this.clock = now;

        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.drawImage(this.backdrop, 0, 0, this.width, this.height);
        ctx.save();
        ctx.translate(this.width / 2, this.height / 2);
        ctx.scale(size, size);

        const target = gateColor(state, state.gates);
        const hue = HUES[target];
        this.eyeHue = approachHue(this.eyeHue, hue, Math.min(1, dt * 4));
        const orbit = (theta) => orbitAt(theta, time, state.matrix, state.level);

        this.updateGalaxy(state, hue, dt);
        if (this.previousGalaxy) drawGalaxy(ctx, this.previousGalaxy, now, 1 - this.galaxyFade);
        drawGalaxy(ctx, this.galaxy, now, this.galaxyFade);
        this.drawMotes(state, dt);
        drawEye(ctx, state, time, now, this.eyeHue);
        this.drawOrbit(orbit, this.eyeHue);
        this.drawGates(state, orbit, now);

        // Keep a short trail of (angle, offset) samples for the serpent body.
        if (history.length && (state.angle < history.at(-1).angle || state.time === 0)) history.length = 0;
        if (!history.length || state.angle > history.at(-1).angle) history.push({ angle: state.angle, offset: state.offset });
        while (history.length > 2 && history[1].angle < state.angle - 1.95) history.shift();

        this.drawSerpent(state, orbit, collapse);
        ctx.restore();
    }

    /** Swap in a new galaxy whenever the target gate changes, cross-fading from the old one. */
    updateGalaxy(state, hue, dt) {
        const key = `${state.seed}:${state.gates}`;
        if (key !== this.galaxyKey) {
            this.galaxyKey = key;
            this.previousGalaxy = this.galaxy;
            this.galaxy = galaxyFor(state.gates, hue, state.seed);
            this.galaxyFade = this.previousGalaxy ? 0 : 1;
        }
        this.galaxyFade = Math.min(1, this.galaxyFade + dt * 1.6);
        if (this.galaxyFade >= 1) this.previousGalaxy = null;
    }

    /**
     * Dust motes that circle with the galaxy and sink toward the pupil as
     * gravity rises. When a run is lost they flare outward in a burst.
     */
    drawMotes(state, dt) {
        const { ctx } = this;
        const direction = this.galaxy?.direction ?? 1;
        if (state.loss && !this.flared) {
            this.flared = true;
            for (const mote of this.motes) mote.burst = 1.5 + Math.random() * 2.5;
        } else if (!state.loss) {
            this.flared = false;
        }
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        for (const mote of this.motes) {
            mote.angle += direction * (0.04 + 0.12 / mote.radius) * dt;
            mote.radius += (mote.burst - state.gravity * 0.35) * dt;
            mote.burst *= Math.exp(-dt * 2.2);
            if (mote.radius < 0.18 || mote.radius > 2.2) {
                mote.radius = mote.radius < 0.18 ? 1.6 + Math.random() * 0.5 : 0.25 + Math.random() * 0.4;
                mote.angle = Math.random() * TAU;
            }
            const hot = mote.burst > 0.2;
            ctx.fillStyle = hot ? hsla(14, 70, 0.8) : hsla(this.eyeHue, 75, 0.35);
            ctx.beginPath();
            ctx.arc(Math.cos(mote.angle) * mote.radius, Math.sin(mote.angle) * mote.radius, mote.size * (1 + state.gravity), 0, TAU);
            ctx.fill();
        }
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
        ctx.fillStyle = hsla(hue, 54, 0.1);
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

    /**
     * Current gate and the one after it. Each gate is a laser bar across one
     * half of the lane, in its own colour, with emitter nodes at both ends:
     * the serpent has to fly through the bar.
     */
    drawGates(state, orbit, now) {
        const { ctx } = this;
        for (let index = state.gates + 1; index >= state.gates; index--) {
            const { angle, offset, span } = gateAt(index);
            const { radius, lane } = orbit(angle);
            const hue = HUES[gateColor(state, index)];
            const current = index === state.gates;
            const at = (x) => radius + lane * x;
            const flicker = 0.85 + 0.15 * Math.sin(now * 37 + index * 5) * Math.sin(now * 23 + index);
            const pulse = current ? 1 + 0.25 * Math.sin(now * 6) : 1;
            ctx.save();
            ctx.rotate(angle);
            ctx.globalAlpha = current ? 1 : 0.45;
            ctx.globalCompositeOperation = 'lighter';
            ctx.lineCap = 'round';
            ctx.shadowColor = `hsl(${hue}, 100%, 60%)`;
            ctx.shadowBlur = 24;
            for (const [width, light, alpha] of [[0.08, 55, 0.22], [0.036, 60, 0.55], [0.013, 94, 1]]) {
                ctx.beginPath();
                ctx.moveTo(at(offset - span), 0);
                ctx.lineTo(at(offset + span), 0);
                ctx.lineWidth = width * pulse;
                ctx.strokeStyle = `hsla(${hue}, 100%, ${light}%, ${alpha * flicker})`;
                ctx.stroke();
            }

            // Emitter nodes at both ends of the bar.
            ctx.globalCompositeOperation = 'source-over';
            for (const x of [offset - span, offset + span]) {
                const s = 0.024;
                ctx.save();
                ctx.translate(at(x), 0);
                ctx.rotate(Math.PI / 4);
                ctx.shadowBlur = 14;
                ctx.fillStyle = '#16131f';
                ctx.fillRect(-s / 2, -s / 2, s, s);
                ctx.lineWidth = 0.005;
                ctx.strokeStyle = `hsl(${hue}, 100%, 72%)`;
                ctx.strokeRect(-s / 2, -s / 2, s, s);
                ctx.restore();
            }
            ctx.restore();
        }
        this.drawHitFlash(state, orbit, now);
    }

    /** Burst of light where the serpent last hit a gate. */
    drawHitFlash(state, orbit, now) {
        const { ctx } = this;
        if (state.gates < this.lastGates) this.flash = null;
        if (state.gates > this.lastGates) {
            const { angle, offset } = gateAt(state.gates - 1);
            this.flash = { angle, offset, hue: HUES[gateColor(state, state.gates - 1)], start: now };
        }
        this.lastGates = state.gates;
        if (!this.flash) return;
        const t = (now - this.flash.start) / 0.5;
        if (t > 1) {
            this.flash = null;
            return;
        }
        const { radius, lane } = orbit(this.flash.angle);
        const r = radius + lane * this.flash.offset;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.translate(Math.cos(this.flash.angle) * r, Math.sin(this.flash.angle) * r);
        const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 0.04 + t * 0.22);
        glow.addColorStop(0, `hsla(${this.flash.hue}, 100%, 85%, ${0.9 * (1 - t)})`);
        glow.addColorStop(1, `hsla(${this.flash.hue}, 100%, 60%, 0)`);
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(0, 0, 0.04 + t * 0.22, 0, TAU);
        ctx.fill();
        ctx.restore();
    }

    /**
     * The serpent: a glowing body that starts as a lone head and grows two
     * segments per gate cleared.
     */
    drawSerpent(state, orbit, collapse) {
        const { ctx, history } = this;
        const hue = HUES[state.playerColor];
        const segments = serpentLength(state.gates);
        const points = [];
        let cursor = history.length - 1;
        for (let i = 0; i < segments; i++) {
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
        if (points.length > 1) {
            ctx.beginPath();
            ctx.moveTo(...points[0]);
            points.slice(1).forEach((p) => ctx.lineTo(...p));
            ctx.lineWidth = 0.058;
            ctx.strokeStyle = hsla(hue, 48, 0.22);
            ctx.stroke();
            ctx.save();
            ctx.shadowColor = `hsl(${hue}, 100%, 60%)`;
            ctx.shadowBlur = 18;
            ctx.lineWidth = 0.033;
            ctx.strokeStyle = hsla(hue, 21);
            ctx.stroke();
            ctx.restore();
            ctx.lineWidth = 0.008;
            ctx.strokeStyle = hsla(hue, 75);
            ctx.stroke();
        }

        for (let i = points.length - 1; i >= 0; i--) {
            const [x, y] = points[i];
            const s = i ? 0.022 - i * 0.00055 : 0.039;
            // Heading: toward the previous segment, or along the orbit for a lone head.
            const rotation = points.length > 1
                ? Math.atan2((i > 0 ? points[i - 1] : points[1])[1] - y, (i > 0 ? points[i - 1] : points[1])[0] - x) + (i === 0 ? Math.PI : 0)
                : state.angle + Math.PI / 2;
            ctx.save();
            ctx.translate(x, y);
            ctx.rotate(rotation);
            if (i === 0) {
                ctx.shadowColor = `hsl(${hue}, 100%, 62%)`;
                ctx.shadowBlur = 22;
            }
            ctx.beginPath();
            ctx.moveTo(s * 1.38, 0);
            ctx.lineTo(0, -s);
            ctx.lineTo(-s, 0);
            ctx.lineTo(0, s);
            ctx.closePath();
            ctx.fillStyle = hsla(hue, i ? (i % 2 ? 41 : 62) : 83);
            ctx.fill();
            ctx.shadowBlur = 0;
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
