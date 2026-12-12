/**
 * Souloboros entry point: wires the DOM (HUD, controls, flight log dialog)
 * to the game model and renderer, runs the fixed-step game loop, plays the
 * soundscape, and saves finished runs to the /api/records Netlify function.
 */
import './style.css';
import { HUES, FIB, SPECTRUM, clamp, wrap, scoreFor, createState, gateAt, gateColor, step } from './game.js';
import { Renderer } from './renderer.js';
import { Soundscape } from './audio.js';
import { CLASSIC_SPECTRUM, ClassicRenderer, createClassicState, cycleClassicHue, stepClassic } from './classic.js';

const $ = (id) => document.getElementById(id);
const renderer = new Renderer($('void-canvas'));
const arena = $('arena');
const launchButton = $('launch');
const recordsDialog = $('records');
const pilotName = $('pilot-name');
const saveStatus = $('save-status');
const archiveStatus = $('archive-status');
const retrySave = $('retry-save');
const steerButtons = { Out: $('outward') };
const soundButton = $('sound');
const modeButton = $('mode');
const classicRenderer = new ClassicRenderer($('void-canvas'));
let classic = createClassicState();
/** 'orbit' is the laser-gate game; 'classic' is the original Fibonacci bloom sandbox. */
let mode = 'orbit';
const sound = new Soundscape();
/** Soulshard insights shown after a lost run. */
const INSIGHTS = [
    'Your chaos crystallized: order from the void.',
    'Entropy halted. The truth remains.',
    'Your unburnt fuel is now a beacon.',
    'From the ashes, clarity emerges.',
    'A true creator embraces the destruction.',
    'Fear is just misplaced momentum.',
];
/** Active steering inputs keyed by pointer id or key code. */
const held = new Map();
/** Finished runs waiting to be saved. */
const pendingRuns = [];
const MATRIX_KEYS = {
    a: ['complexity', -1], s: ['complexity', 1],
    q: ['mutation', -1], w: ['mutation', 1],
    e: ['bias', -1], r: ['bias', 1],
    d: ['decay', -1], f: ['decay', 1],
};
const pad = (value, length = 4) => String(value).padStart(length, '0');
const STEP = 1 / 120;

let state = createState();
let phase = 'idle';
let saving = false;
let best = null;
let recordsRequest;
let ambientTime = 0;
let collapse = 0;
let lastFrame;
let accumulator = 0;
let shownMatrixColor;
let resumeAfterDialog = false;
let shownSteer;
let shownPlayerColor;
let shownGates = 0;

function setText(id, text) {
    const el = $(id);
    if (el.textContent !== text) el.textContent = text;
}

function releaseInputs() {
    held.clear();
    lastFrame = undefined;
    accumulator = 0;
}

function setPhase(next) {
    phase = next;
    releaseInputs();
    const [label, button, message] = {
        idle: ['AWAITING LAUNCH', 'Launch orbit', 'Hold to rise, let go to fall. Fly through each laser gate in its colour.'],
        running: ['IN ORBIT', 'Pause', 'Hold to rise, release to sink. Match each gate\'s colour with ← / →.'],
        paused: ['ORBIT PAUSED', 'Resume orbit', 'Pick up where you left off.'],
        lost: ['ORBIT LOST', 'Fly again', state.loss],
    }[next];
    setText('flight-state', label);
    setText('flight-message', message);
    setText('insight', next === 'lost' ? `“${INSIGHTS[Math.floor(Math.random() * INSIGHTS.length)]}”` : '');
    launchButton.firstChild.textContent = `${button} `;
}

function toggleRun() {
    sound.start();
    if (phase === 'running') {
        setPhase('paused');
        return;
    }
    if (phase !== 'paused') {
        state = createState();
        ambientTime = 0;
        collapse = 0;
        shownGates = 0;
        if (!pendingRuns.length) saveStatus.textContent = '';
    }
    setPhase('running');
    arena.focus({ preventScroll: true });
}

