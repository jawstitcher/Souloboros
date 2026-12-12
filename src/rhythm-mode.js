/**
 * Rhythm mode controller: owns the current track, its chart and the run,
 * drives the flight-deck text and buttons while the mode is active, and
 * draws each frame through the shared Renderer. Any song the player loads
 * becomes a level; the built-in demo track is rendered on first use.
 */
import { analyzeTrack, buildChart, createRhythmRun, multiplier, stepRhythm, targetAt } from './rhythm.js';
import { TrackPlayer, renderDemoTrack, toMono } from './rhythm-audio.js';
import { createState } from './game.js';

const pad = (value, length = 4) => String(value).padStart(length, '0');
const LABELS = { perfect: 'PERFECT', good: 'GOOD', miss: 'MISS' };

export class RhythmMode {
    /**
     * @param {object} deps
     * @param {import('./renderer.js').Renderer} deps.renderer
     * @param {(id: string, text: string) => void} deps.setText
     * @param {HTMLButtonElement} deps.launchButton
     */
    constructor({ renderer, setText, launchButton }) {
        this.renderer = renderer;
        this.setText = setText;
        this.launchButton = launchButton;
        this.player = new TrackPlayer();
        this.track = null; // { name, buffer, chart }
        this.run = null;
        this.phase = 'idle'; // idle | loading | running | paused | done | lost
        this.flash = 0;
        this.lastJudged = null;
        this.ambient = 0;
    }

    get running() {
        return this.phase === 'running';
    }

    /** Called when the player switches into rhythm mode. */
    enter() {
        this.setPhase(this.phase === 'done' || this.phase === 'lost' ? this.phase : 'idle');
    }

    /** Called when the player leaves rhythm mode. */
    exit() {
        this.player.stop();
        if (this.phase === 'running' || this.phase === 'paused') this.phase = 'idle';
    }

    setMuted(muted) {
        this.player.setMuted(muted);
    }

    setPhase(phase, detail = '') {
        this.phase = phase;
        const name = this.track?.name ?? 'Demo track';
        const bpm = this.track ? ` · ${Math.round(this.track.chart.bpm)} BPM` : '';
        const [label, button, message] = {
            idle: ['RHYTHM MODE', this.track ? 'Play' : 'Play demo', this.track
                ? `Ready: ${name}${bpm}. Hold to keep your ring on the beat ring.`
                : 'Hold to keep your ring on the dashed beat ring. Play the demo or load your own song.'],
            loading: ['READING THE BEAT', 'Loading…', detail || 'Finding the tempo and beats…'],
            running: ['IN RHYTHM', 'Pause', `${name}${bpm}`],
            paused: ['RHYTHM PAUSED', 'Resume', `${name}${bpm}`],
            done: ['SONG COMPLETE', 'Play again', this.summary()],
            lost: ['OUT OF SYNC', 'Play again', `The rhythm slipped away. ${this.summary()}`],
            error: ['COULD NOT READ SONG', 'Play demo', detail],
        }[phase];
        this.setText('flight-state', label);
        this.setText('flight-message', message);
        this.launchButton.firstChild.textContent = `${button} `;
    }

    summary() {
        if (!this.run) return '';
        const { counts, bestStreak, score } = this.run;
        return `${score} pts · ${counts.perfect} perfect, ${counts.good} good, ${counts.miss} miss · best streak ${bestStreak}`;
    }

    /** Launch button / Space / tap: start, pause, resume or replay. */
    async toggle() {
        if (this.phase === 'loading') return;
        if (this.phase === 'running') {
            this.player.pause();
            this.setPhase('paused');
            return;
        }
        if (this.phase === 'paused') {
            this.player.resume();
            this.setPhase('running');
            return;
        }
        if (!this.track || this.phase === 'error') await this.loadDemo();
        if (this.track) this.start();
    }

    start() {
        this.run = createRhythmRun(this.track.chart, 7);
        this.lastJudged = null;
        this.player.play(this.track.buffer);
        this.setPhase('running');
    }

    pause() {
        if (this.phase === 'running') this.toggle();
    }

    async loadDemo() {
        this.setPhase('loading', 'Mixing the demo track…');
        this.player.context();
        try {
            const buffer = await renderDemoTrack();
            await this.prepare('Demo track', buffer);
        } catch (error) {
            this.setPhase('error', `The demo track could not be made (${error.message}).`);
        }
    }

    /** Turn a player's audio file into a level. */
    async loadFile(file) {
        if (!file) return;
        this.player.stop();
        this.setPhase('loading', `Reading ${file.name}…`);
        try {
            const buffer = await this.player.decode(file);
            await this.prepare(file.name.replace(/\.[^.]+$/, ''), buffer);
            this.setPhase('idle');
        } catch {
            this.setPhase('error', `${file.name} could not be read. Try an MP3, WAV, OGG or M4A file.`);
        }
    }

    async prepare(name, buffer) {
        this.setPhase('loading', 'Finding the tempo and beats…');
        // Let the label paint before the (synchronous) analysis runs.
        await new Promise((resolve) => setTimeout(resolve, 30));
        const analysis = analyzeTrack(toMono(buffer), buffer.sampleRate);
        this.track = { name, buffer, chart: buildChart(analysis, 7) };
    }

    /** One frame: advance the run against the song clock, update the HUD and draw. */
    frame(dt, holding) {
        const { run } = this;
        if (this.phase === 'running' && run) {
            stepRhythm(run, Math.max(0, this.player.time()), holding);
            if (run.last && run.last !== this.lastJudged) {
                this.lastJudged = run.last;
                this.flash = 1;
            }
            if (run.state.loss) {
                this.player.stop();
                this.setPhase('lost');
            } else if (run.done) {
                this.player.stop();
                this.setPhase('done');
            }
        } else if (this.phase !== 'paused') {
            this.ambient += dt;
        }
        this.flash = Math.max(0, this.flash - dt * 3);

        const state = run?.state ?? (this.idleState ??= createState(7));
        const time = run ? run.state.time : this.ambient;
        const chart = this.track?.chart;
        const beat = chart ? 60 / chart.bpm : 0.5;
        const beatPhase = (time / beat) % 1;
        const visual = {
            target: chart && run ? targetAt(chart, time) : 0,
            pulse: Math.exp(-beatPhase * 6),
            beatPhase: time / beat,
            flash: this.flash,
            judgement: run?.last?.kind,
        };

        const streak = run?.streak ?? 0;
        this.setText('score', pad(run?.score ?? 0, 5));
        this.setText('best', run ? pad(run.bestStreak, 2) : '—');
        this.setText('sector', `×${multiplier(streak)}`);
        document.getElementById('coherence').value = state.coherence;
        this.setText('gravity', `${Math.round(state.coherence * 100)}%`);
        this.setText('guidance', run?.last && this.phase === 'running'
            ? `${LABELS[run.last.kind]}${streak > 1 ? ` · streak ${streak}` : ''}`
            : 'Match the dashed ring on every beat');
        return { state, time, visual };
    }
}
