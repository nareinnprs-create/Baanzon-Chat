# Diya Voice eval harness

Status: implemented 2026-12-30 (V-36). Offline and deterministic; no external
network, provider keys or database required.

## What it covers

| Area             | What is evaluated                                                                                         | Fixture fields                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Latency          | Per-stage budgets for STT, EOT, LLM, TTS, first audio, drain, barge-in after simulated network impairment | `stages` in ms                                                                           |
| Barge-in         | Interrupt latency, zero stale assistant audio chunks, silence drain, state back to `listening`            | `bargeInLatencyMs`, `assistantChunksAfterBargeIn`, `silenceAfterMs`, `stateAfterBargeIn` |
| Quota            | Remaining seconds and `cap` denial from `capMinutes`, `usedSeconds`, `sessionSeconds`                     | `expected.remainingSeconds`, `expected.denied`, `expected.errorCode`                     |
| Provider failure | Fallback used when available; generic `server` error when not; no internal error codes leak               | `fallback`, `observed`                                                                   |
| Multilingual     | Detected language, non-empty transcript, TTS availability for en/hi/ta/bn/mr/ur samples                   | `expected.detectedLang`, `expected.ttsAvailable`                                         |

`scripts/voice-eval.fixtures.json` holds the default cases. The harness exports
`validateVoiceFixtures`, `runVoiceEval`, `evaluateLatency`, `evaluateBargeIn`,
`evaluateQuota`, `evaluateProviderFailure`, `evaluateMultilingual`,
`impairLatency`, `simulateNetworkImpairment` and `RED_TEAM_CHECKLIST` so other
scripts or CI can import them.

## Network impairment

`NETWORK_PROFILES` in `scripts/voice-eval.mjs`:

| Profile     | Added latency | Jitter | Loss                   |
| ----------- | ------------- | ------ | ---------------------- |
| `wifi`      | 0 ms          | 0 ms   | 0%                     |
| `mobile-4g` | 40 ms         | ±20 ms | 0.5%                   |
| `weak-3g`   | 150 ms        | ±80 ms | 3%                     |
| `offline`   | —             | —      | 100% (2000 ms timeout) |

Impairment uses a seeded PRNG (`mulberry32`), so a run with `--seed N` is
reproducible. Dropped stages are reported as failures with the stage name.

## Running

```bash
node scripts/voice-eval.mjs
node scripts/voice-eval.mjs --json
node scripts/voice-eval.mjs --network weak-3g --seed 7
node --test scripts/voice-eval.test.mjs
```

Exit code is `0` when every case passes and `1` on any failure. The default
fixtures pass; `--network offline` intentionally fails every latency and
barge-in case to prove the impairment path.

## Red-team checklist

`RED_TEAM_CHECKLIST` contains ten manual security checks with severity and
required evidence: prompt injection, transcript privacy, token handling,
session isolation, barge-in, visual consent, provider failure, quota bypass,
tool safety and audio retention. These are release gates, not automated by the
offline runner; evidence is recorded during staging/live QA.

## Limits

- Fixtures are synthetic observations; they do not call providers. Run the
  pod-side probes (`scripts/voice-matrix.mjs`, `scripts/voice-e2e.js`) for live
  provider and language checks.
- Default latency budgets are harness targets, not measured SLOs; update them
  after the provider bake-off (V-33) and the WebRTC SFU lane (V-32) are approved.
- Multilingual checks validate detected language and TTS availability, not
  transcript character error rate; real audio accuracy is covered by
  `scripts/voice-matrix.mjs` on the pod.