function renderList(id, rows, leaderboard) {
    $(id).replaceChildren(...rows.map((row, i) => {
        const li = document.createElement('li');
        const label = document.createElement('span');
        const score = document.createElement('strong');
        label.textContent = leaderboard
            ? `${pad(i + 1, 2)} / ${row.name}`
            : `${new Date(row.createdAt).toLocaleDateString()} · ${row.gates} ${row.gates === 1 ? 'gate' : 'gates'}`;
        score.textContent = pad(row.score);
        li.append(label, score);
        return li;
    }));
}

function loadRecords() {
    if (recordsRequest) return recordsRequest;
    archiveStatus.textContent = 'Reading flight records…';
    recordsRequest = (async () => {
        try {
            const response = await fetch('/api/records', { signal: AbortSignal.timeout(8000) });
            if (!response.ok) throw new Error('Archive unavailable');
            const data = await response.json();
            best = Math.max(best ?? 0, data.best);
            if (!pilotName.dataset.edited && data.name) pilotName.value = data.name;
            renderList('leaders', data.leaders, true);
            renderList('recent', data.recent, false);
            archiveStatus.textContent = data.leaders.length
                ? (data.recent.length ? '' : 'No flights recorded on this browser yet.')
                : 'No recorded flights yet.';
        } catch {
            archiveStatus.textContent = 'Could not load flight records. Reopen the log to retry.';
        } finally {
            recordsRequest = null;
        }
    })();
    return recordsRequest;
}

async function savePendingRuns() {
    if (saving || !pendingRuns.length) return;
    saving = true;
    retrySave.hidden = true;
    saveStatus.textContent = 'Saving flight…';
    try {
        if (recordsRequest) await recordsRequest;
        while (pendingRuns.length) {
            const response = await fetch('/api/records', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(pendingRuns[0]),
                signal: AbortSignal.timeout(8000),
            });
            if (!response.ok) throw new Error('Could not save flight');
            pendingRuns.shift();
        }
        saveStatus.textContent = 'Flight saved to the archive.';
        if (recordsRequest) await recordsRequest;
        loadRecords();
    } catch {
        saveStatus.textContent = 'Flight not saved yet.';
        retrySave.hidden = false;
    } finally {
        saving = false;
    }
}

function endRun() {
    sound.crash();
    setPhase('lost');
    const durationMs = Math.round(state.time * 1000);
    best = Math.max(best ?? 0, scoreFor(durationMs, state.gates));
    const name = pilotName.value.trim();
    pendingRuns.push({
        id: crypto.randomUUID(),
        name: /^[\p{L}\p{N} _-]{1,20}$/u.test(name) ? name : 'Anonymous',
        gates: state.gates,
        durationMs,
    });
    savePendingRuns();
}

function cycleHue(direction) {
    state.playerColor = wrap(state.playerColor + direction, SPECTRUM.length);
}

/** Switch between the laser-gate game and classic mode. */
function toggleMode() {
    if (phase === 'running') setPhase('paused');
    releaseInputs();
    mode = mode === 'orbit' ? 'classic' : 'orbit';
    document.body.dataset.mode = mode;
    modeButton.setAttribute('aria-pressed', String(mode === 'classic'));
    modeButton.querySelector('strong').textContent = mode === 'classic' ? 'Classic' : 'Orbit';
    shownMatrixColor = undefined;
    shownPlayerColor = undefined;
    if (mode === 'classic') {
        classic = createClassicState();
        classicRenderer.reset();
        setText('flight-state', 'CLASSIC MODE');
        setText('flight-message', 'Hold Space to rise. Ride the dashed horizon in the matrix hue. Try D/F decay.');
        setText('insight', '');
    } else {
        setPhase(phase);
    }
}

function toggleSound() {
    sound.setMuted(!sound.muted);
    soundButton.setAttribute('aria-pressed', String(!sound.muted));
    soundButton.querySelector('strong').textContent = sound.muted ? 'Sound off' : 'Sound on';
}

