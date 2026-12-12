/**
 * Audio side of rhythm mode: decoding a player-supplied song, rendering the
 * built-in demo track offline, and playing either while exposing the song
 * clock that the game syncs to.
 */

/** Mix an AudioBuffer down to mono samples for analysis. */
export function toMono(buffer) {
    const mono = new Float32Array(buffer.length);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
        const data = buffer.getChannelData(c);
        for (let i = 0; i < data.length; i++) mono[i] += data[i] / buffer.numberOfChannels;
    }
    return mono;
}

/**
 * Render the demo track: 112 BPM, 64 beats, built from oscillators and noise
 * (kick, snare, hats, bass, a pad) and building in intensity, so it needs no
 * audio files and the analysis has real dynamics to find.
 */
export async function renderDemoTrack() {
    const bpm = 112;
    const beat = 60 / bpm;
    const beats = 64;
    const rate = 44100;
    const length = Math.ceil((beats * beat + 2) * rate);
    const ctx = new OfflineAudioContext(2, length, rate);
    const master = ctx.createGain();
    master.gain.value = 0.8;
    master.connect(ctx.destination);
    const noise = ctx.createBuffer(1, rate, rate);
    const noiseData = noise.getChannelData(0);
    for (let i = 0; i < noiseData.length; i++) noiseData[i] = Math.random() * 2 - 1;

    const env = (node, at, peak, decay) => {
        node.gain.setValueAtTime(0.0001, at);
        node.gain.exponentialRampToValueAtTime(peak, at + 0.005);
        node.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    };
    const kick = (at, level) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.setValueAtTime(140, at);
        osc.frequency.exponentialRampToValueAtTime(42, at + 0.14);
        env(gain, at, level, 0.35);
        osc.connect(gain).connect(master);
        osc.start(at);
        osc.stop(at + 0.4);
    };
    const hiss = (at, level, decay, freq) => {
        const src = ctx.createBufferSource();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        src.buffer = noise;
        filter.type = 'highpass';
        filter.frequency.value = freq;
        env(gain, at, level, decay);
        src.connect(filter).connect(gain).connect(master);
        src.start(at, Math.random() * 0.5);
        src.stop(at + decay + 0.05);
    };
    const tone = (at, freq, level, dur, type = 'sawtooth') => {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = type;
        osc.frequency.value = freq;
        filter.type = 'lowpass';
        filter.frequency.value = 900;
        env(gain, at, level, dur);
        osc.connect(filter).connect(gain).connect(master);
        osc.start(at);
        osc.stop(at + dur + 0.05);
    };

    const roots = [55, 55, 65.41, 49];
    for (let b = 0; b < beats; b++) {
        const at = 0.5 + b * beat;
        const bar = Math.floor(b / 4);
        // Intensity builds over four 16-beat sections, dipping in the third.
        const section = Math.floor(b / 16);
        const level = [0.45, 0.7, 0.35, 1][section];
        kick(at, 0.9 * level);
        if (b % 4 === 1 || b % 4 === 3) hiss(at, 0.5 * level, 0.18, 1200);
        hiss(at + beat / 2, 0.12 * level, 0.05, 6000);
        if (section !== 2) tone(at, roots[bar % 4], 0.25 * level, beat * 0.9);
        if (b % 4 === 0) tone(at, roots[bar % 4] * 4, 0.06 + 0.06 * level, beat * 3.8, 'triangle');
    }
    return ctx.startRendering();
}

/** Plays one AudioBuffer at a time and reports the song clock. */
export class TrackPlayer {
    constructor() {
        this.ctx = null;
        this.source = null;
        this.startedAt = 0;
        this.pausedAt = null;
    }

    /** Lazily create the AudioContext (needs a user gesture). */
    context() {
        if (!this.ctx) this.ctx = new AudioContext();
        return this.ctx;
    }

    /** Decode a song File or Blob into an AudioBuffer. */
    async decode(file) {
        const data = await file.arrayBuffer();
        return this.context().decodeAudioData(data);
    }

    /** Start `buffer` from the beginning. */
    play(buffer) {
        this.stop();
        const ctx = this.context();
        ctx.resume();
        this.source = ctx.createBufferSource();
        this.source.buffer = buffer;
        if (!this.gain) {
            this.gain = ctx.createGain();
            this.gain.connect(ctx.destination);
        }
        this.gain.gain.value = this.muted ? 0 : 1;
        this.source.connect(this.gain);
        this.startedAt = ctx.currentTime + 0.05;
        this.source.start(this.startedAt);
        this.pausedAt = null;
    }

    pause() {
        if (!this.ctx || this.pausedAt !== null) return;
        this.pausedAt = this.time();
        this.ctx.suspend();
    }

    resume() {
        if (!this.ctx || this.pausedAt === null) return;
        this.ctx.resume();
        this.pausedAt = null;
    }

    stop() {
        if (this.source) {
            this.source.onended = null;
            try {
                this.source.stop();
            } catch {
                // Already stopped.
            }
            this.source.disconnect();
            this.source = null;
        }
    }

    /** Song time in seconds (negative during the short lead-in). */
    time() {
        if (!this.ctx) return 0;
        return this.pausedAt ?? this.ctx.currentTime - this.startedAt;
    }

    /** Follow the game's sound toggle. */
    setMuted(muted) {
        this.muted = muted;
        if (this.gain) this.gain.gain.value = muted ? 0 : 1;
    }
}
