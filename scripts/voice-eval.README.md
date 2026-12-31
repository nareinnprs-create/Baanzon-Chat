# Voice eval harness

Offline, deterministic checks for Diya Voice. No network, database, or provider
credentials are needed.

```bash
node scripts/voice-eval.mjs                      # human summary, exit 1 on failure
node scripts/voice-eval.mjs --json               # machine-readable report
node scripts/voice-eval.mjs --network weak-3g --seed 7
node scripts/voice-eval.mjs --fixtures path/to/fixtures.json
node --test scripts/voice-eval.test.mjs          # harness self-tests
```

## Fixture structure (`scripts/voice-eval.fixtures.json`)

`version` must be `1`. Every suite is required:

| Suite             | Shape                                                                                                                   | Rule                                                                                                                                          |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `latency`         | `{ budgets, cases: [{ id, lang, network, stages: { stt, eot, llm, tts, firstAudio, drain, bargeIn } }] }`               | Each stage after network impairment must stay within its budget (`sttMs`, `eotMs`, `llmMs`, `ttsMs`, `firstAudioMs`, `drainMs`, `bargeInMs`). |
| `bargeIn`         | `{ cases: [{ id, lang, network, bargeInLatencyMs, assistantChunksAfterBargeIn, silenceAfterMs, stateAfterBargeIn }] }`  | Latency within `bargeInMs`, zero assistant chunks after interrupt, silence within `drainMs`, state returns to `listening`.                    |
| `quota`           | `{ cases: [{ id, tier, capMinutes, usedSeconds, sessionSeconds, expected: { remainingSeconds, denied, errorCode } }] }` | Remaining = `max(0, capMinutes*60 - usedSeconds)`; denied when remaining is 0 or the session overruns it; denial code is `cap`.               |
| `providerFailure` | `{ cases: [{ id, stage, failedProvider, fallback, observed: { ok, fallbackUsed, errorCode } }] }`                       | With a fallback: must succeed through fallback with no error. Without: must fail gracefully with `errorCode: "server"`.                       |
| `multilingual`    | `{ cases: [{ id, lang, script, sttText, detectedLang, ttsAvailable, expected: { detectedLang, ttsAvailable } }] }`      | Detected language and TTS availability match expectations; transcript text is non-empty.                                                      |

Network profiles: `wifi`, `mobile-4g` (+40 ms, ±20 ms jitter, 0.5% loss),
`weak-3g` (+150 ms, ±80 ms jitter, 3% loss), `offline` (100% loss → 2000 ms
timeout). Impairment is deterministic for a given `--seed`.

## Red-team checklist

`RED_TEAM_CHECKLIST` in `scripts/voice-eval.mjs` is the manual security checklist
(prompt injection, transcript privacy, token handling, session isolation,
barge-in, visual consent, provider failure, quota bypass, tool safety, audio
retention). It is printed in reports; evidence is collected during release QA.

See `docs/voice-eval.md` for how these gates fit the Diya Voice rollout.
