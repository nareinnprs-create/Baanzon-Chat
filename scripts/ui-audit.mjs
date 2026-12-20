#!/usr/bin/env node
/**
 * UI system audit — scans a source tree (default: client/src/components) for
 * design-system drift and prints counts + top offending files.
 *
 * Categories:
 *   1. raw Tailwind palette utilities (bg-gray-500, text-red-600, ...)
 *   2. inline hex colors (#fff, #1a2b3c) in code or CSS
 *   3. icon imports: `lucide` (legacy) vs `lucide-react` (canonical), and files
 *      that mix both
 *   4. client state: `recoil` (legacy) vs `jotai` (canonical), and files that
 *      mix both
 *
 * Usage:
 *   node scripts/ui-audit.mjs [--root <dir>] [--top <n>] [--json] [--check] [--include-tests]
 *
 * Exit codes:
 *   0  report printed (default — never fails a pipeline on the migration baseline)
 *   1  --check: raw palette classes, inline hex colors, legacy `lucide` imports
 *      or files mixing lucide + lucide-react were found. Recoil/Jotai counts are
 *      reported but not gated (the Recoil -> Jotai migration is in progress).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');

function parseArgs(argv) {
  const opts = {
    root: path.join(repoRoot, 'client', 'src', 'components'),
    top: 10,
    json: false,
    check: false,
    includeTests: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') opts.json = true;
    else if (arg === '--check') opts.check = true;
    else if (arg === '--include-tests') opts.includeTests = true;
    else if (arg === '--root') opts.root = path.resolve(argv[++i] ?? '');
    else if (arg === '--top') opts.top = Math.max(1, Number.parseInt(argv[++i] ?? '10', 10) || 10);
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/ui-audit.mjs [--root <dir>] [--top <n>] [--json] [--check] [--include-tests]',
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return opts;
}

const SOURCE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.css']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', '.git']);

function walk(dir, includeTests, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      if (!includeTests && entry.name === '__tests__') continue;
      walk(full, includeTests, out);
    } else if (entry.isFile()) {
      if (!includeTests && /\.(spec|test)\.[cm]?[jt]sx?$/.test(entry.name)) continue;
      if (SOURCE_EXT.has(path.extname(entry.name))) out.push(full);
    }
  }
  return out;
}

/** Strip block comments and whole-line `//` comments so prose never counts as code. */
function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
}

const PALETTE =
  'gray|grey|red|green|blue|purple|amber|yellow|orange|pink|indigo|violet|teal|cyan|slate|zinc|neutral|stone|white|black';
const RAW_PALETTE_RE = new RegExp(
  `(?<![\\w-])(?:bg|text|border|ring|from|via|to|fill|stroke|outline|divide|accent|caret|decoration|shadow|placeholder|ring-offset)-(?:${PALETTE})(?:-(?:50|[1-9]00|950))?(?:\\/\\d+)?(?![\\w-])`,
  'g',
);

const HEX_RE = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![0-9a-fA-F])/g;

