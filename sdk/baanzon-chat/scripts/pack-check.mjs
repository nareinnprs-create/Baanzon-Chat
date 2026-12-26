#!/usr/bin/env node
/**
 * Safe pre-pack check for the SDK package. Does not publish or create a
 * tarball; run `npm pack` manually when an operator approves a release.
 */
import { access, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(await readFile(resolve(root, 'package.json'), 'utf8'));

const requiredFiles = ['README.md', 'src/index.js', 'src/index.d.ts'];
const exportTargets = Object.values(pkg.exports ?? {})
  .flatMap((target) => (typeof target === 'string' ? [target] : Object.values(target ?? {})))
  .filter((target) => typeof target === 'string' && target !== './package.json');

const failures = [];
if (!pkg.name || !pkg.version || !pkg.license) {
  failures.push('package.json must define name, version and license');
}
if (!pkg.files?.includes('src')) {
  failures.push('package.json files must include "src"');
}
for (const file of [...new Set([...requiredFiles, ...exportTargets])]) {
  try {
    await access(resolve(root, file));
  } catch {
    failures.push(`missing packaged file: ${file}`);
  }
}

if (failures.length > 0) {
  console.error(`SDK pack check failed:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}

console.log(
  `SDK pack check passed for ${pkg.name}@${pkg.version} (${requiredFiles.length} required files, ${exportTargets.length} export targets).`,
);
console.log('Next (manual, operator-approved): npm pack && npm publish --access public');
