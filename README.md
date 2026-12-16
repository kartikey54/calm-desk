# Calm Desk

When you are deep in work, it is easy to miss what your body is doing. The tight chest and the fast breathing show up an hour before you notice them.

Calm Desk is a focus timer that notices for you. It reads breathing and pulse from the webcam with the [Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra). It runs a quiet breathing circle. If your breathing or pulse goes up and stays up, it offers one minute of slow breathing. Then it gets out of the way.

It is a wellbeing helper, not a medical device.

![Calm Desk nudge](docs/sim-nudge.png)

Demo video (2.5 min): see the [latest release](https://github.com/kartikey54/calm-desk/releases/latest).

## What it does

- **Consent first.** A plain screen says what the camera is used for. Nothing starts until you agree.
- **Breathing circle.** It starts at your own breathing rate and slows gently toward 6 breaths a minute.
- **Focus timer.** A 25 minute session by default (`--focus 50` for longer).
- **Plain-language camera hints.** Every SmartSpectra validation code becomes a short sentence, like "It is too dark. Turn on a light in front of you."
- **Gentle nudges.** The first minute of trusted readings sets your baseline. Old readings (over 10 seconds) and readings taken while the face check fails never trigger a nudge. A rise of 4 breaths or 10 beats per minute that lasts 45 seconds gets one offer. At most one nudge every 5 minutes. Short spikes are ignored.
- **Honest numbers.** Readings below the SDK's own confidence bar (45 for breathing, 40 for pulse) are not used. Early breathing rates without a confidence score are shown as "early estimate". They can start the pacer, but never trigger a nudge.

## Accessibility

- Large type, high contrast, light and dark themes.
- Hints and pacer changes are announced to screen readers (`aria-live`). Nudges use `role="alert"` and move focus to the answer.
- Optional soft tones for in and out, so you can breathe with your eyes closed.
- `prefers-reduced-motion` stops the circle from moving. The In and Out words still change.
- Full keyboard use. Space starts and stops a session.

## Privacy

- The SmartSpectra SDK reads the camera inside the app's own process. Calm Desk never shows, saves or uploads a frame.
- Closing the last page stops the session and the camera. Only the page itself can start a session (other sites get a 403).
- The page only receives numbers. Nothing is stored unless you pass `--record`, which saves the numbers (never video) to a local file you choose.
- SDK session telemetry is turned off (`enableTelemetry: false`). Presage says its telemetry never carries frames or measured values. See the [telemetry and privacy notes](https://smartspectra.presagetech.com/docs/telemetry-and-privacy).
- The SDK checks the API key with Presage and downloads its models on first run.

## Run it

Needs macOS on Apple Silicon, Linux x64/arm64 (glibc 2.35+) or Windows x64, Node 20+, and a free API key from [physiology.presagetech.com](https://physiology.presagetech.com/auth/register). On a Mac, make sure `node` is the arm64 build.

```bash
npm install
export PRESAGE_API_KEY=your-key
npm start                                   # live camera
# open http://127.0.0.1:8741
```

Other ways to run:

```bash
node server.js --file clip.mp4              # any video file through the SDK, in real time
node server.js --replay samples/desk-session.jsonl     # replay real recorded readings, no key needed
node server.js --replay samples/simulated-rise.jsonl --demo-timing   # simulated readings that show a nudge
node server.js --record my-session.jsonl    # save the numbers from a session
npm test                                    # engine and replay tests
```

`--demo-timing` shortens the baseline and hold times so a short clip can show the full loop.

## How it works

```
camera or file -> SmartSpectra SDK -> src/presage.js -> src/engine.js -> server.js (SSE) -> public/
                                       (normalize)      (baseline,       (one stream     (pacer, timer,
                                                         gates, nudges)   of state)       hints, nudge)
```

- `src/presage.js` wraps the Node SDK. It asks for breathing and cardio metrics, reads `breathing.rate`, `cardio.pulseRate` and `cardio.hrv`, and turns validation codes into events.
- `src/engine.js` is plain logic with no I/O. It handles confidence gates, the baseline, rise detection, nudge cooldown, the pacer and the timer. That is why it is easy to test.
- `src/replay.js` plays back recorded readings with their original timing.

## The demo, honestly

There was nobody at my desk when I recorded the demo, so part one runs a free [Pexels stock clip](https://www.pexels.com/video/4052826/) of a person at a laptop through the SDK in real time. Those are real SmartSpectra readings from that video. The file `samples/desk-session.jsonl` is the recording of those numbers.

Part two replays `samples/simulated-rise.jsonl`. Those numbers are made up by `scripts/make-simulated.mjs` to show the nudge. The app shows a big banner, "Simulated readings, not a real person", while they play.

## License

MIT
