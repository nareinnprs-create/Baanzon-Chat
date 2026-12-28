const { withMainActivity } = require('@expo/config-plugins');

const MARKER = 'baanzonShareTextToIntentData';

const KOTLIN_HELPER = [
  '',
  '  override fun onNewIntent(intent: Intent) {',
  `    ${MARKER}(intent)`,
  '    super.onNewIntent(intent)',
  '  }',
  '',
  '  /** Turns Android share-sheet text into the same baanzonchat://share link the PWA uses. */',
  `  private fun ${MARKER}(intent: Intent?) {`,
  '    if (intent == null) return',
  '    if (intent.action == Intent.ACTION_SEND && intent.type?.startsWith("text/") == true) {',
  '      val shared = intent.getStringExtra(Intent.EXTRA_TEXT)',
  '      if (!shared.isNullOrBlank()) {',
  '        val encoded = android.net.Uri.encode(shared)',
  '        intent.data = android.net.Uri.parse("baanzonchat://share?text=" + encoded)',
  '      }',
  '    }',
  '  }',
].join('\n');

/**
 * Adds ACTION_SEND text forwarding to the generated MainActivity. React Native's
 * Linking module already reads `intent.data` on launch and onNewIntent, so
 * rewriting the share intent into `baanzonchat://share?text=...` reuses the
 * existing deep-link path in App.tsx/src/links.ts without a new dependency.
 */
function applyShareTextPatches(contents) {
  if (contents.includes(MARKER)) {
    return contents;
  }
  let patched = contents;
  if (!/^import android\.content\.Intent$/m.test(patched)) {
    patched = patched.replace(/^(package .*\n)/m, '$1\nimport android.content.Intent\n');
  }
  const onCreateRe = /override fun onCreate\(savedInstanceState: Bundle\?\) \{/;
  if (onCreateRe.test(patched)) {
    patched = patched.replace(
      onCreateRe,
      `$&\n    ${MARKER}(intent)`,
    );
  } else {
    patched = patched.replace(
      /class MainActivity : ReactActivity\(\) \{/,
      `$&\n  override fun onCreate(savedInstanceState: Bundle?) {\n    ${MARKER}(intent)\n    super.onCreate(savedInstanceState)\n  }`,
    );
  }
  const lastBrace = patched.lastIndexOf('}');
  if (lastBrace === -1) {
    throw new Error('withAndroidShareText: MainActivity closing brace not found');
  }
  return `${patched.slice(0, lastBrace)}${KOTLIN_HELPER}\n${patched.slice(lastBrace)}`;
}

function withAndroidShareText(config) {
  return withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') {
      throw new Error('withAndroidShareText requires the Kotlin MainActivity template');
    }
    cfg.modResults.contents = applyShareTextPatches(cfg.modResults.contents);
    return cfg;
  });
}

module.exports = withAndroidShareText;
module.exports.applyShareTextPatches = applyShareTextPatches;
module.exports.MARKER = MARKER;
