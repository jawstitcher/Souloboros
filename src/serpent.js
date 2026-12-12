/**
 * The serpent (soulpent), drawn as a laser: a dark outline that cuts it out
 * of the bright eye behind it, a coloured glow, and a white-hot core. Behind
 * it runs a fading ribbon of light over a dark shadow trail. The body starts
 * as a lone head and grows two segments per gate.
 */
import { HUES, clamp, serpentLength } from './game.js';

const SEGMENT_GAP = 0.064;
/** How far back (radians) the light trail reaches behind the head. */
const TRAIL_ARC = 1.85;

/**
 * Position of the serpent at `angle`, interpolated from the recent
 * (angle, offset) `history` samples. `cursor` speeds up sequential lookups.
 */
function sampler(history, orbit, collapse) {
    let cursor = history.length - 1;
    return (angle, index) => {
        while (cursor > 0 && history[cursor].angle > angle) cursor--;
        const a = history[cursor];
        const b = history[cursor + 1];
        const t = b ? clamp((angle - a.angle) / (b.angle - a.angle), 0, 1) : 0;
        const offset = a.offset + ((b?.offset ?? a.offset) - a.offset) * t;
        const { radius, lane } = orbit(angle);
        const r = (radius + offset * lane) * (1 - collapse * Math.exp(-index * 0.12));
        return [Math.cos(angle) * r, Math.sin(angle) * r];
    };
}

/** Stroke a polyline in pieces so width and alpha can taper along it. */
function taperedStroke(ctx, points, style) {
    // Butt caps: round caps would overlap between pieces and look beaded.
    ctx.lineCap = 'butt';
    for (let i = 1; i < points.length; i++) {
        const fade = 1 - i / points.length;
        ctx.beginPath();
        ctx.moveTo(...points[i - 1]);
        ctx.lineTo(...points[i]);
        style(fade);
        ctx.stroke();
    }
}

export function drawSerpent(ctx, state, history, orbit, collapse) {
    const hue = HUES[state.playerColor];
    const segments = state.segments ?? serpentLength(state.gates);
    const firstAngle = history[0]?.angle ?? state.angle;

    // Light trail, sampled back along the recorded path.
    const trail = [];
    const sampleTrail = sampler(history, orbit, collapse);
    for (let d = 0; d <= TRAIL_ARC && state.angle - d >= firstAngle; d += 0.03) {
        trail.push(sampleTrail(state.angle - d, d / SEGMENT_GAP));
    }
    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';
    taperedStroke(ctx, trail, (fade) => {
        ctx.lineWidth = 0.02 + 0.05 * fade;
        ctx.strokeStyle = `rgba(2, 1, 6, ${0.55 * fade})`;
    });
    ctx.globalCompositeOperation = 'lighter';
    taperedStroke(ctx, trail, (fade) => {
        ctx.lineWidth = 0.004 + 0.03 * fade;
        ctx.strokeStyle = `hsla(${hue}, 100%, 62%, ${0.6 * fade * fade})`;
    });
    ctx.restore();

    const sampleBody = sampler(history, orbit, collapse);
    const points = [];
    for (let i = 0; i < segments; i++) points.push(sampleBody(state.angle - i * SEGMENT_GAP, i));

    ctx.save();
    ctx.lineJoin = ctx.lineCap = 'round';
    if (points.length > 1) {
        const body = () => {
            ctx.beginPath();
            ctx.moveTo(...points[0]);
            points.slice(1).forEach((p) => ctx.lineTo(...p));
        };
        // Dark cut-out so the serpent never blends into the eye.
        body();
        ctx.lineWidth = 0.062;
        ctx.strokeStyle = 'rgba(2, 1, 6, 0.9)';
        ctx.stroke();
        // Laser: coloured glow, saturated beam, white-hot core.
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.shadowColor = `hsl(${hue}, 100%, 55%)`;
        ctx.shadowBlur = 22;
        body();
        ctx.lineWidth = 0.034;
        ctx.strokeStyle = `hsla(${hue}, 100%, 50%, 0.75)`;
        ctx.stroke();
        ctx.shadowBlur = 0;
        ctx.lineWidth = 0.014;
        ctx.strokeStyle = `hsla(${hue}, 100%, 75%, 1)`;
        ctx.stroke();
        ctx.lineWidth = 0.005;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.stroke();
        ctx.restore();
    }

    // Scales and head.
    for (let i = points.length - 1; i >= 0; i--) {
        const [x, y] = points[i];
        const s = i ? 0.02 - i * 0.0005 : 0.04;
        const toward = i > 0 ? points[i - 1] : points[1];
        const rotation = toward
            ? Math.atan2(toward[1] - y, toward[0] - x) + (i === 0 ? Math.PI : 0)
            : state.angle + Math.PI / 2;
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rotation);
        const diamond = () => {
            ctx.beginPath();
            ctx.moveTo(s * 1.38, 0);
            ctx.lineTo(0, -s);
            ctx.lineTo(-s, 0);
            ctx.lineTo(0, s);
            ctx.closePath();
        };
        diamond();
        ctx.lineWidth = 0.012;
        ctx.strokeStyle = 'rgba(2, 1, 6, 0.9)';
        ctx.stroke();
        if (i === 0) {
            ctx.shadowColor = `hsl(${hue}, 100%, 60%)`;
            ctx.shadowBlur = 26;
        }
        ctx.fillStyle = i ? `hsl(${hue}, 100%, ${i % 2 ? 45 : 62}%)` : `hsl(${hue}, 100%, 88%)`;
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.lineWidth = 0.003;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.stroke();
        ctx.fillStyle = '#07060e';
        if (i === 0) {
            ctx.fillRect(s * 0.26, -s * 0.49, 0.009, 0.009);
            ctx.fillRect(s * 0.26, s * 0.27, 0.009, 0.009);
        } else {
            ctx.fillRect(-s * 0.18, -s * 0.23, s * 0.41, s * 0.46);
        }
        ctx.restore();
    }
    ctx.restore();
}
