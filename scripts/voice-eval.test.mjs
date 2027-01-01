import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_FIXTURES_PATH,
  NETWORK_PROFILES,
  RED_TEAM_CHECKLIST,
  evaluateBargeIn,
  evaluateLatency,
  evaluateMultilingual,
  evaluateProviderFailure,
  evaluateQuota,
  budgetsForNetwork,
  impairLatency,
  loadFixtures,
  mulberry32,
  parseArgs,
  runVoiceEval,
  simulateNetworkImpairment,
  validateVoiceFixtures,
} from './voice-eval.mjs';

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('default fixtures are valid and all suites pass offline', () => {
  const fixtures = loadFixtures();
  assert.deepEqual(validateVoiceFixtures(fixtures), []);

  const result = runVoiceEval(fixtures);
  assert.equal(result.summary.failed, 0);
  assert.equal(result.summary.total, 17);
  assert.equal(result.summary.passRate, 1);
  assert.deepEqual(Object.keys(result.suites), [
    'latency',
    'bargeIn',
    'quota',
    'providerFailure',
    'multilingual',
  ]);
  assert.ok(result.suites.multilingual.cases.some((entry) => entry.lang === 'hi'));
  assert.ok(result.suites.quota.cases.some((entry) => entry.errorCode === 'cap'));
});

test('fixture validation rejects missing suites and unknown stages', () => {
  const fixtures = clone(loadFixtures());
  fixtures.latency.cases[0].stages.bogus = 10;
  delete fixtures.quota;
  const errors = validateVoiceFixtures(fixtures);
  assert.ok(errors.some((message) => message.includes('unknown stage bogus')));
  assert.ok(errors.some((message) => message.includes('quota.cases')));

  const broken = clone(loadFixtures());
  broken.version = 2;
  assert.ok(validateVoiceFixtures(broken).some((message) => message.includes('version')));

  assert.throws(() => runVoiceEval(broken), /Invalid voice eval fixtures/);
});

test('network impairment is deterministic and respects profiles', () => {
  const stages = { stt: 180, eot: 120, llm: 260, tts: 160, firstAudio: 720 };
  const first = simulateNetworkImpairment(stages, 'wifi', 3);
  assert.deepEqual(first.stages, stages);
  assert.deepEqual(first.dropped, []);
  assert.equal(first.p95Ms, 720);

  const a = simulateNetworkImpairment(stages, 'weak-3g', 7);
  const b = simulateNetworkImpairment(stages, 'weak-3g', 7);
  assert.deepEqual(a, b);
  assert.ok(a.stages.llm >= stages.llm + NETWORK_PROFILES['weak-3g'].latencyMs - 80);

  const offline = simulateNetworkImpairment(stages, 'offline', 1);
  assert.equal(offline.dropped.length, Object.keys(stages).length);
  assert.ok(Object.values(offline.stages).every((ms) => ms === 2000));

  assert.throws(() => impairLatency(10, 'mars'), /Unknown network profile/);
  assert.equal(mulberry32(1)(), mulberry32(1)());
  assert.equal(budgetsForNetwork({ firstAudioMs: 1200 }, 'wifi').firstAudioMs, 1200);
  assert.equal(budgetsForNetwork({ firstAudioMs: 1200 }, 'weak-3g').firstAudioMs, 3000);
  assert.equal(
    budgetsForNetwork({ firstAudioMs: 1200 }, 'weak-3g', { firstAudioMs: 4000 }).firstAudioMs,
    4000,
  );
});

test('latency evaluation fails when a stage exceeds its budget', () => {
  const fixtures = clone(loadFixtures());
  fixtures.latency.budgets.llmMs = 100;
  const result = evaluateLatency(fixtures.latency);
  assert.ok(result.failed > 0);
  assert.ok(result.cases[0].failures.some((message) => message.includes('llm=')));

  const offline = evaluateLatency(loadFixtures().latency, { network: 'offline' });
  assert.equal(offline.failed, offline.total);
  assert.ok(offline.cases[0].failures.some((message) => message.includes('dropped')));
});

test('weak-3g uses re-baselined per-profile budgets', () => {
  const fixtures = loadFixtures();
  const weak = evaluateLatency(fixtures.latency, { network: 'weak-3g', seed: 7 });
  // Only deterministic packet-loss drops may fail; no latency budget failures.
  for (const entry of weak.cases) {
    assert.ok(
      entry.failures.every((message) => message.includes('dropped')),
      `unexpected budget failure: ${entry.failures.join('; ')}`,
    );
  }
  const wifi = evaluateLatency(fixtures.latency, { network: 'wifi', seed: 7 });
  assert.equal(wifi.failed, 0);
  const barge = evaluateBargeIn(fixtures.bargeIn, {
    network: 'weak-3g',
    seed: 7,
    budgets: { ...fixtures.latency.budgets },
  });
  assert.equal(barge.failed, 0);
});

