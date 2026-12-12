# Souloboros

An orbital game from The Antilab: guide the serpent around the Naga eye, stay between the two rings, and fly through the laser gates: each gate is a laser bar across one half of the lane (alternating outer and inner), and you have to hit it. Each gate burns in a colour (blue, red, yellow, green, then random); the ring and serpent take on the next gate's colour automatically. You control only the ring; the serpent rides it.

Controls: hold Space / ↑ or press anywhere on the arena to rise, let go and entropy pulls it in; P pause, M sound, C switch mode (Orbit → Rhythm → Classic; Z/X matrix hue in Classic), A/S Q/W E/R D/F matrix tuning.

## Develop

```sh
npm install
npm run dev     # local dev server
npm test        # game-rule tests (Vitest)
npm run build   # production build to dist/ (what Netlify publishes)
```

## Layout

- `index.html` – page shell, HUD and flight log dialog
- `src/game.js` – pure game model and rules
- `src/renderer.js` – canvas drawing: orbit, laser gates, motes
- `src/serpent.js` – the laser serpent and its light trail
- `src/eye.js` – the Naga eye (tracks the serpent, blinks, glows in the next gate's colour)
- `src/galaxy.js` – the Fibonacci spiral galaxy, re-rolled for every gate
- `src/rhythm.js` – Rhythm mode core: beat analysis of any track, chart building, judging
- `src/rhythm-audio.js`, `src/rhythm-mode.js` – demo track, song playback, and the mode controller
- `src/classic.js` – Classic mode: the original golden-angle bloom sandbox (press C)
- `src/audio.js` – Web Audio soundscape (pulse, gate chime, crash)
- `src/main.js` – DOM wiring, input, game loop, flight records
- `src/style.css` – styles

## Note on the flight log

The live site saves runs through a Netlify function at `/api/records`. Its source was not recovered when this repo was rebuilt from the deployed bundle, so it is not in this repo yet. Without it, the game still plays; the flight log just shows "Could not load flight records".

## Rhythm mode

Any song becomes a level. Press **Load your song** (MP3, WAV, OGG, M4A; anything the browser can decode) or play the built-in demo. The game finds the tempo and beat grid from the audio's onset envelope (`analyzeTrack`), then builds a chart (`buildChart`): a dashed target ring that moves in Fibonacci-length phrases and sits wider when the music is louder. Hold to keep your ring on it; every beat is judged perfect / good / miss, streaks raise the multiplier, misses drain coherence. Songs stay on the player's device; nothing is uploaded.