launchButton.addEventListener('click', toggleRun);
retrySave.addEventListener('click', savePendingRuns);
soundButton.addEventListener('click', toggleSound);
modeButton.addEventListener('click', toggleMode);
pilotName.addEventListener('input', () => { pilotName.dataset.edited = 'true'; });
$('hue').addEventListener('click', () => (mode === 'classic' ? cycleClassicHue(classic, 'player', 1) : cycleHue(1)));
$('open-records').addEventListener('click', () => {
    resumeAfterDialog = phase === 'running';
    if (resumeAfterDialog) setPhase('paused');
    recordsDialog.showModal();
    loadRecords();
});
recordsDialog.addEventListener('close', () => {
    if (resumeAfterDialog) {
        setPhase('running');
        arena.focus({ preventScroll: true });
    }
    resumeAfterDialog = false;
});

for (const [direction, button] of Object.entries(steerButtons)) {
    button.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        button.setPointerCapture(event.pointerId);
        held.set(event.pointerId, direction);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(type, (event) => held.delete(event.pointerId));
    }
}

// The whole arena is the button: press and hold anywhere on it to rise.
arena.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    if (mode === 'orbit' && phase !== 'running') toggleRun();
    arena.setPointerCapture(event.pointerId);
    held.set(event.pointerId, 'Out');
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    arena.addEventListener(type, (event) => held.delete(event.pointerId));
}

window.addEventListener('keydown', (event) => {
    if (recordsDialog.open || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'p' && !event.repeat && ['running', 'paused'].includes(phase)) {
        toggleRun();
        return;
    }
    if (key === 'm' && !event.repeat) {
        toggleSound();
        return;
    }
    if (key === 'c' && !event.repeat) {
        toggleMode();
        return;
    }
    if (mode === 'classic') {
        handleClassicKey(event, key);
        return;
    }
    const button = event.target.closest?.('button');
    if (event.code === 'Space' || event.code === 'Enter') {
        if (button === steerButtons.Out) {
            event.preventDefault();
            held.set(event.code, 'Out');
            return;
        }
        if (button || event.code === 'Enter') return;
        if (!event.repeat && phase !== 'running') toggleRun();
    }
    if (['Space', 'ArrowUp'].includes(event.code)) {
        event.preventDefault();
        held.set(event.code, 'Out');
    }
    if (['ArrowLeft', 'ArrowRight'].includes(event.code)) {
        event.preventDefault();
        if (!event.repeat) cycleHue(event.code === 'ArrowLeft' ? -1 : 1);
    }
    const tuning = MATRIX_KEYS[key];
    if (tuning) state.matrix[tuning[0]] = clamp(state.matrix[tuning[0]] + tuning[1] * 0.03, 0, 1);
});
/** Classic mode keys: Space/↑ thrust, ←/→ serpent hue, Z/X matrix hue, A/S Q/W E/R D/F tuning. */
function handleClassicKey(event, key) {
    if (event.target.closest?.('button') && (event.code === 'Space' || event.code === 'Enter')) return;
    if (['Space', 'ArrowUp'].includes(event.code)) {
        event.preventDefault();
        held.set(event.code, 'Out');
    }
    if (['ArrowLeft', 'ArrowRight'].includes(event.code)) {
        event.preventDefault();
        if (!event.repeat) cycleClassicHue(classic, 'player', event.code === 'ArrowLeft' ? -1 : 1);
    }
    if (!event.repeat && (key === 'z' || key === 'x')) cycleClassicHue(classic, 'matrix', key === 'x' ? 1 : -1);
    const tuning = MATRIX_KEYS[key];
    if (tuning) classic.matrix[tuning[0]] = clamp(classic.matrix[tuning[0]] + tuning[1] * 0.03, 0, 1);
}

