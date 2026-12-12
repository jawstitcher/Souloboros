/**
 * Small Web Audio soundscape (no dependencies): a low pulse that beats while
 * the serpent is in orbit and grows harsher as coherence drops, a chime when
 * a laser gate is cleared, and a crackle when the run is lost. Audio can only
 * start after a user gesture, so `start()` is called from the launch input.
 */
export class Soundscape {
    constructor() {
        this.ctx = null;
        this.muted = false;
        this.nextBeat = 0;
    }

    /** Create the audio graph on first use. Safe to call repeatedly. */
    start() {
        if (this.ctx || typeof AudioContext === 'undefined') {
            this.ctx?.resume();
            return;
        }
        const ctx = new AudioContext();
        this.ctx = ctx;
        this.master = ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 0.5;
        this.master.connect(ctx.destination);
        // Pulse path: oscillator -> waveshaper (drive) -> gain envelope.
        this.drive = ctx.createWaveShaper();
        this.drive.curve = Soundscape.curve(0);
        this.drive.connect(this.master);
    }

    /** Soft-clipping curve; `amount` 0 is clean, 1 is heavily distorted. */
    static curve(amount) {
        const k = amount * 60;
        const curve = new Float32Array(256);
        for (let i = 0; i < 256; i++) {
            const x = (i / 255) * 2 - 1;
            curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
        }
        return curve;
    }

    setMuted(muted) {
        this.muted = muted;
        if (this.master) this.master.gain.setTargetAtTime(muted ? 0 : 0.5, this.ctx.currentTime, 0.05);
    }

    /** Call every frame while running. `coherence` is 0..1. */
    pulse(coherence) {
        const { ctx } = this;
        if (!ctx || ctx.state !== 'running') return;
        if (ctx.currentTime < this.nextBeat - 0.1) return;
        const at = Math.max(ctx.currentTime, this.nextBeat);
        this.nextBeat = at + 0.5;
        this.drive.curve = Soundscape.curve(1 - coherence);
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(110, at);
        osc.frequency.exponentialRampToValueAtTime(38, at + 0.18);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.5, at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
        osc.connect(gain).connect(this.drive);
        osc.start(at);
        osc.stop(at + 0.45);
    }

    /** Bright two-note chime, pitched by the colour index of the cleared gate. */
    chime(colorIndex) {
        const { ctx } = this;
        if (!ctx) return;
        const base = [523.25, 587.33, 659.25, 783.99][colorIndex % 4];
        [base, base * 1.5].forEach((freq, i) => {
            const at = ctx.currentTime + i * 0.07;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.value = freq;
            gain.gain.setValueAtTime(0.0001, at);
            gain.gain.exponentialRampToValueAtTime(0.18, at + 0.01);
            gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
            osc.connect(gain).connect(this.master);
            osc.start(at);
            osc.stop(at + 0.55);
        });
    }

    /** Short burst of crushed noise for a lost run. */
    crash() {
        const { ctx } = this;
        if (!ctx) return;
        const length = Math.floor(ctx.sampleRate * 0.6);
        const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < length; i++) {
            // Sample-and-hold every 24 samples for a bit-crushed texture.
            data[i] = i % 24 === 0 ? Math.random() * 2 - 1 : data[i - 1];
            data[i] *= (1 - i / length) ** 2;
        }
        const source = ctx.createBufferSource();
        const gain = ctx.createGain();
        gain.gain.value = 0.35;
        source.buffer = buffer;
        source.connect(gain).connect(this.master);
        source.start();
    }
}
