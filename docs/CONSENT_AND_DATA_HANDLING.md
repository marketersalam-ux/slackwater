# Consent and data handling — Slackwater

Slackwater reads human signals through the Presage SmartSpectra SDK to run
a game. This document says exactly what happens, in the same words the app
shows before anything starts.

## Consent first

- No camera opens and no clip is read until the player ticks an explicit
  consent box and chooses a mode (live camera, sample clip, or simulated).
- Consent is per session. Closing the app or pressing "Stop session &
  camera" ends measurement immediately; the next launch asks again.
- Simulated mode uses no camera, no SDK session, and no credits, and is
  labelled SIMULATED on screen at all times.

## What is measured

Only six SmartSpectra metrics are requested, enforced by a unit test:
chest breathing waveform, breathing rate, pulse rate, HRV, blinking, and
expression scores. Nothing else is asked for — no landmarks, no talking
detection, no EDA.

## Storage, sharing, retention, deletion

- **Storage:** none. The app writes no video, frames, readings, or scores
  to disk. Session state lives in memory and is gone when the app closes,
  so there is nothing to retain or delete.
- **Sharing:** the app has no server, accounts, analytics, or uploads, and
  sends nothing anywhere itself.
- **SDK network use:** the SmartSpectra SDK contacts Presage to validate
  the API key and account credits. Measurement processing runs on the
  player's computer. There is no offline mode in the SDK, so live and
  sample-clip sessions need a network connection.
- **SDK telemetry:** disabled (`enableTelemetry: false`).
- **AI services:** none. The app never calls SmartSpectra Insights or any
  other AI service.
- **API key:** read from a local, gitignored `.env` file in the main
  process. It is never shown in the UI, sent to the renderer, or logged.

## Sample clips

Sample-clip mode reads a video file the player chooses, on their own
computer, through the SDK's file input, and previews it on screen. Only
use clips of people who agreed to be in them. The clip file itself is not
copied, uploaded, or modified by the app.

## Boundaries

- Slackwater is a game, not a medical device. It makes no diagnosis,
  treatment, screening, or health claims, and its readings must not be
  used for any health decision.
- It is built for measuring yourself, in plain view, with consent. Never
  use it to monitor another person, with or without their knowledge.
- Pulse and wind are always relative to the player's own starting
  readings, never compared with population norms, and are clamped so a
  body can never make the game impossible.