const LUCIDE_RE =
  /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](lucide(?:-react)?)(?:\/[^'"]*)?['"]/g;
const STATE_RE = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](recoil|jotai)(?:\/[^'"]*)?['"]/g;

function countMatches(text, re) {
  re.lastIndex = 0;
  let n = 0;
  while (re.exec(text)) n++;
  return n;
}

function scan(root, opts) {
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    console.error(`ui-audit: root not found: ${root}`);
    process.exit(2);
  }
  const files = walk(root, opts.includeTests).sort();
  const result = {
    root,
    filesScanned: files.length,
    rawPalette: { total: 0, files: 0, byFile: {} },
    inlineHex: { total: 0, files: 0, byFile: {} },
    lucide: {
      legacyFiles: 0,
      reactFiles: 0,
      mixedFiles: 0,
      legacyOccurrences: 0,
      reactOccurrences: 0,
      legacyByFile: {},
      mixedByFile: {},
    },
    state: {
      recoilFiles: 0,
      jotaiFiles: 0,
      mixedFiles: 0,
      recoilOccurrences: 0,
      jotaiOccurrences: 0,
      recoilByFile: {},
      mixedByFile: {},
    },
  };

  for (const file of files) {
    const rel = path.relative(repoRoot, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const text = stripComments(raw);
    const isCss = file.endsWith('.css');

    const palette = isCss ? 0 : countMatches(text, RAW_PALETTE_RE);
    if (palette > 0) {
      result.rawPalette.total += palette;
      result.rawPalette.files += 1;
      result.rawPalette.byFile[rel] = palette;
    }

    // Skip HTML entities (`&#123;`) and identifier-like prefixes (`foo#abc`).
    let hex = 0;
    HEX_RE.lastIndex = 0;
    let match;
    while ((match = HEX_RE.exec(text))) {
      const before = match.index > 0 ? text[match.index - 1] : '';
      if (before === '&' || /[\w]/.test(before)) continue;
      hex++;
    }
    if (hex > 0) {
      result.inlineHex.total += hex;
      result.inlineHex.files += 1;
      result.inlineHex.byFile[rel] = hex;
    }

    let legacyLucide = 0;
    let reactLucide = 0;
    LUCIDE_RE.lastIndex = 0;
    while ((match = LUCIDE_RE.exec(text))) {
      if (match[1] === 'lucide') legacyLucide++;
      else reactLucide++;
    }
    if (legacyLucide > 0) {
      result.lucide.legacyOccurrences += legacyLucide;
      result.lucide.legacyFiles += 1;
      result.lucide.legacyByFile[rel] = legacyLucide;
    }
    if (reactLucide > 0) {
      result.lucide.reactOccurrences += reactLucide;
      result.lucide.reactFiles += 1;
    }
    if (legacyLucide > 0 && reactLucide > 0) {
      result.lucide.mixedFiles += 1;
      result.lucide.mixedByFile[rel] = legacyLucide + reactLucide;
    }

    let recoil = 0;
    let jotai = 0;
    STATE_RE.lastIndex = 0;
    while ((match = STATE_RE.exec(text))) {
      if (match[1] === 'recoil') recoil++;
      else jotai++;
    }
    if (recoil > 0) {
      result.state.recoilOccurrences += recoil;
      result.state.recoilFiles += 1;
      result.state.recoilByFile[rel] = recoil;
    }
    if (jotai > 0) {
      result.state.jotaiOccurrences += jotai;
      result.state.jotaiFiles += 1;
    }
    if (recoil > 0 && jotai > 0) {
      result.state.mixedFiles += 1;
      result.state.mixedByFile[rel] = recoil + jotai;
    }
  }

  return result;
}

function topEntries(byFile, n) {
  return Object.entries(byFile)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n);
}

function printReport(result, opts) {
  const top = opts.top;
  const line = (label, value) => `${label.padEnd(30)} ${value}`;
  const printTop = (title, byFile) => {
    const entries = topEntries(byFile, top);
    if (entries.length === 0) return;
    console.log(`  ${title}`);
    for (const [file, count] of entries) {
      console.log(`    ${String(count).padStart(5)}  ${file}`);
    }
  };

  console.log(
    `UI audit — ${path.relative(repoRoot, result.root).replace(/\\/g, '/') || result.root}`,
  );
  console.log(
    `Files scanned: ${result.filesScanned}${opts.includeTests ? '' : ' (tests excluded)'}`,
  );
  console.log('');

  console.log(
    line(
      'Raw Tailwind palette classes',
      `${result.rawPalette.total} in ${result.rawPalette.files} files`,
    ),
  );
  printTop(`top ${top} files:`, result.rawPalette.byFile);
  console.log('');

  console.log(
    line('Inline hex colors', `${result.inlineHex.total} in ${result.inlineHex.files} files`),
  );
  printTop(`top ${top} files:`, result.inlineHex.byFile);
  console.log('');

  console.log(line('Icon imports', ''));
  console.log(
    `  lucide (legacy):    ${result.lucide.legacyOccurrences} imports in ${result.lucide.legacyFiles} files`,
  );
  console.log(
    `  lucide-react:       ${result.lucide.reactOccurrences} imports in ${result.lucide.reactFiles} files`,
  );
  console.log(`  files mixing both:  ${result.lucide.mixedFiles}`);
  printTop('legacy lucide — top files:', result.lucide.legacyByFile);
  printTop('mixed lucide — top files:', result.lucide.mixedByFile);
  console.log('');

  console.log(line('Client state', ''));
  console.log(
    `  recoil:             ${result.state.recoilOccurrences} imports in ${result.state.recoilFiles} files`,
  );
  console.log(
    `  jotai:              ${result.state.jotaiOccurrences} imports in ${result.state.jotaiFiles} files`,
  );
  console.log(`  files mixing both:  ${result.state.mixedFiles}`);
  printTop('recoil — top files:', result.state.recoilByFile);
  printTop('mixed state — top files:', result.state.mixedByFile);
}

const opts = parseArgs(process.argv.slice(2));
const result = scan(opts.root, opts);

if (opts.json) {
  console.log(JSON.stringify(result, null, 2));
} else {
  printReport(result, opts);
}

if (opts.check) {
  const failures = [];
  if (result.rawPalette.total > 0) failures.push(`raw palette classes: ${result.rawPalette.total}`);
  if (result.inlineHex.total > 0) failures.push(`inline hex colors: ${result.inlineHex.total}`);
  if (result.lucide.legacyFiles > 0)
    failures.push(`legacy lucide imports: ${result.lucide.legacyFiles} files`);
  if (result.lucide.mixedFiles > 0)
    failures.push(`mixed lucide imports: ${result.lucide.mixedFiles} files`);
  if (failures.length > 0) {
    console.error(`\nui-audit --check failed: ${failures.join('; ')}`);
    process.exit(1);
  }
}
