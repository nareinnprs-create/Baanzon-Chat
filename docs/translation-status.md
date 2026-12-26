# Translation & fallback status (D12 audit, 2026-12-26)

Snapshot of the 22-language/58-locale bundle and the Chat-First / Offline
fallback strings. **No locale files were edited in this slice.**

## Locale inventory

- Locale bundles: **58** (`client/src/locales/<lang>/translation.json`).
- Keys per bundle: **5,230** — every locale has the same key count as
  `client/src/locales/en/translation.json` (5,230); no locale is missing keys
  relative to `en` at this snapshot.
- Existing locale keys are flat `com_ui_*` strings in each
  `translation.json`.

Verify the counts:

```bash
node -e "const fs=require('fs'),p=require('path');const d='client/src/locales';const l=fs.readdirSync(d).filter(x=>fs.existsSync(p.join(d,x,'translation.json')));const c=l.map(x=>[x,Object.keys(JSON.parse(fs.readFileSync(p.join(d,x,'translation.json'),'utf8'))).length]);console.log('locales',l.length,'min',Math.min(...c.map(x=>x[1])),'max',Math.max(...c.map(x=>x[1])));"
```

## Fallback key audit (ChatFirst + Offline)

Components call `localizeOrFallback(localize, key, fallback)` from
`client/src/components/ChatFirst/utils.tsx`. When `key` is absent from the
locale bundle, `localize(key)` returns the key itself and the component renders
the hard-coded English `fallback`. That keeps English working, but all other
locales silently fall back to English.

Scope scanned: non-test `.ts`/`.tsx` files under
`client/src/components/ChatFirst/**` and `client/src/components/Offline/**`
(including the new `Offline/offlineCache.ts` utility, which has no UI strings).

| Area | Unique `com_ui_*` keys referenced | Missing from `en` (and all 58 locales) |
| --- | ---: | ---: |
| `client/src/components/ChatFirst/**` | 57 | 15 |
| `client/src/components/Offline/**` | 32 | 29 |
| Combined (deduplicated) | **89** | **44** |

The 76/44 split differs from the earlier estimate because the audit counts only
literal `com_ui_*` references in non-test component source; keys built at
runtime (e.g. `com_ui_tools_hub_category_${category}`) are covered by the
literal `com_ui_tools_hub_category_*` entries where present.

### Missing keys (44) — present only as English fallbacks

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

This slice adds no new UI copy keys: `clearOfflineData()` is a utility, and the
new `/clear-cache` result reuses existing server-side strings.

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

Checklist to close the gap:

1. Add the 44 keys to `client/src/locales/en/translation.json` with the exact
   English fallback text from the components (parent/translation owner).
2. Run the existing translation pipeline for all 58 locales; do not hand-edit
   58 JSON files. Re-run the locale inventory command and require every locale
   to stay at the same key count as `en`.
3. Re-run the extraction command; expect `missing 0` (exit code 0).
4. Spot-check the Offline banner/settings and ChatFirst role onboarding,
   activity, and template-result cards in a non-English locale.
5. Optional follow-up: add a static test under `client/src/components/ChatFirst/__tests__`
   that runs the same scan and asserts `missing.length === 0`. It was not added
   in this slice because the parent may batch-promote keys separately and the
   test would fail until `en` is updated.

## Notes / limitations

- `localizeOrFallback` treats a value equal to the key as missing; a locale
  that intentionally translates a string to its key name would fall back.
- Server-side `ChatFirstActionResult` summaries/titles (in
  `packages/api/src/chatFirst/actions/*`) are English-only and are not part of
  the locale JSON audit.
- Dynamic keys such as `com_ui_tools_hub_category_${category}` rely on every
  category having a literal entry; verify when adding new categories.
