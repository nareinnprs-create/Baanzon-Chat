# Desktop update manifest hosting

The updater endpoint defaults to:

```
https://baanzonchat.opraiz.com/desktop/updates/{{target}}/{{arch}}/{{current_version}}
```

`{{target}}`, `{{arch}}` and `{{current_version}}` are substituted by the Tauri
updater at request time (for example `windows/x86_64/1.0.0`). The operator hosts
this path as static JSON on the web/CDN origin (or via a reverse-proxy rule);
nothing is generated or uploaded automatically from this repo.

## Static layout

```
desktop/updates/<target>/<arch>/<current_version>   # e.g. desktop/updates/windows/x86_64/1.0.0
```

Serve the file with `Content-Type: application/json`, no auth, short cache TTL
(60 s). Its body follows the Tauri v2 static-JSON format:

```json
{
  "version": "1.1.0",
  "notes": "What changed in this release",
  "pub_date": "2026-12-28T00:00:00Z",
  "platforms": {
    "windows-x86_64": {
      "signature": "<contents of the .exe.sig file>",
      "url": "https://baanzonchat.opraiz.com/desktop/releases/Baanzon.Chat_1.1.0_x64-setup.exe"
    },
    "darwin-aarch64": {
      "signature": "<contents of the .app.tar.gz.sig file>",
      "url": "https://baanzonchat.opraiz.com/desktop/releases/Baanzon.Chat_1.1.0_aarch64.app.tar.gz"
    },
    "linux-x86_64": {
      "signature": "<contents of the .AppImage.tar.gz.sig file>",
      "url": "https://baanzonchat.opraiz.com/desktop/releases/Baanzon.Chat_1.1.0_amd64.AppImage.tar.gz"
    }
  }
}
```

A copy of the shape lives in `manifest.example.json`. Replace the version,
signature and URL values with the artifacts produced by
`.github/workflows/desktop-release.yml` (signed updater bundles require
`TAURI_SIGNING_PRIVATE_KEY` and `TAURI_UPDATER_PUBKEY`).

## Release steps

1. Run the manual **Desktop release** workflow with `TAURI_UPDATER_PUBKEY`
   (repository variable/secret) and `TAURI_SIGNING_PRIVATE_KEY` configured.
2. Publish the updater artifacts (`.exe`, `.msi`, `.app.tar.gz`, `.AppImage.tar.gz`)
   under `https://baanzonchat.opraiz.com/desktop/releases/`.
3. For every currently shipped version, publish the manifest JSON at
   `desktop/updates/<target>/<arch>/<current_version>` on the web host pointing
   at the new version. Old clients ask with their own `current_version` in the
   path, so one file per shipped version is needed.
