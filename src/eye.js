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
    ctx.restore();

    drawLens(ctx, almond, hue, now);

    // Eyelid: a dark outer edge for depth, then the coloured rim.
    almond();
    ctx.lineWidth = 0.04;
    ctx.strokeStyle = 'rgba(3, 2, 8, 0.85)';
    ctx.stroke();
    ctx.lineWidth = 0.012;
    ctx.strokeStyle = `hsla(${hue}, 70%, 62%, 0.8)`;
    ctx.stroke();
}

/**
 * The glassy cornea over the iris, drawn without the look offset so the
 * reflections stay put while the pupil moves under them: a dark limbal
 * ring, spherical shading, the upper lid's shadow, a window-shaped
 * specular highlight with a sharp glint, and a coloured Fresnel rim.
 */
function drawLens(ctx, almond, hue, now) {
    ctx.save();
    almond();
    ctx.clip();

    // Limbal ring: the dark edge of the iris that makes eyes read as round.
    ctx.beginPath();
    ctx.arc(0, 0, 0.68, 0, TAU);
    ctx.lineWidth = 0.09;
    ctx.strokeStyle = 'rgba(2, 1, 6, 0.55)';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 0.62, 0, TAU);
    ctx.lineWidth = 0.006;
    ctx.strokeStyle = `hsla(${hue}, 90%, 70%, 0.25)`;
    ctx.stroke();

    // Spherical shading: lit from the upper left, falling off to the rim.
    const dome = ctx.createRadialGradient(-0.28, -0.3, 0.05, 0, 0, 1.25);
    dome.addColorStop(0, 'rgba(255, 255, 255, 0.10)');
    dome.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
    dome.addColorStop(1, 'rgba(0, 0, 0, 0.7)');
    ctx.fillStyle = dome;
    ctx.fillRect(-1.6, -0.8, 3.2, 1.6);

    // Shadow cast by the upper lid.
    const lid = ctx.createLinearGradient(0, -0.75, 0, -0.25);
    lid.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
    lid.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = lid;
    ctx.fillRect(-1.6, -0.8, 3.2, 0.6);

    ctx.globalCompositeOperation = 'lighter';
    // Window reflection: a soft curved pane, upper left.
    ctx.save();
    ctx.translate(-0.33, -0.36);
    ctx.rotate(-0.42);
    const pane = ctx.createLinearGradient(0, -0.07, 0, 0.07);
    pane.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
    pane.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = pane;
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.21, 0.065, 0, Math.PI, TAU);
    ctx.ellipse(0, 0.01, 0.21, 0.03, 0, TAU, Math.PI, true);
    ctx.fill();
    ctx.restore();
    // Sharp glint that breathes slightly.
    const glint = 0.022 + 0.004 * Math.sin(now * 1.7);
    const spark = ctx.createRadialGradient(-0.12, -0.44, 0, -0.12, -0.44, glint * 2.4);
    spark.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    spark.addColorStop(0.4, 'rgba(255, 255, 255, 0.5)');
    spark.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = spark;
    ctx.beginPath();
    ctx.arc(-0.12, -0.44, glint * 2.4, 0, TAU);
    ctx.fill();
    // Faint bounce light, lower right, in the gate colour.
    ctx.beginPath();
    ctx.arc(0, 0, 0.5, 0.35, 1.05);
    ctx.lineWidth = 0.018;
    ctx.lineCap = 'round';
    ctx.strokeStyle = `hsla(${hue}, 100%, 75%, 0.22)`;
    ctx.stroke();
    // Fresnel rim: the wet edge of the eye catching coloured light.
    almond();
    ctx.lineWidth = 0.05;
    ctx.strokeStyle = `hsla(${hue}, 90%, 65%, 0.18)`;
    ctx.stroke();
    ctx.restore();
}
