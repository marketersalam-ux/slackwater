# Slackwater

**Load the ship before the tide turns. Your breath is the crane.**

A harbour crane is a pendulum with a job to do. Slackwater makes you the
pendulum: a webcam reads your breathing waveform through the Presage
SmartSpectra SDK and the container sways with it. A deliberate double-blink
releases the box. Your pulse, compared only with your own starting reading,
raises the harbour wind. And where the heavy boxes land lists the ship, so
loading her lopsided has consequences you can see.

Three shifts (dawn, midday rush, dusk weather), fragile and heavy cargo, a
tide timer, and a crew that cheers when you smile after a clean placement.

![Slackwater](docs/screenshot.png)

## How signals drive the game

| SmartSpectra signal | In the game |
|---|---|
| Chest breathing waveform (`breathing.upperTrace`) | Container sway, moment to moment. The bottom of an out-breath is the calm "slack water" moment to release. |
| Blinking (`face.blinking`) | Double-blink releases the container. A single natural blink does nothing. |
| Pulse rate (`cardio.pulseRate`) | Harbour wind, relative to your own baseline only, clamped so it can never make a shift impossible. |
| Breathing rate (`breathing.rate`) | Shown in the signal rail; part of your personal baseline. |
| HRV (`cardio.hrv.rmssd`) | Read and shown via the snapshot layer; reserved for crew morale. |
| Expression (`face.expression`, HAPPY) | The dock crew cheers when you smile after a clean placement. |

Fast signals drive the action; slow signals only bend bounded parameters.
That split is deliberate: pulse and breathing rate take a while to settle,
so nothing in the game waits on them.

Only six metrics are requested from the SDK, and a unit test fails if that
list grows. See [docs/CONSENT_AND_DATA_HANDLING.md](docs/CONSENT_AND_DATA_HANDLING.md).

## Run it

You need Node 20+ and, for live modes, a free Presage API key from
[physiology.presagetech.com](https://physiology.presagetech.com).
Supported: Linux x64/arm64 (glibc 2.35+), macOS Apple Silicon, Windows x64.

```bash
git clone <this-repo> slackwater
cd slackwater
npm install          # also pulls SmartSpectra's native runtimes (a few hundred MB)
cp .env.example .env # put your key in .env as SMARTSPECTRA_API_KEY=...
npm start
```

Then pick a mode on the consent screen:

- **Live camera** — your webcam, read live by the SDK. Sit so your face
  and chest are in frame, in decent light.
- **Sample clip** — a recorded video (30–60 s, face and chest in frame,
  MP4/H.264 works well) fed through the same SDK pipeline with
  `useFile()`. No live camera. Use only clips of people who agreed to be
  in them.
- **Simulated signals** — no camera, no key, no credits. Clearly labelled
  on screen; the whole game loop runs so you can try the crane.

> **Known limitation:** Sample-clip mode runs through the Node route
> (headless smoke / sidecar). The Electron renderer SDK path needs a real
> GPU; on software Vulkan it fails with error 14 (frame rate too low).
> On machines without a real GPU, use the Node/headless route for sample
> clips.

Keyboard always works (← → move, Space releases), and hands-free mode
sweeps the trolley itself so the game is playable with double-blinks alone.
Reduced-motion and sound toggles are in the controls card.

## Prove the clip path headlessly

```bash
SMARTSPECTRA_API_KEY=... npm run smoke -- ./assets/sample.mp4
```

This feeds the clip through the SDK with no window open and exits non-zero
unless real pulse and breathing readings come out — the same shape Presage
documents for CI testing.

## Tests

```bash
npm test   # 13 unit tests over the game rules and signal layer, no key needed
```

## Layout

```
src/core/signals.js   snapshot extraction, trace normaliser, baseline, simulated driver
src/core/game.js      pure game rules: manifest, scoring, ship list, sway/wind models
src/sdk/adapter.cjs   the only file that knows Presage exists (camera / file inputs)
src/main.cjs          Electron main: .env, IPC, camera permission scoped to this app
src/preload.cjs       contextBridge surface (snapshots in, controls out, never the key)
src/renderer/         harbour canvas, consent sheet, signal rail
scripts/headless-smoke.mjs
test/core.test.js
```

## Consent, data, and what this is not

Camera or clip use starts only after an explicit consent tick, stops on
demand, and nothing is recorded or stored by the app. The SDK contacts
Presage to validate the API key and credits; measurement runs on your
computer and SDK telemetry is disabled. Full disclosure in
[docs/CONSENT_AND_DATA_HANDLING.md](docs/CONSENT_AND_DATA_HANDLING.md).

Slackwater is a game. It is not a medical device, makes no diagnosis or
treatment claims, gives no health advice, and must never be used to
monitor anyone else.

## Licence

MIT for this app's code. The SmartSpectra SDK is Presage's, under its own
licence, and needs your own API key.
