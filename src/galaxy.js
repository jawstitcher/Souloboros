/**
 * The Fibonacci spiral galaxy that turns around the Naga eye. Its arms follow
 * golden spirals (radius grows by φ every quarter turn) and its stars are
 * scattered with the golden angle. Each gate gets its own galaxy: the colour
 * of that gate's laser, a spin direction, an arm count and a tightness.
 */

import { noise } from './noise.js';

const TAU = Math.PI * 2;
const PHI = (1 + Math.sqrt(5)) / 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Arm counts to choose from: Fibonacci numbers. */
export const ARM_COUNTS = [2, 3, 5, 8];
/** Star counts to choose from: Fibonacci numbers. */
export const STAR_COUNTS = [377, 610, 987];
const INNER_RADIUS = 0.2;
const OUTER_RADIUS = 1.9;


/**
 * Parameters of the galaxy shown while gate `index` is the target.
 * `seed` is the run seed, so every run (and every gate) looks different,
 * but a given run and gate always look the same.
 */
export function galaxyFor(index, hue, seed = 0) {
    const r = (k) => noise(index * 13.37 + seed * 0.0001 + k);
    return {
        hue,
        direction: index === 0 ? 1 : r(1) < 0.5 ? -1 : 1,
        arms: index === 0 ? 2 : ARM_COUNTS[Math.floor(r(2) * ARM_COUNTS.length)],
        stars: STAR_COUNTS[index === 0 ? 0 : Math.floor(r(3) * STAR_COUNTS.length)],
        /** How many quarter turns of the golden spiral fit in: higher winds tighter. */
        tightness: index === 0 ? 1 : 0.75 + r(4) * 0.6,
        spin: 0.05 + r(5) * 0.07,
        scatter: 0.18 + r(6) * 0.22,
        tilt: r(7) * TAU,
    };
}

/** Angle along a golden spiral at which it reaches `radius`. */
export function spiralAngle(radius, tightness = 1) {
    return (Math.log(radius / INNER_RADIUS) / Math.log(PHI)) * (Math.PI / 2) * tightness;
}

/**
 * Draw `galaxy` into `ctx` (already centred and scaled to orbit units) at
 * `alpha` opacity. `time` is in seconds.
 */
export function drawGalaxy(ctx, galaxy, time, alpha) {
    if (alpha <= 0.01) return;
    const { hue, direction, arms, stars, tightness, spin, scatter, tilt } = galaxy;
    const turn = tilt + direction * time * spin;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Faint golden-spiral arm ribbons.
    ctx.lineCap = 'round';
    for (let arm = 0; arm < arms; arm++) {
        const base = (arm * TAU) / arms + turn;
        ctx.beginPath();
        for (let k = 0; k <= 80; k++) {
            const radius = INNER_RADIUS * (OUTER_RADIUS / INNER_RADIUS) ** (k / 80);
            const a = base + direction * spiralAngle(radius, tightness);
            const x = Math.cos(a) * radius;
            const y = Math.sin(a) * radius;
            if (k === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
        }
        ctx.lineWidth = 0.09;
        ctx.strokeStyle = `hsla(${hue}, 80%, 55%, ${0.1 * alpha})`;
        ctx.stroke();
        ctx.lineWidth = 0.012;
        ctx.strokeStyle = `hsla(${hue}, 90%, 70%, ${0.2 * alpha})`;
        ctx.stroke();
    }

    // Stars: most sit along the arms, every fifth is a golden-angle phyllotaxis star.
    for (let i = 0; i < stars; i++) {
        const t = i / stars;
        const radius = INNER_RADIUS + Math.sqrt(t) * (OUTER_RADIUS - INNER_RADIUS);
        let a;
        if (i % 5 === 0) {
            a = i * GOLDEN_ANGLE + turn * 0.6;
        } else {
            const base = ((i % arms) * TAU) / arms + turn;
            const spread = (noise(i + 0.5) - 0.5) * scatter * (1.4 - t * 0.6);
            a = base + direction * spiralAngle(radius, tightness) + spread;
        }
        const twinkle = 0.6 + 0.4 * Math.sin(time * (1.5 + noise(i + 3) * 3) + i);
        const fade = (1 - t * 0.55) * twinkle * alpha;
        const bright = i % 13 === 0;
        ctx.fillStyle = `hsla(${hue + (noise(i + 9) - 0.5) * 40}, 85%, ${bright ? 85 : 62}%, ${(bright ? 1 : 0.6) * fade})`;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * radius, Math.sin(a) * radius, bright ? 0.009 : 0.0035 + noise(i + 7) * 0.004, 0, TAU);
        ctx.fill();
    }
    ctx.restore();
}
