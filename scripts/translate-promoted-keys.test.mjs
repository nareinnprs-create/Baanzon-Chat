import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  applyTranslations,
  buildTranslationPrompt,
  buildWorkPlan,
  loadPromotedKeys,
  parseTranslationResponse,
  runTranslation,
  selectFallbackKeys,
  translateBatch,
  validateTranslation,
} from './translate-promoted-keys.mjs';

const script = resolve(dirname(fileURLToPath(import.meta.url)), 'translate-promoted-keys.mjs');

function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'translate-promoted-'));
  const locales = join(root, 'client', 'src', 'locales');
  mkdirSync(join(locales, 'en'), { recursive: true });
  mkdirSync(join(locales, 'de'), { recursive: true });
  mkdirSync(join(locales, 'fr'), { recursive: true });
  const en = { a: 'Hello {{name}}', b: 'Save', c: 'Cancel' };
  const de = { a: 'Hello {{name}}', b: 'Save', c: 'Abbrechen' };
  const fr = { c: 'Annuler' };
  writeFileSync(join(locales, 'en', 'translation.json'), JSON.stringify(en, null, 2) + '\n');
  writeFileSync(join(locales, 'de', 'translation.json'), JSON.stringify(de, null, 2) + '\n');
  writeFileSync(join(locales, 'fr', 'translation.json'), JSON.stringify(fr, null, 2) + '\n');
  const keysFile = join(root, 'keys.json');
  writeFileSync(keysFile, JSON.stringify(['b', 'a', 'c', 'missing']));
  return { root, en, de, fr, keysFile };
}

function fakeGateway(translations) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    const prompt = body.messages[1].content;
    const src = JSON.parse(prompt.slice(prompt.lastIndexOf('\n') + 1));
    const out = {};
    for (const key of Object.keys(src)) {
      out[key] = translations[key] ?? `[x] ${src[key]}`;
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(out) } }] }),
    };
  };
  return { fetchImpl, calls };
}

