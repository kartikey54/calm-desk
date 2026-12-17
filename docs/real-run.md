# What real SmartSpectra data taught me

Round one of Calm Desk was tested mostly on made-up numbers, because my only real recording was 35 seconds long. For this round I ran longer real sessions through the SDK and let them change the design.

There is still no live person in these runs. They use a free [Pexels stock clip](https://www.pexels.com/video/4052826/) of a person at a laptop, run through SmartSpectra 3.5.0 in real time. The numbers are real SDK output for that video.

**Read the numbers with that in mind.** A 28 second clip played forward and backward, plus a frozen frame, is a hard and unnatural input: the face, light and motion repeat and reverse every 28 seconds. Slow-to-stable breathing and an HRV that never settles are what the SDK did with *this* input, not a measure of how it does on a live face at a desk. I report them because Calm Desk has to behave well on bad input too.

## Run 1: six minutes (`samples/stock-6min.jsonl`)

The clip is 28 seconds, so I played it forward then backward, over and over, to make a 4.7 minute video with no jump cuts. The SDK ran on it for about 6 minutes.

| Signal | Readings | With a confidence score | Marked `stable` by the SDK |
| --- | --- | --- | --- |
| Breathing rate | 83 | 74 (first after 48 s) | 15 (first after 97 s) |
| Pulse | 316 | 312 (first after 15 s) | 267 |
| HRV (RMSSD) | 176 | 151 (first after 87 s) | 0 (confidence stayed near 10) |

What changed because of it:

1. **Breathing could almost never count.** Round one only trusted breathing rates the SDK marked stable, and in the short clip there were none. Now a rate also counts when the chest wave itself, over the last 20 seconds, shows the same pace within 1.5 breaths a minute. On this run that adds 9 readings to the SDK's 15, and the breathing baseline comes out at 10.2. The pace read from the wave alone sits at 10 to 10.5 the whole run.
2. **HRV is only used when the SDK says it is steady.** On this run it never was, so Calm Desk never showed it in a before and after. I stopped calling HRV a headline signal.
3. **"Did it help?" was too easy to pass.** Nobody in this video follows any guide. So I started a check every 5 seconds across the run and asked: how often would Calm Desk say "it looks like it helped" anyway? (`node scripts/false-alarm.mjs`)

| Rule | Said "it helped" with nobody doing anything |
| --- | --- |
| Round one: after window from 40 s in (inside the guided minute), pulse down 3 or breathing down 2 | 7 of 39 (18%) |
| Now: after window 80 to 110 s (after the minute and a 20 s settle), pulse or HRV change bigger than both the SDK's stated error and your own jitter in the minute before | 2 of 39 (5%) |

With no intervention at all, the pulse median moved by 5.3 beats a minute on a typical check and up to 16. A fixed 3 beat bar is not enough on webcam data, so the bar is now the bigger of the SDK's error (3 beats, 5 ms) and how much your own readings jumped around in the minute before.

Two caveats. The 39 checks overlap heavily (each spans 110 s, and they start 5 s apart), so they cover only about 3 separate stretches of data, and "2 of 39" is a rough rate, not a precise one. And a false-yes rate is only half the story, so I also measured hits, below.

5% is still not zero. That is why there is now a **quiet minute** button: the same before and after check with no guide. If slow breathing really helps you, your guided minutes should beat your quiet minutes. The session summary lists both.

Breathing during the guided minute is slow by design, so it is no longer used as proof. It is reported as "you followed the guide N% of the way".

### Would it notice a real drop? (hit rate)

To check the other side, the same script adds a pulse drop to every pulse reading after the minute ends, as if the minute had really worked, and counts how often the current rule says "it helped":

| Pulse drop added after the minute | Called "it helped" |
| --- | --- |
| none (false yes, above) | 2 of 39 (5%) |
| 3 beats/min | 3 of 39 (8%) |
| 5 beats/min | 4 of 39 (10%) |
| 8 beats/min | 8 of 39 (21%) |
| 12 beats/min | 14 of 39 (36%) |

So on this input the check is cautious to the point of being nearly blind to small changes. The reason is the bar: the pulse readings in the minute before a check varied by a median of 14 beats (up to 18), so only a bigger change counts. That is the trade-off I chose. On jumpy readings Calm Desk says "No clear change" and tells you why ("your pulse readings varied by about 14 beforehand"), instead of guessing. On steadier readings the bar falls toward the SDK's own 3 beat error and the check gets sharper. Whether a live face at a desk is that steady is the first thing a real session should show.

You can run both numbers on your own recording: `node scripts/false-alarm.mjs me.jsonl` (add `--json` for machine-readable output). The same recipe (replay a real recording, start checks where nothing happened, then add a known change and see if it is caught) works for any SmartSpectra feature that makes a before and after claim.

## Run 2: a held breath stand-in (`samples/stock-freeze.jsonl`)

The SDK's `APNEA`, `BREATHING_AMPLITUDE` and `INHALE_EXHALE_RATIO` metrics are marked "Unavailable" in the SDK's own docs (`js/messages/generated.d.ts`: requesting them makes start fail). `BREATHING_RATE_STRICT` and `PULSE_RATE_STRICT` also failed to configure on my free key. So Calm Desk spots possible breath holds from the chest trace: movement over the last 12 seconds below 30% of your own usual movement.

To test it on real SDK output, I froze the clip on one frame for 16 seconds in the middle of a 2 minute run. A frozen frame freezes everything, not just the chest, so it is a stand-in, not a real held breath.

| Chest trace movement (std. dev. over 4 s) | |
| --- | --- |
| Normal breathing around it | 0.5 to 1.5 |
| During the frozen 16 seconds | 0.000 to 0.027 |

The breath-hold cue fired once, about 10 seconds into the freeze. On the 6 minute run of normal breathing it never fired.

## What still needs a real person

A live webcam session at a desk: calm, then a stressor, then a guided minute and a quiet minute. The tools are ready (`node server.js --record me.jsonl`, then `node scripts/false-alarm.mjs me.jsonl`).
