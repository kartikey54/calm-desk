# Calm Desk

**A breathing break that tells you if it actually worked.**

**[Try it in your browser](https://kartikey54.github.io/calm-desk/)**: no install, no camera, no key. It replays real SmartSpectra readings (and a labelled simulated session) through the real Calm Desk engine.

![Calm Desk: a guided minute and a quiet minute, measured the same way](docs/cover-v3.png)

It is 3pm, the build is red, and you have been breathing fast for ten minutes without noticing. Calm Desk is a focus timer that watches for that. It reads your breathing from the webcam with the [Presage SmartSpectra SDK](https://github.com/Presage-Security/SmartSpectra) and draws your chest movement next to a slow breathing guide. If your breathing or pulse goes up and stays up, it offers one minute of slow breathing. Then it checks whether that minute helped, using readings taken after the minute, and only says "it helped" when the change is bigger than the normal jitter in your own readings.

Most breathing tools guide you. Calm Desk also runs an honest before and after, with a do-nothing **quiet minute** to compare against.

**Who it is for:** people who find it hard to feel their own body signals (interoception), so they cannot tell whether a breathing exercise did anything. Calm Desk shows the breath they cannot feel, and answers "did it help?" from outside. It is a wellbeing helper, not a medical device.

**What is new in this version:** a [no-install browser demo](https://kartikey54.github.io/calm-desk/), and both sides of the self-test. On real SDK data where nobody did anything, the old "did it help?" rule said yes on 7 of 39 overlapping checks (18%), the new one on 2 of 39 (5%). With a pulse drop added after the minute, it caught 8 beats 21% of the time and 12 beats 36% of the time: on jumpy readings it would rather say "No clear change" than guess. Details: [docs/real-run.md](docs/real-run.md).

![A stock video of a person at a laptop next to Calm Desk drawing the SDK's chest breathing trace](docs/live-pip.gif)

*Real SDK output: a stock video of a person at a laptop (top left), run through SmartSpectra in real time. Solid line: the SDK's chest breathing trace. Dashed line: the guide.*

Demo video (about 2 min, captions, no voiceover): [YouTube](https://youtu.be/YxwKIqyMkPA) or the mp4 in the [latest release](https://github.com/kartikey54/calm-desk/releases/latest).

## Try it in one minute, no API key

```bash
git clone https://github.com/kartikey54/calm-desk && cd calm-desk
npm install
npm run demo        # simulated readings that walk the whole loop, opens your browser
npm run demo:real   # replay of 6 minutes of real SmartSpectra readings from a stock video
node scripts/false-alarm.mjs   # false yes and hit rate of "did it help?" on real readings (takes a few minutes)
```

Replays never load the SDK and never touch the camera. The [browser demo](https://kartikey54.github.io/calm-desk/) is the same replay with no install (`web/shim.js` stands in for the server; built by `scripts/build-site.mjs`). For the live camera, see [Run it live](#run-it-live).

## Signals used

Calm Desk asks the SDK for exactly these metrics (`METRICS` in `src/presage.js`), and uses every one:

| Requested metric | How Calm Desk uses it |
| --- | --- |
| `CHEST_BREATHING` (`breathing.upperTrace`) | Drawn live next to the guide. Scored for how much of it moves at the guide's pace ("in step with the guide"). Its own pace confirms breathing rates that have no confidence yet. Its size spots possible breath holds. |
| `BREATHING_RATE` + `stable` / confidence | Baseline, rise detection, the pacer's starting point. Counts when the SDK marks it stable, or when the chest trace agrees within 1.5 breaths a minute ("confirmed by your chest wave"). Otherwise shown as "early estimate". |
| `PULSE_RATE` + `stable` / confidence | Baseline, rise detection and the "did it help?" verdict. |
| `HRV` (RMSSD) + `stable` | Shown once steady, and used in the "did it help?" verdict only when steady. On my real recordings it never got steady, so real checks so far rest on pulse. |
| `TALKING` (`face.talking`) | Nudges wait while you talk and for 8 seconds after. The summary counts how many times a nudge actually waited. |
| `BLINKING` (`face.blinking`) | If your blink rate drops well below your own start-of-session rate for a few minutes, a quiet "look far away for 20 seconds" cue. |
| `validationStatus` | Every code becomes a short sentence ("It is too dark. Turn on a light in front of you."). No-face, motion and framing codes pause nudges. |
| `processingStatus`, `error` | End of a file, clean stop and clear error messages. |

Not requested, and why:

- `APNEA`, `BREATHING_AMPLITUDE`, `INHALE_EXHALE_RATIO`: the SDK's own docs (`js/messages/generated.d.ts`) mark them "Unavailable: requesting makes start fail". So breath holds are read from the chest trace instead.
- `BREATHING_RATE_STRICT`, `PULSE_RATE_STRICT`: start failed with "configuration failed" on my free key.
- `ABDOMEN_BREATHING`: the belly trace stayed empty in my SDK 3.5.0 runs.
- `ARTERIAL_PRESSURE_TRACE`: not needed, since the SDK's pulse rate comes from the same signal.

Where the confidence bars come from: the same SDK docs say `stable` means confidence of at least 45 for breathing rate (within 1 breath a minute), 40 for pulse (within 3 beats) and 50 for HRV (within 5 ms), pointing to the Presage model cards.

## What it does

- **Consent first.** A plain screen says what the camera is used for. Nothing starts until you agree.
- **Breathing guide.** It starts at your own breathing rate and slows gently toward 6 breaths a minute. A new pace only starts at the beginning of a breath, so the circle never jumps.
- **Your breath, drawn.** The chest trace from the SDK is drawn under the circle, with the guide's rhythm dashed. The "in step" score asks whether you breathe at the guide's pace. It ignores timing lag on purpose, because the trace arrives a little late.
- **Gentle nudges.** The first minute of trusted readings sets your baseline. A rise of 4 breaths or 10 beats a minute that lasts 45 seconds gets one offer, at most every 5 minutes. Old readings, readings while the face check fails, and anything while you talk never count.
- **Did it help?** "One minute of slow breathing" (from a nudge or any time) moves the guide to 6 a minute. When the minute ends, the guide turns off, you breathe normally for 20 seconds, and Calm Desk takes the "after" readings over the next 30 seconds. "Before" is the 30 seconds before the minute (60 for HRV). The verdict uses pulse and HRV. It says "it looks like it helped" only when the change is bigger than both the SDK's stated error (3 beats, 5 ms) and how much your own readings jumped around in the minute before. Breathing during the minute is slow by design, so it is only shown as "you followed the guide N% of the way".
- **Quiet minute, to compare.** The same check with no guide. If slow breathing really helps you, your guided minutes should beat your quiet minutes. The session summary lists both.
- **Breath holds.** Many people hold their breath while they concentrate. If your chest trace moves less than 30% of your own usual movement for 12 seconds while you work, Calm Desk asks, once, whether you are holding your breath.
- **Eye breaks.** A quiet cue when your blinking drops well below your own normal.
- **Focus timer.** 25 minutes by default (`--focus 50` for longer). When it ends, the camera turns off and you get a short summary. Start again without a refresh.

![The did it help check](docs/sim-check.png)

*This screenshot uses simulated readings, so the whole loop fits in two minutes. The real-data check is in the image at the top.*

## Who it is for

People who miss early body cues during long focus, and do not notice tension until it is loud. Calm Desk does not diagnose anything. It points at what the camera sees, in plain words, and lets you decide.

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
npm test                                    # engine, signals, replay (incl. real SDK recordings) and server tests
```

`--demo-timing` shortens the baseline, hold and breathing-minute times so a short clip can show the full loop.

### Try the self-check on yourself

```bash
node server.js --record me.jsonl            # work for 20+ minutes; use both buttons a few times
node scripts/false-alarm.mjs me.jsonl       # how often the check says "helped" by chance on your own data
```

The summary at the end lists your guided minutes and your quiet minutes side by side.

## How it works

```mermaid
flowchart LR
  cam[Camera or video file] --> sdk[SmartSpectra SDK]
  sdk -->|chest trace, rate, pulse, HRV,<br/>talking, blinking, validation| wrap[src/presage.js<br/>normalize]
  rec[(recorded .jsonl)] -->|replay| eng
  wrap --> eng[src/engine.js<br/>baseline, gates, nudges, pace match,<br/>breath holds, did-it-help check]
  eng --> srv[server.js<br/>one SSE stream]
  srv --> ui[public/<br/>guide, wave, timer, hints]
  ui -->|start, stop, one minute| srv
```

- `src/presage.js` wraps the Node SDK. It requests an explicit list of six metrics and turns each `metrics` event into small normalized samples.
- `src/engine.js` is plain logic with no I/O: confidence gates, wave confirmation, baseline, rise detection, talking hold, nudge cooldown, the pace match (a single-frequency power share on the detrended chest trace), breath-hold detection, the before/after check and the timer. That is why it is easy to test.
- `src/replay.js` plays back recorded readings with their original timing.

## The demo, honestly

Nobody was at my desk camera, so every real part uses a free [Pexels stock clip](https://www.pexels.com/video/4052826/) of a person at a laptop, run through the SDK in real time. Those are real SmartSpectra readings for that video:

- `samples/desk-session.jsonl`: the 28 second clip, once.
- `samples/stock-6min.jsonl`: the clip played forward and backward for 6 minutes, to see what the SDK does over a longer session (breathing confidence, HRV, jitter). See [docs/real-run.md](docs/real-run.md).
- `samples/stock-freeze.jsonl`: the clip with one frame held for 16 seconds, a stand-in for a held breath.

The full nudge loop (talking, rise, nudge, slow breathing minute, check, breath hold) replays `samples/simulated-rise.jsonl`. Those numbers are made up by `scripts/make-simulated.mjs`, with breathing rates that have no confidence score, like most real ones. The app shows a big banner, "Simulated readings, not a real person", while they play.

A live person at a real desk is still missing. That is the next test.

## License

MIT