test('fallback selection and work plan are deterministic and sorted', () => {
  const { root, keysFile } = makeRoot();
  try {
    const keys = loadPromotedKeys(keysFile);
    assert.deepEqual(keys, ['a', 'b', 'c', 'missing']);
    const en = { a: 'Hello {{name}}', b: 'Save', c: 'Cancel' };
    const de = { a: 'Hello {{name}}', b: 'Save', c: 'Abbrechen' };
    const fr = { c: 'Annuler' };
    assert.deepEqual(selectFallbackKeys({ en, bundle: de, keys }), ['a', 'b']);
    assert.deepEqual(selectFallbackKeys({ en, bundle: fr, keys }), ['a', 'b']);
    const bundles = { fr, de };
    const plan1 = buildWorkPlan({ en, bundles, keys });
    const plan2 = buildWorkPlan({ en, bundles: { de, fr }, keys });
    assert.deepEqual(plan1, plan2);
    assert.deepEqual(Object.keys(plan1), ['de', 'fr']);
    const promptA = buildTranslationPrompt({
      targetCode: 'de',
      targetName: 'German',
      entries: [
        { key: 'b', value: 'Save' },
        { key: 'a', value: 'Hello {{name}}' },
      ],
    });
    const promptB = buildTranslationPrompt({
      targetCode: 'de',
      targetName: 'German',
      entries: [
        { key: 'a', value: 'Hello {{name}}' },
        { key: 'b', value: 'Save' },
      ],
    });
    assert.equal(promptA, promptB);
    assert.ok(promptA.includes('German (de)'));
    assert.ok(promptA.includes('{"a":"Hello {{name}}","b":"Save"}'));
    assert.ok(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('translation validation enforces non-empty values and placeholders', () => {
  assert.equal(validateTranslation('Hello {{name}}', 'Hallo {{name}}').ok, true);
  assert.equal(validateTranslation('Hello {{name}}', 'Hallo').ok, false);
  assert.equal(validateTranslation('Hello {{name}}', 'Hallo {{other}}').ok, false);
  assert.equal(validateTranslation('Save', '   ').ok, false);
  assert.equal(validateTranslation('%s items', '%d items').ok, false);

  const entries = [
    { key: 'a', value: 'Hello {{name}}' },
    { key: 'b', value: 'Save' },
  ];
  assert.deepEqual(
    parseTranslationResponse('prefix {"b":" Speichern ","a":"Hallo {{name}}"} suffix', entries),
    { a: 'Hallo {{name}}', b: 'Speichern' },
  );
  assert.throws(() => parseTranslationResponse('no json here', entries), /did not contain/);
  assert.throws(
    () => parseTranslationResponse('{"a":"Hallo","b":"Speichern"}', entries),
    /placeholder mismatch/,
  );
  assert.throws(
    () => parseTranslationResponse('{"a":"Hallo {{name}}"}', entries),
    /invalid translation for b/,
  );
});

test('translateBatch sends deterministic gateway request and requires config', async () => {
  const entries = [
    { key: 'b', value: 'Save' },
    { key: 'a', value: 'Hello {{name}}' },
  ];
  const { fetchImpl, calls } = fakeGateway({ a: 'Hallo {{name}}', b: 'Speichern' });
  await assert.rejects(
    translateBatch({ baseUrl: '', apiKey: '', targetCode: 'de', targetName: 'German', entries }),
    /NOT_CONFIGURED/,
  );
  const out = await translateBatch({
    baseUrl: 'https://gateway.example/v1/',
    apiKey: 'key',
    model: 'test-model',
    targetCode: 'de',
    targetName: 'German',
    entries,
    fetchImpl,
  });
  assert.deepEqual(out, { a: 'Hallo {{name}}', b: 'Speichern' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://gateway.example/v1/chat/completions');
  assert.equal(calls[0].body.model, 'test-model');
  assert.equal(calls[0].body.temperature, 0);
  assert.equal(
    calls[0].body.messages[1].content,
    buildTranslationPrompt({
      targetCode: 'de',
      targetName: 'German',
      entries,
    }),
  );
});

test('runTranslation is resumable and apply only replaces fallback values', async () => {
  const { root, keysFile } = makeRoot();
  try {
    const outFile = join(root, 'out.json');
    await assert.rejects(runTranslation({ root, keysFile, outFile, env: {} }), /NOT_CONFIGURED/);
    const { fetchImpl, calls } = fakeGateway({
      a: 'Hallo {{name}}',
      b: 'Speichern',
      c: 'Abbrechen!',
    });
    const first = await runTranslation({
      root,
      keysFile,
      outFile,
      env: { OPRAIZ_BASEURL: 'https://gateway.example/v1', OPRAIZ_API_KEY: 'key' },
      fetchImpl,
      apply: true,
    });
    assert.equal(first.translatedCount, 4);
    assert.equal(calls.length, 2);
    assert.equal(first.applied.totalApplied, 4);

    const de = JSON.parse(
      readFileSync(join(root, 'client/src/locales/de/translation.json'), 'utf8'),
    );
    assert.deepEqual(de, { a: 'Hallo {{name}}', b: 'Speichern', c: 'Abbrechen' });
    const fr = JSON.parse(
      readFileSync(join(root, 'client/src/locales/fr/translation.json'), 'utf8'),
    );
    assert.deepEqual(fr, { c: 'Annuler', a: 'Hallo {{name}}', b: 'Speichern' });

    const second = await runTranslation({
      root,
      keysFile,
      outFile,
      env: { OPRAIZ_BASEURL: 'https://gateway.example/v1', OPRAIZ_API_KEY: 'key' },
      fetchImpl,
    });
    assert.equal(second.translatedCount, 0);
    assert.equal(second.skippedCount, 0);
    assert.equal(calls.length, 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('applyTranslations skips existing translations, invalid values and missing locales', () => {
  const { root } = makeRoot();
  try {
    const result = applyTranslations({
      root,
      fill: {
        locales: {
          de: { a: 'Hallo {{name}}', b: 'Speichern', c: 'Should not overwrite' },
          fr: { a: 'Bonjour {{name}}', b: 'Enregistrer', c: 'Annuler!', z: 'Unknown' },
          es: { a: 'Hola' },
        },
      },
    });
    assert.equal(result.totalApplied, 4);
    assert.deepEqual(
      result.locales.find((entry) => entry.locale === 'de'),
      { locale: 'de', applied: 2, skipped: 1 },
    );
    assert.deepEqual(
      result.locales.find((entry) => entry.locale === 'fr'),
      { locale: 'fr', applied: 2, skipped: 2 },
    );
    assert.equal(result.locales.find((entry) => entry.locale === 'es').missingFile, true);

    const dry = applyTranslations({
      root,
      fill: { locales: { fr: { b: 'Enregistrer' } } },
      dryRun: true,
    });
    assert.equal(dry.totalApplied, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('CLI plan/check work offline and translate fails explicitly without gateway env', () => {
  const { root, keysFile } = makeRoot();
  try {
    const planOut = execFileSync(
      process.execPath,
      [script, 'plan', '--json', '--root', root, '--keys', keysFile],
      { encoding: 'utf8' },
    );
    const plan = JSON.parse(planOut);
    assert.equal(plan.keyCount, 4);
    assert.deepEqual(plan.missingFromEn, ['missing']);
    assert.deepEqual(plan.locales, { de: 2, fr: 2 });

    const validKeysFile = join(root, 'valid-keys.json');
    writeFileSync(validKeysFile, JSON.stringify(['a', 'b', 'c']));
    const checkOut = execFileSync(
      process.execPath,
      [script, '--check', '--root', root, '--keys', validKeysFile],
      { encoding: 'utf8' },
    );
    assert.match(checkOut, /check passed: 3 keys in en/);

    const env = { ...process.env, OPRAIZ_BASEURL: '', OPRAIZ_API_KEY: '' };
    const badCheck = spawnSync(
      process.execPath,
      [script, '--check', '--root', root, '--keys', keysFile],
      { encoding: 'utf8', env },
    );
    assert.notEqual(badCheck.status, 0);
    assert.match(badCheck.stderr, /missing from en/);

    const translate = spawnSync(
      process.execPath,
      [
        script,
        'translate',
        '--root',
        root,
        '--keys',
        validKeysFile,
        '--out',
        join(root, 'out.json'),
      ],
      { encoding: 'utf8', env },
    );
    assert.notEqual(translate.status, 0);
    assert.match(translate.stderr, /NOT_CONFIGURED/);

    const apply = spawnSync(
      process.execPath,
      [script, 'apply', '--root', root, '--fill', join(root, 'missing-fill.json')],
      { encoding: 'utf8', env },
    );
    assert.notEqual(apply.status, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
