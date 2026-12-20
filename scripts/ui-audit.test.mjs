import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script = resolve(dirname(fileURLToPath(import.meta.url)), 'ui-audit.mjs');

function runAudit(root, extraArgs = []) {
  return execFileSync(process.execPath, [script, '--root', root, '--json', ...extraArgs], {
    encoding: 'utf8',
  });
}

test('ui-audit counts palette classes, hex colors, icon mixing and state libraries', () => {
  const root = mkdtempSync(join(tmpdir(), 'ui-audit-'));
  try {
    mkdirSync(join(root, 'nested'));
    mkdirSync(join(root, '__tests__'));
    writeFileSync(
      join(root, 'Offender.tsx'),
      [
        "import { X } from 'lucide';",
        "import { Check } from 'lucide-react';",
        "import { useRecoilState } from 'recoil';",
        "export const a = 'bg-gray-500 text-red-600 bg-surface-primary';",
        "export const b = { color: '#ff0000' };",
        '// comment with bg-blue-500 and #123456 should be ignored',
      ].join('\n'),
    );
    writeFileSync(
      join(root, 'nested', 'Clean.tsx'),
      [
        "import { useState } from 'react';",
        "import { useAtom } from 'jotai';",
        "export const c = 'bg-surface-primary text-text-primary border-border-light';",
      ].join('\n'),
    );
    writeFileSync(join(root, '__tests__', 'Ignored.spec.tsx'), "export const d = 'bg-red-500';\n");

    const result = JSON.parse(runAudit(root));
    assert.equal(result.filesScanned, 2, 'test files are excluded by default');
    assert.equal(result.rawPalette.total, 2);
    assert.equal(result.rawPalette.files, 1);
    assert.equal(result.inlineHex.total, 1);
    assert.equal(result.lucide.legacyFiles, 1);
    assert.equal(result.lucide.reactFiles, 1);
    assert.equal(result.lucide.mixedFiles, 1);
    assert.equal(result.state.recoilFiles, 1);
    assert.equal(result.state.jotaiFiles, 1);
    assert.equal(result.state.mixedFiles, 0);

    assert.throws(
      () => runAudit(root, ['--check']),
      (error) => error.status === 1 && /ui-audit --check failed/.test(String(error.stderr)),
    );

    const cleanRoot = mkdtempSync(join(tmpdir(), 'ui-audit-clean-'));
    try {
      writeFileSync(join(cleanRoot, 'Clean.tsx'), "export const x = 'bg-surface-primary';\n");
      const clean = JSON.parse(runAudit(cleanRoot, ['--check']));
      assert.equal(clean.rawPalette.total, 0);
      assert.equal(clean.inlineHex.total, 0);
      assert.equal(clean.lucide.legacyFiles, 0);
    } finally {
      rmSync(cleanRoot, { recursive: true, force: true });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
