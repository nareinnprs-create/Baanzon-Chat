// Builds the Chrome Web Store upload zip from the runtime files only.
// Uses the jszip already installed at the repository root (no new deps).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(ROOT, '..');
const require = createRequire(path.join(REPO_ROOT, 'package.json'));
const JSZip = require('jszip');

const RUNTIME = ['manifest.json', 'background.js', 'lib', 'content', 'popup', 'sidepanel', 'options', 'icons'];

function collect(entry) {
  const full = path.join(ROOT, entry);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing runtime file: ${entry}`);
  }
  if (fs.statSync(full).isFile()) {
    return [entry];
  }
  return fs
    .readdirSync(full)
    .sort()
    .flatMap((name) => collect(path.join(entry, name)));
}

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const files = RUNTIME.flatMap(collect).map((file) => file.split(path.sep).join('/'));

const zip = new JSZip();
for (const file of files) {
  zip.file(file, fs.readFileSync(path.join(ROOT, file)));
}

const outDir = path.join(ROOT, 'dist');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `baanzon-chat-extension-${manifest.version}.zip`);
const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 } });
fs.writeFileSync(outFile, buffer);

console.log(`Packaged ${files.length} files -> ${path.relative(ROOT, outFile)} (${(buffer.length / 1024).toFixed(1)} KB)`);
