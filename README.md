# Calm Desk

When you are deep in work, it is easy to miss what your body is doing. The tight chest and the fast breathing show up an hour before you notice them.

Calm Desk is a focus timer that notices for you. It reads your breathing from the webcam with the [Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra) and draws your chest movement next to a slow breathing guide. If your breathing or pulse goes up and stays up, it offers one minute of slow breathing. Then it checks whether that minute actually helped, and says so plainly, even when it did not.

It is a wellbeing helper, not a medical device.

![Live chest breathing trace from SmartSpectra next to the breathing guide](docs/live-wave.gif)

*Real SDK output: a stock video of a person at a laptop, run through SmartSpectra in real time. The solid line is the SDK's chest breathing trace, the dashed line is the guide.*

**TL;DR**
- **What it does:** focus timer + breathing guide + gentle nudges, all from the webcam.
- **What decides what:** the chest breathing trace drives the "in step with the guide" score; breathing rate and pulse drive nudges; talking holds nudges; blinking drives an eye-break cue; HRV shows in the before and after.
- **What is different:** every slow breathing minute ends with a "did it help?" check that compares before and after on the SDK's own steady readings.

Demo video (2 min): see the [latest release](https://github.com/kartikey54/calm-desk/releases/latest).

## Try it in one minute, no API key

```bash
git clone https://github.com/kartikey54/calm-desk && cd calm-desk
npm install
npm run demo        # simulated readings that walk the whole loop, opens your browser
npm run demo:real   # replay of real SmartSpectra readings from a stock video clip
```

Replays never load the SDK and never touch the camera. For the live camera, see [Run it live](#run-it-live).

## Signals used

| SmartSpectra signal | How Calm Desk uses it |
| --- | --- |
| `breathing.upperTrace` (CHEST_BREATHING) | Drawn live next to the guide. Scored for how much of it moves at the guide's pace ("in step with the guide"), and used to estimate your pace from the wave itself. |
| `breathing.rate` + `stable` / confidence | Baseline, rise detection and the before/after check. Only readings the SDK marks steady count. Early readings without a confidence score are shown as "early estimate" and only seed the guide. |
| `cardio.pulseRate` + `stable` / confidence | Baseline, rise detection and the before/after check, same rules. |
| `cardio.hrv` (RMSSD) + `stable` | Shown live once steady, and in the before/after check and session summary. |
| `face.talking` | Nudges wait while you talk and for 8 seconds after. Talking pushes breathing and pulse up, so this stops false nudges during calls. |
| `face.blinking` | Counts blinks. If your blink rate drops well below your own start-of-session rate for a few minutes, it suggests looking far away for 20 seconds. |
| `validationStatus` | Every code becomes a short sentence ("It is too dark. Turn on a light in front of you."). No-face, motion and framing codes pause nudges. |
| `processingStatus`, `error` | End of a file, clean stop and clear error messages. |

Where the confidence bars come from: the SDK's own message docs (`js/messages/generated.d.ts` in `@smartspectra/node-sdk` 3.5.0) say `stable` means confidence of at least 45 for breathing rate (within 1 breath a minute), 40 for pulse (within 3 beats) and 50 for HRV (within 5 ms), pointing to the Presage model cards.

`ABDOMEN_BREATHING` is requested too, but in my tests with SDK 3.5.0 the belly trace (`lowerTrace`) stayed empty, so Calm Desk does not use it yet.

## What it does

- **Consent first.** A plain screen says what the camera is used for. Nothing starts until you agree.
- **Breathing guide.** It starts at your own breathing rate and slows gently toward 6 breaths a minute. A new pace only starts at the beginning of a breath, so the circle never jumps.
- **Your breath, drawn.** The chest trace from the SDK is drawn under the circle, with the guide's rhythm dashed. The "in step" score asks whether you breathe at the guide's pace. It ignores timing lag on purpose, because the trace arrives a little late.
- **Gentle nudges.** The first minute of steady readings sets your baseline. A rise of 4 breaths or 10 beats a minute that lasts 45 seconds gets one offer, at most every 5 minutes. Old readings, readings while the face check fails, and anything while you talk never count.
- **Did it help?** "One minute of slow breathing" (from a nudge or any time) moves the guide to 6 a minute, waits 20 seconds after the minute for the readings to settle, then shows before and after: breathing, pulse, HRV, and how well you matched the guide. If nothing changed, it says "No clear change this time."
- **Eye breaks.** A quiet cue when your blinking drops well below your own normal.
- **Focus timer.** 25 minutes by default (`--focus 50` for longer). When it ends, the camera turns off and you get a short summary. Start again without a refresh.

![The did it help check](docs/sim-check.png)

## Who it is for

People who do not notice their body until it is loud. That includes many people with anxiety, ADHD, autism or alexithymia, who often say they miss early body cues during long focus. Calm Desk does not diagnose anything. It just points at what the camera sees, in plain words, and lets you decide.

- **Plain language, no scores to decode.** "Your breathing went up for a while" instead of numbers you have to interpret.
- **Screen readers.** Hints, pacer changes and the check are announced (`aria-live`). Nudges use `role="alert"` and move focus to the answer.
- **Eyes closed.** Optional soft tones for in and out.
- **Reduced motion.** `prefers-reduced-motion` stops the circle from moving and slows the wave to one update a second. The In and Out words still change.
- **Large type, high contrast, light and dark themes.** Body text is 18px, labels 16-17px.
- **Keyboard.** Space starts a session from the consent screen. Stopping always needs the End button, so a stray key never ends a session.

## Privacy

- The SmartSpectra SDK reads the camera inside the app's own process. Calm Desk never shows, saves or uploads a frame.
- The camera turns off when the focus block ends, when you press End, or when you close the last page. Only the page itself can start a session (other sites get a 403).
- The page only receives numbers. Nothing is stored unless you pass `--record`, which saves the numbers (never video) to a local file you choose.
- SDK session telemetry is turned off (`enableTelemetry: false`). Presage says its telemetry never carries frames or measured values. See the [telemetry and privacy notes](https://smartspectra.presagetech.com/docs/telemetry-and-privacy).
- The SDK checks the API key with Presage and downloads its models on first run.

## Run it live

Needs macOS on Apple Silicon, Linux x64/arm64 (glibc 2.35+) or Windows x64, Node 20+, and a free API key from [physiology.presagetech.com](https://physiology.presagetech.com/auth/register). On a Mac, make sure `node` is the arm64 build.

```bash
npm install
export PRESAGE_API_KEY=your-key
npm start                                   # live camera, opens http://127.0.0.1:8741
```

Other ways to run:

```bash
node server.js --file clip.mp4              # any video file through the SDK, in real time
node server.js --record my-session.jsonl    # save the numbers from a session (never video)
node server.js --replay my-session.jsonl    # play it back later, no key needed
npm test                                    # engine, signals, replay and server tests
```

`--demo-timing` shortens the baseline, hold and breathing-minute times so a short clip can show the full loop.

## How it works

```mermaid
flowchart LR
  cam[Camera or video file] --> sdk[SmartSpectra SDK]
  sdk -->|chest trace, rate, pulse, HRV,<br/>talking, blinking, validation| wrap[src/presage.js<br/>normalize]
  rec[(recorded .jsonl)] -->|replay| eng
  wrap --> eng[src/engine.js<br/>baseline, gates, nudges,<br/>pace match, did-it-help check]
  eng --> srv[server.js<br/>one SSE stream]
  srv --> ui[public/<br/>guide, wave, timer, hints]
  ui -->|start, stop, one minute| srv
```

- `src/presage.js` wraps the Node SDK. It requests breathing, cardio, blinking and talking metrics, and turns them into small normalized samples.
- `src/engine.js` is plain logic with no I/O: confidence gates, baseline, rise detection, talking hold, nudge cooldown, the pace match (a single-frequency power share on the detrended chest trace), the before/after check and the timer. That is why it is easy to test.
- `src/replay.js` plays back recorded readings with their original timing.

A small sanity check on real data: on the recorded stock clip (`samples/desk-session.jsonl`), the pace Calm Desk reads from the chest wave alone is about 10.5 breaths a minute, and the SDK's own breathing rate settles at 10.

## The demo, honestly

Nobody was at my desk camera when I recorded the demo, so the real part runs a free [Pexels stock clip](https://www.pexels.com/video/4052826/) of a person at a laptop through the SDK in real time. Those are real SmartSpectra readings from that video, and `samples/desk-session.jsonl` is the recording of those numbers.

The full loop (talking, rise, nudge, slow breathing minute, check) replays `samples/simulated-rise.jsonl`. Those numbers are made up by `scripts/make-simulated.mjs`. The app shows a big banner, "Simulated readings, not a real person", while they play. A 28 second clip is too short to set a baseline and see a real rise, and I did not want to fake one with real-looking data.

## License

MIT
