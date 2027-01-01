# Translation & fallback status (D12 audit + promotion, 2026-12-26)

Snapshot of the 22-language/58-locale bundle and the Chat-First / Offline
fallback strings. The 44 audit keys and 5 digest keys were promoted to every
locale with **English fallback values**; non-English translations still need
human review.

## Locale inventory

- Locale bundles: **58** (`client/src/locales/<lang>/translation.json`).
- Keys per bundle: **6,200** at the 2027-01-02 reconciliation snapshot - all 58
  locales have the same key count as `client/src/locales/en/translation.json`
  (6,200; key-parity scan across all 58 bundles, 0 missing vs `en`; the 6,160
  figure was the 2026-12-28 snapshot and is superseded).
- Existing locale keys are flat `com_ui_*` strings in each
  `translation.json`; existing translations and key order were preserved.

Verify parity and referenced keys:

```bash
node scripts/promote-missing-i18n-keys.mjs --check
```

## Promotion (D12)

Script: `scripts/promote-missing-i18n-keys.mjs`.

- Default mode reads `en/translation.json` (after ensuring the 44 `PROMOTED_KEYS`
  from the audit are present with their exact English fallback text), then
  appends any key present in `en` but missing from each locale bundle using the
  English value as fallback. Existing keys are never overwritten and file line
  endings are preserved.
- 44 audit keys were added to `en` and appended to all 57 non-English locales.
- 5 keys that were already in `en` but missing from all 57 non-English locales
  (`com_ui_notification_digest_preview`, `com_ui_notification_digest_preview_loading`,
  `com_ui_notification_digest_preview_error`, `com_ui_notification_digest_preview_empty`,
  `com_ui_notification_digest_due`) were also propagated.
- 10 keys added to `en` by concurrent Data Lab work after the initial promotion
  (`com_ui_data_lab_*` export/share strings) were propagated on a second run, so
  each non-English locale gained **59 keys** in total (5,230 -> 5,289).
- **Translation status:** all 59 propagated values in non-English locales are
  English fallback strings. They are present (so `localize` no longer returns
  the raw key) but are **not translated**; human/LLM translation review is
  pending. Later feature waves added further strings (key parity now 6,200 per
  bundle across all 58 locales at the 2027-01-02 snapshot), but newly added keys
  without a reviewed translation remain English fallbacks. `--check` verifies
  key parity and that
  all literal `com_ui_*` keys referenced by ChatFirst/Offline exist in `en`,
  not translation quality.

### Fallback key audit (ChatFirst + Offline)

Components call `localizeOrFallback(localize, key, fallback)` from
`client/src/components/ChatFirst/utils.tsx`. When `key` is absent from the
locale bundle, `localize(key)` returns the key itself and the component renders
the hard-coded English `fallback`.

Scope scanned: non-test `.ts`/`.tsx` files under
`client/src/components/ChatFirst/**` and `client/src/components/Offline/**`.

| Area                                 | Unique `com_ui_*` keys referenced | Missing from `en` before promotion |
| ------------------------------------ | --------------------------------: | ---------------------------------: |
| `client/src/components/ChatFirst/**` |                                57 |                                 15 |
| `client/src/components/Offline/**`   |                                32 |                                 29 |
| Combined (deduplicated)              |                            **89** |                             **44** |

The audit counts only literal `com_ui_*` references in non-test component
source; keys built at runtime (e.g. `com_ui_tools_hub_category_${category}`) are
covered by the literal `com_ui_tools_hub_category_*` entries where present.

### Promoted audit keys (44) — now present everywhere with English fallback

**ChatFirst (15):**

```
com_ui_chat_activity
com_ui_chat_activity_desc
com_ui_chat_activity_empty
com_ui_chat_activity_empty_desc
com_ui_duration
com_ui_ok
com_ui_role_onboarding_desc
com_ui_role_onboarding_title
com_ui_slash_commands
com_ui_status
com_ui_time
com_ui_tool
com_ui_tools_hub_category_india
com_ui_turn_into_template
com_ui_view_activity
```

**Offline (29):**

```
com_ui_clear_cache
com_ui_clear_failed
com_ui_enable_low_data
com_ui_install_app
com_ui_install_app_body
com_ui_low_data_mode
com_ui_low_data_mode_description
com_ui_low_data_savedata_note
com_ui_offline_banner_body
com_ui_offline_banner_failed
com_ui_offline_banner_queued
com_ui_offline_banner_slow
com_ui_offline_banner_syncing
com_ui_offline_cache
com_ui_offline_cache_cleared
com_ui_offline_cache_empty
com_ui_offline_cache_stale
com_ui_offline_settings
com_ui_offline_settings_cleared
com_ui_offline_settings_queue
com_ui_offline_settings_sync_failed
com_ui_offline_settings_synced
com_ui_offline_settings_title
com_ui_online
com_ui_save_data
com_ui_scan_document
com_ui_share_target
com_ui_share_use_in_chat
com_ui_sync_now
```

