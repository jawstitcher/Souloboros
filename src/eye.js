/**
 * The Naga eye at the centre of the arena: an almond eye with a Fibonacci
 * iris that glows in the next laser gate's colour, follows the serpent's
 * head with its slit pupil, and blinks at pseudo-random moments.
 */
import { FIB } from './game.js';
import { noise } from './noise.js';

const TAU = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const hsla = (hue, light, alpha = 1) => `hsla(${hue}, 79%, ${light}%, ${alpha})`;

/**
 * How open the eye is at `time` in seconds (1 open, 0 shut). Time is split
 * into 4 s windows and the eye blinks once in each, at a pseudo-random
 * moment, for 0.24 s.
 */
export function eyeOpenness(time) {
    const window = 4;
    const slot = Math.floor(time / window);
    const start = slot * window + 0.2 + noise(slot + 0.7) * 3.4;
    const t = (time - start) / 0.24;
    if (t < 0 || t > 1) return 1;
    return Math.abs(Math.cos(t * Math.PI));
}

/**
 * Draw the Naga eye. Its iris glows in the next gate's colour, the pupil and
 * iris follow the serpent's head around the orbit, and it blinks now and then.
 */
export function drawEye(ctx, state, time, now, hue) {
    const open = Math.max(0.04, eyeOpenness(now));
    // Where the eye is looking: toward the serpent's head.
    const lookX = Math.cos(state.angle) * 0.17;
    const lookY = Math.sin(state.angle) * 0.1;
    const almond = () => {
        ctx.beginPath();
        ctx.moveTo(-1.55, 0.1);
        ctx.bezierCurveTo(-0.83, -0.07 * open, -0.87, -0.73 * open, 0, -0.7 * open);
        ctx.bezierCurveTo(0.69, -0.75 * open, 1.07, -0.03 * open, 1.55, -0.13);
        ctx.bezierCurveTo(0.96, 0.06 * open, 0.67, 0.76 * open, 0, 0.7 * open);
        ctx.bezierCurveTo(-0.79, 0.72 * open, -0.96, 0.22 * open, -1.55, 0.1);
        ctx.closePath();
    };

    // Outer glow in the target colour.
    ctx.save();
    almond();
    ctx.shadowColor = `hsla(${hue}, 90%, 60%, 0.55)`;
    ctx.shadowBlur = 40;
    ctx.fillStyle = '#0b0912';
    ctx.fill();
    ctx.restore();

    ctx.save();
    almond();
    ctx.clip();
    ctx.translate(lookX, lookY);
    const iris = ctx.createRadialGradient(-0.06, -0.05, 0.05, 0, 0, 0.74);
    iris.addColorStop(0, `hsl(${hue}, 95%, 86%)`);
    iris.addColorStop(0.32, `hsl(${hue}, 68%, 46%)`);
    iris.addColorStop(0.63, `hsl(${hue + 25}, 55%, 24%)`);
    iris.addColorStop(0.87, `hsl(${hue + 40}, 40%, 11%)`);
    iris.addColorStop(1, '#120e19');
    ctx.fillStyle = iris;
    ctx.fillRect(-1.8, -0.8, 3.6, 1.6);
    // Iris fibres.
    for (let i = 0; i < 210; i++) {
        const a = (i * TAU) / 210;
        const reach = 0.54 + noise(i + 12) * 0.32;
        const bend = (noise(i + 571) - 0.5) * 0.26;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 0.15, Math.sin(a) * 0.15);
        ctx.quadraticCurveTo(Math.cos(a + bend) * 0.48, Math.sin(a + bend) * 0.48, Math.cos(a + bend * 0.6) * reach, Math.sin(a + bend * 0.6) * reach);
        ctx.lineWidth = 0.002 + noise(i) * 0.005;
        ctx.strokeStyle = hsla(hue - 20 + noise(i + 312) * 40, 40 + noise(i + 222) * 40, 0.18 + noise(i + 85) * 0.38);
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
    // Slit pupil, shifted further than the iris so the eye reads as turning.
    ctx.translate(lookX * 0.4, lookY * 0.4);
    ctx.beginPath();
    ctx.moveTo(0.025, -0.39);
    ctx.bezierCurveTo(0.12, -0.18, 0.165, 0.18, -0.018, 0.4);
    ctx.bezierCurveTo(-0.13, 0.16, -0.13, -0.14, 0.025, -0.39);
    ctx.fillStyle = '#07060e';
    ctx.fill();
    ctx.lineWidth = 0.009;
    ctx.strokeStyle = `hsla(${hue}, 90%, 72%, 0.8)`;
    ctx.stroke();
    // Catchlight.
    ctx.rotate(-0.5);
    ctx.beginPath();
    ctx.ellipse(-0.2, -0.27, 0.102, 0.025, 0, 0, TAU);
    ctx.fillStyle = 'rgba(255, 240, 225, 0.47)';
    ctx.fill();
    ctx.restore();

    // Eyelid rim.
    almond();
    ctx.lineWidth = 0.013;
    ctx.strokeStyle = `hsla(${hue}, 70%, 62%, 0.75)`;
    ctx.stroke();
}