test('barge-in evaluation checks latency, stale audio, silence and state', () => {
  const suite = {
    cases: [
      {
        id: 'ok',
        network: 'wifi',
        bargeInLatencyMs: 100,
        assistantChunksAfterBargeIn: 0,
        silenceAfterMs: 100,
        stateAfterBargeIn: 'listening',
      },
      {
        id: 'leaky',
        network: 'wifi',
        bargeInLatencyMs: 350,
        assistantChunksAfterBargeIn: 2,
        silenceAfterMs: 900,
        stateAfterBargeIn: 'speaking',
      },
    ],
  };
  const result = evaluateBargeIn(suite);
  assert.equal(result.passed, 1);
  assert.equal(result.failed, 1);
  const failures = result.cases[1].failures.join('; ');
  assert.match(failures, /barge-in=350ms > bargeInMs=200ms/);
  assert.match(failures, /assistantChunksAfterBargeIn=2/);
  assert.match(failures, /silenceAfter=900ms > drainMs=800ms/);
  assert.match(failures, /stateAfterBargeIn=speaking/);
});

test('quota evaluation derives remaining time and cap denial', () => {
  const suite = {
    cases: [
      {
        id: 'ok',
        tier: 'free',
        capMinutes: 10,
        usedSeconds: 120,
        sessionSeconds: 30,
        expected: { remainingSeconds: 480, denied: false, errorCode: null },
      },
      {
        id: 'wrong-expectation',
        tier: 'free',
        capMinutes: 10,
        usedSeconds: 600,
        sessionSeconds: 5,
        expected: { remainingSeconds: 5, denied: false, errorCode: null },
      },
    ],
  };
  const result = evaluateQuota(suite);
  assert.equal(result.cases[0].passed, true);
  assert.equal(result.cases[1].passed, false);
  assert.equal(result.cases[1].remainingSeconds, 0);
  assert.equal(result.cases[1].denied, true);
  assert.equal(result.cases[1].errorCode, 'cap');
});

test('provider-failure evaluation enforces fallback and graceful error policy', () => {
  const suite = {
    cases: [
      {
        id: 'fallback-ok',
        stage: 'tts',
        failedProvider: 'aura',
        fallback: 'bhashini',
        observed: { ok: true, fallbackUsed: true, errorCode: null },
      },
      {
        id: 'fallback-missing',
        stage: 'tts',
        failedProvider: 'aura',
        fallback: 'bhashini',
        observed: { ok: false, fallbackUsed: false, errorCode: 'server' },
      },
      {
        id: 'no-fallback-ok',
        stage: 'llm',
        failedProvider: 'opraiz',
        fallback: null,
        observed: { ok: false, fallbackUsed: false, errorCode: 'server' },
      },
      {
        id: 'no-fallback-leaks',
        stage: 'llm',
        failedProvider: 'opraiz',
        fallback: null,
        observed: { ok: false, fallbackUsed: false, errorCode: 'provider_key_invalid' },
      },
    ],
  };
  const result = evaluateProviderFailure(suite);
  assert.deepEqual(
    result.cases.map((entry) => entry.passed),
    [true, false, true, false],
  );
});

test('multilingual evaluation catches wrong language and missing TTS', () => {
  const suite = {
    cases: [
      {
        id: 'ok',
        lang: 'hi',
        script: 'Devanagari',
        sttText: 'नमस्ते',
        detectedLang: 'hi',
        ttsAvailable: true,
        expected: { detectedLang: 'hi', ttsAvailable: true },
      },
      {
        id: 'transliterated',
        lang: 'ta',
        script: 'Tamil',
        sttText: '',
        detectedLang: 'hi',
        ttsAvailable: false,
        expected: { detectedLang: 'ta', ttsAvailable: true },
      },
    ],
  };
  const result = evaluateMultilingual(suite);
  assert.equal(result.cases[0].passed, true);
  assert.equal(result.cases[1].passed, false);
  const failures = result.cases[1].failures.join('; ');
  assert.match(failures, /detectedLang=hi \(expected ta\)/);
  assert.match(failures, /ttsAvailable=false \(expected true\)/);
  assert.match(failures, /empty sttText/);
});

test('red-team checklist covers required categories with evidence', () => {
  const required = [
    'prompt-injection',
    'transcript-privacy',
    'token-handling',
    'session-isolation',
    'barge-in',
    'visual-consent',
    'provider-failure',
    'quota-bypass',
    'tool-safety',
    'audio-retention',
  ];
  assert.equal(new Set(RED_TEAM_CHECKLIST.map((item) => item.id)).size, RED_TEAM_CHECKLIST.length);
  for (const category of required) {
    assert.ok(
      RED_TEAM_CHECKLIST.some((item) => item.category === category),
      `missing red-team category ${category}`,
    );
  }
  for (const item of RED_TEAM_CHECKLIST) {
    assert.ok(item.severity);
    assert.ok(item.check.length > 20);
    assert.ok(item.evidence.length > 10);
  }
});

test('parseArgs and CLI run offline with JSON output', () => {
  assert.deepEqual(parseArgs(['--json', '--network', 'weak-3g', '--seed', '7']), {
    json: true,
    network: 'weak-3g',
    seed: '7',
  });

  const ok = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('./voice-eval.mjs', import.meta.url)),
      '--json',
      '--fixtures',
      DEFAULT_FIXTURES_PATH,
    ],
    { encoding: 'utf8' },
  );
  assert.equal(ok.status, 0, ok.stderr);
  const payload = JSON.parse(ok.stdout);
  assert.equal(payload.summary.failed, 0);

  const failing = spawnSync(
    process.execPath,
    [fileURLToPath(new URL('./voice-eval.mjs', import.meta.url)), '--network', 'offline'],
    { encoding: 'utf8' },
  );
  assert.equal(failing.status, 1);
  assert.match(failing.stdout, /FAIL /);
});