Offline keys already present in `en` (3): `com_ui_dismiss`, `com_ui_offline`,
`com_ui_retry`. ChatFirst keys already present in `en`: 42 (e.g.
`com_ui_approve`, `com_ui_reject`, `com_ui_tools`, `com_ui_tools_hub_*`
category/status keys, `com_ui_turn_into*` except `_template`).

## Extract new keys command (run before release)

Run from the repo root; prints referenced keys missing from `en` and exits
non-zero when any are found:

```bash
node -e "
const fs=require('fs'),path=require('path');
const en=JSON.parse(fs.readFileSync('client/src/locales/en/translation.json','utf8'));
const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):[path.join(d,e.name)]);
const keys=new Set();
for(const root of ['client/src/components/ChatFirst','client/src/components/Offline']){
  for(const f of walk(root).filter(f=>/\.tsx?$/.test(f)&&!f.includes('__tests__'))){
    const s=fs.readFileSync(f,'utf8');
    for(const m of s.matchAll(/['\"](com_ui_[a-z0-9_]+)['\"]/g)) keys.add(m[1]);
  }
}
const missing=[...keys].filter(k=>!(k in en)).sort();
console.log('referenced',keys.size,'missing',missing.length);
if(missing.length){console.log(missing.join('\n'));process.exit(1);}
"
```

Remaining checklist:

1. Send the 59 promoted keys (44 audit + 5 digest + 10 data-lab) through the
   translation pipeline (`scripts/i18n-fill.mjs`) and replace the English
   fallback values in the 57 non-English locales with reviewed translations.
2. Re-run `node scripts/promote-missing-i18n-keys.mjs --check` after any locale
   edit; every locale must stay at the same key set as `en`.
3. Spot-check the Offline banner/settings and ChatFirst role onboarding,
   activity, and template-result cards in a non-English locale once translated.

## Notes / limitations

- Promoted non-English values are English strings, so non-English UI still
  shows English for these 59 keys until translated.
- Re-run `node scripts/promote-missing-i18n-keys.mjs` after any new `en` key is
  added; it is idempotent and never overwrites existing translations.
- `localizeOrFallback` treats a value equal to the key as missing; a locale
  that intentionally translates a string to its key name would fall back.
- Server-side `ChatFirstActionResult` summaries/titles (in
  `packages/api/src/chatFirst/actions/*`) are English-only and are not part of
  the locale JSON audit.
- Dynamic keys such as `com_ui_tools_hub_category_${category}` rely on every
  category having a literal entry; verify when adding new categories.

## Deterministic translation workflow (D12 follow-up, 2026-12-26)

Script: `scripts/translate-promoted-keys.mjs` (default key list
`scripts/i18n-promoted-keys.json`, 1,503 promoted keys).

- `plan` / `--check`: offline, deterministic list/count of keys whose value is
  missing, empty or still equal to the English value in each locale bundle.
  `--check` fails if any key in the keys file is absent from `en`.
- `translate --out <file> [--locales de,fr] [--model ...] [--apply]`: requires
  `OPRAIZ_BASEURL` and `OPRAIZ_API_KEY` (fails fast with `NOT_CONFIGURED`
  otherwise). Calls the gateway chat completions endpoint with `temperature: 0`
  and sorted keys, validates every key and `{{placeholder}}`/`%s`/`%d` token,
  and writes resumable JSON to `--out`. Not run live in this wave.
- `apply --fill <file> [--dry-run]`: merges a translate result into locale
  bundles preserving key order/EOL. Only missing/empty/English-fallback values
  are replaced; existing translations are never overwritten and `en` is not
  modified.
- `scripts/i18n-fill.mjs` and `scripts/promote-missing-i18n-keys.mjs` remain
  unchanged; non-English values are still English fallbacks until the gateway
  run + `apply` + external human review happen.
- Tests: `node --test scripts/translate-promoted-keys.test.mjs` (offline mocks).

## Reconciliation 2027-01-02

Verified against the working tree (`b1`, HEAD `27003addf`) during the 100% completion docs pass.

- **Shipped (at first 2027-01-02 snapshot):** 58 locale bundles at **6,200 keys each**, 0 keys missing versus `en`. The earlier 6,160 figure was stale. Later in the same session, concurrent UI/i18n work added client keys (admin/India/enterprise/coding-agent) not yet present in `en`; `node scripts/promote-missing-i18n-keys.mjs --check` then reported missing referenced keys. Re-run the sync/check after that work lands; key counts are not final at this writing.
- **Shipped:** notification digest copy is localized for 18 locales in `packages/api/src/notifications/digest.ts` (unknown locales fall back to English).
- **Still English-only:** server-side `ChatFirstActionResult` summaries/titles in `packages/api/src/chatFirst/actions/*`.
- **Still external:** human native translation review/quality (key parity does not imply reviewed translations; newly added keys may remain English fallbacks), and the live gateway run for `scripts/translate-promoted-keys.mjs`.