/** One classic-mode frame: simulate, draw, and update the HUD. */
function classicFrame(dt, thrust) {
    stepClassic(classic, dt, thrust, classicRenderer.size());
    classicRenderer.draw(classic, dt);
    const { matrix, player } = classic;
    if (shownMatrixColor !== matrix.colorIndex) {
        shownMatrixColor = matrix.colorIndex;
        const color = `hsl(${CLASSIC_SPECTRUM[matrix.colorIndex]}, 70%, 76%)`;
        document.documentElement.style.setProperty('--color-hydrogen', color);
        document.documentElement.style.setProperty('--neon-green', color);
    }
    if (shownPlayerColor !== player.colorIndex) {
        shownPlayerColor = player.colorIndex;
        document.documentElement.style.setProperty('--serpent', `hsl(${CLASSIC_SPECTRUM[player.colorIndex]}, 85%, 62%)`);
        setText('soul-color', `${CLASSIC_SPECTRUM[player.colorIndex]}°`);
    }
    $('coherence').value = player.coherence;
    setText('gravity', `${classic.gravity.toFixed(2)} G`);
    setText('guidance', classic.synced
        ? 'In sync with the horizon'
        : player.colorIndex !== matrix.colorIndex ? 'Hue out of sync · ← / →' : 'Orbit out of sync · hold Space');
}

window.addEventListener('keyup', (event) => held.delete(event.code));
window.addEventListener('blur', releaseInputs);
document.addEventListener('visibilitychange', () => {
    releaseInputs();
    if (document.hidden && phase === 'running') setPhase('paused');
});

function frame(now) {
    const dt = lastFrame === undefined ? 0 : Math.min((now - lastFrame) / 1000, 0.05);
    lastFrame = now;
    const directions = new Set(held.values());
    const steer = Number(directions.has('Out')) - Number(directions.has('In'));
    if (steer !== shownSteer) {
        shownSteer = steer;
        steerButtons.Out.setAttribute('aria-pressed', String(steer > 0));
    }

    if (mode === 'classic') {
        classicFrame(dt, steer > 0);
        requestAnimationFrame(frame);
        return;
    }

    if (phase === 'running') {
        accumulator += dt;
        while (accumulator >= STEP && phase === 'running') {
            accumulator -= STEP;
            step(state, STEP, steer);
            if (state.loss) endRun();
        }
        if (state.gates > shownGates) {
            sound.chime(gateColor(state, state.gates - 1));
            shownGates = state.gates;
        }
        if (phase === 'running') sound.pulse(state.coherence);
        ambientTime = state.time;
    } else if (phase === 'idle' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        ambientTime += dt;
    } else if (phase === 'lost' && state.offset <= -1) {
        collapse = Math.min(0.94, collapse + dt * 1.8);
    }

    const { level } = state;
    const target = gateColor(state, state.gates);
    if (shownMatrixColor !== target) {
        shownMatrixColor = target;
        const color = `hsl(${HUES[target]}, 70%, 76%)`;
        document.documentElement.style.setProperty('--color-hydrogen', color);
        document.documentElement.style.setProperty('--neon-green', color);
    }
    if (shownPlayerColor !== state.playerColor) {
        shownPlayerColor = state.playerColor;
        document.documentElement.style.setProperty('--serpent', `hsl(${HUES[state.playerColor]}, 85%, 62%)`);
        setText('soul-color', SPECTRUM[state.playerColor].name);
    }
    setText('score', pad(scoreFor(Math.round(state.time * 1000), state.gates)));
    setText('best', best === null ? '—' : pad(best));
    setText('sector', pad(level + 1, 2));
    setText('pattern', `FIB / ${pad(FIB[level % FIB.length], 3)}`);
    $('coherence').value = state.coherence;
    setText('gravity', `${state.gravity.toFixed(2)} G`);
    const side = gateAt(state.gates).offset > 0 ? 'outer' : 'inner';
    const targetName = SPECTRUM[target].name;
    setText('guidance', phase === 'idle'
        ? `First gate: ${targetName.toLowerCase()} laser, outer half`
        : phase === 'lost'
            ? `${state.gates} gates cleared`
            : `${Math.abs(state.offset) > 0.79 ? 'Horizon edge · ' : state.playerColor !== target ? `Switch to ${targetName} · ` : ''}Next gate: ${targetName.toLowerCase()} laser, ${side} half`);
    // The lettered ring breathes with the serpent: wider as you rise, tighter as you fall.
    document.documentElement.style.setProperty('--ring-scale', (1 + state.offset * 0.07).toFixed(3));
    renderer.update(state, ambientTime, collapse);
    requestAnimationFrame(frame);
}

setPhase('idle');
loadRecords();
requestAnimationFrame(frame);
