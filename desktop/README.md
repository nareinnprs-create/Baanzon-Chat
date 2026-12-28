# Baanzon Chat Desktop

Tauri v2 desktop client for the live web app at `https://baanzonchat.opraiz.com`.
The remote URL is configured directly in `src-tauri/tauri.conf.json`
(`build.frontendDist` and `build.devUrl`); no frontend bundle is embedded.

## What the app does

| Area | Behaviour |
|---|---|
| Window | Single `main` window (1280x800, min 960x600). `dragDropEnabled: false`. Closing the window hides it to the tray; the app exits only through **Quit**. |
| Tray icon | Declared in `app.trayIcon` (`src-tauri/icons/32x32.png`, id `main`). Left click toggles the window; right click opens the tray menu: **Open Baanzon Chat**, **Hide to Tray**, **Check for Updates...**, **Quit Baanzon Chat**. |
| App menu | **File** (Hide to Tray, Quit), **Edit** (undo/redo/cut/copy/paste/select all), **View** (Reload, Toggle Fullscreen), **Help** (Open Baanzon Chat Website, Check for Updates..., About). |
| Single instance | `tauri-plugin-single-instance` (with the `deep-link` feature): a second launch focuses the running window and forwards its `baanzon://` argument to the deep-link handler. |
| Global shortcut | `CmdOrCtrl+Alt+B` toggles the main window. Registration failure is logged and does not stop the app. |
| Deep links | `baanzon://<path>` is mapped to `https://baanzonchat.opraiz.com/<path>` (see below). Handles first launch, a running instance, and second-instance launches on Windows/Linux; macOS uses `RunEvent::Opened`. |
| Navigation guard | In-window navigation is allowed only for the app origin and `about:blank`. Other `http(s)`, `mailto:` and `tel:` URLs open in the system default application via `tauri-plugin-opener`; every other scheme is denied. |
| Notifications | `tauri-plugin-notification`; used by the `notify` command and by **Check for Updates...** from the menu/tray. |
| File dialog | `tauri-plugin-dialog`; used by the `open_file_dialog` command. |
| Updater | `tauri-plugin-updater`; `check_for_updates` command and the menu entry report whether a newer version exists. The base config keeps an empty updater pubkey/endpoint list, so plain builds stay unsigned and report "Automatic updates are not configured in this build"; a real pubkey is injected from `TAURI_UPDATER_PUBKEY` at build time (see Updater below). |
| JS bridge | `src-tauri/src/bridge.js` is injected before page scripts run on the main frame and exposes `window.BaanzonDesktop`. |
| CSP | `app.security.csp` is an explicit restrictive policy (self + `https://baanzonchat.opraiz.com`, no `object-src`, `frame-ancestors 'none'`). It applies to bundled/local content; the remote page loaded in the WebView also relies on the server's own CSP/security headers. |

## `window.BaanzonDesktop` bridge

Available on the remote app origin (and defined as a frozen, non-writable property):

```js
window.BaanzonDesktop.isDesktop;                 // true
await window.BaanzonDesktop.notify("Title", "Body"); // native notification; title max 120 chars, body max 500
await window.BaanzonDesktop.openFileDialog({ multiple: false }); // -> string[] of selected paths ([] if cancelled)
await window.BaanzonDesktop.checkForUpdates();
// -> { available, currentVersion, version, body, date }
// rejects with "Automatic updates are not configured in this build" when no updater pubkey was injected at build time
```

The bridge calls three app commands registered in `src-tauri/src/main.rs`
(`notify`, `open_file_dialog`, `check_for_updates`). They are declared in
`src-tauri/build.rs` (`AppManifest::commands`) so Tauri generates
`allow-notify`, `allow-open-file-dialog` and `allow-check-for-updates`.
`src-tauri/capabilities/default.json` grants those three permissions plus
`opener:allow-open-url` and `opener:allow-default-urls` to the remote origin
`https://baanzonchat.opraiz.com/*` only (no local origin, no other plugins).

## Deep links

Scheme `baanzon` is declared under `plugins.deep-link.desktop.schemes`.
Mapping rules (`deep_link_to_app_url` in `src-tauri/src/main.rs`):

- `baanzon://chat` -> `https://baanzonchat.opraiz.com/chat`
- `baanzon://c/abc-123?model=x#top` -> `https://baanzonchat.opraiz.com/c/abc-123?model=x#top`
- `baanzon://` and `baanzon:///` -> `https://baanzonchat.opraiz.com/`
- `baanzon:///c/abc` -> `https://baanzonchat.opraiz.com/c/abc`

Rejected (ignored): other schemes, non-URLs, `baanzon:` without `//`,
credentials or ports in the authority, characters outside the RFC 3986 path
segment set, and percent-encoded dots/slashes/backslashes/NUL. The final URL
is re-parsed and must stay on the app origin.

On Windows and Linux `register_all()` runs at startup so unpacked/dev builds
also register the scheme under the current user (the NSIS installer registers
it for installed builds). On macOS the scheme is added to `Info.plist` by the
plugin at build time.

## Updater (env/config driven)

The base `tauri.conf.json` ships a valid-but-empty updater block
(`"updater": { "pubkey": "", "endpoints": [] }`) and
`bundle.createUpdaterArtifacts: false`, so the updater plugin still initialises
while `check_for_updates` refuses to run. `npm run build` first runs
`scripts/tauri-config.mjs`, which writes the gitignored
`src-tauri/tauri.release.conf.json` and passes it to `tauri build --config`:

- `TAURI_UPDATER_PUBKEY` unset (or still starting with `REPLACE_WITH`): override
  is `{}` -> unsigned build, no updater artifacts, and `check_for_updates`
  returns "Automatic updates are not configured in this build" without a
  network request.
- `TAURI_UPDATER_PUBKEY` set: override adds `plugins.updater.pubkey` and
  `endpoints` (default
  `https://baanzonchat.opraiz.com/desktop/updates/{{target}}/{{arch}}/{{current_version}}`,
  overridable with an https `TAURI_UPDATER_ENDPOINT`) and sets
  `createUpdaterArtifacts: true`.
- With updater artifacts enabled you must also provide
  `TAURI_SIGNING_PRIVATE_KEY` (and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` if set);
  `tauri build` fails clearly if it is missing.

Steps to ship updates:

1. Generate a signing key: `npx tauri signer generate -w ~/.tauri/baanzon.key`.
2. Set repository secrets/vars `TAURI_UPDATER_PUBKEY`, `TAURI_SIGNING_PRIVATE_KEY`
   (and optional password / `TAURI_UPDATER_ENDPOINT`) and run the manual
   `.github/workflows/desktop-release.yml` workflow with `updater=true`.
3. Host signed update artifacts and the static JSON manifest as documented in
   `updates/README.md` (template: `updates/manifest.example.json`). The base
   config does not ship a placeholder pubkey anymore, so an unsigned build can
   never accidentally trust a placeholder key.

Until the pubkey is supplied at build time, `check_for_updates` returns the
"not configured" error without making a network request, and the menu/tray
entry shows that message as a notification.

## Requirements

- Node.js 20+ and npm
- Rust 1.77.2+ with Cargo (`rustup` recommended)
- Platform build dependencies for Tauri v2:
  - Windows: WebView2 Runtime (included in Windows 10/11) and MSVC Build Tools
  - macOS: Xcode Command Line Tools
  - Linux: WebKitGTK 4.1, `libwebkit2gtk-4.1-dev`, `build-essential`, `curl`,
    `wget`, `file`, `libxdo-dev`, `libssl-dev`, `libayatana-appindicator3-dev`,
    `librsvg2-dev`

## Run / build

```bash
cd desktop
npm install
npm run dev          # cargo run + tauri dev (opens the live site)
npm run test:config  # asserts updater override generation
npm run build        # unsigned bundle; add TAURI_UPDATER_PUBKEY + signer key for updater artifacts
```

Useful direct commands:

```bash
npx tauri info
npx tauri build --debug --no-bundle   # compile without producing installers
npx tauri build                        # unsigned installers, no updater artifacts
cargo test --manifest-path src-tauri/Cargo.toml   # pure-function unit tests
```

On Windows, run Cargo from a shell initialised with
`vcvars64.bat` (or a Developer Command Prompt) so `cl.exe` finds `mspdbcore.dll`.
On low-memory machines, limit Cargo parallelism and disable debug info, e.g.
`CARGO_BUILD_JOBS=1 CARGO_PROFILE_DEV_DEBUG=0 cargo check` (set the same
variables as `$env:...` in PowerShell).

Expected outputs (paths relative to `desktop/`):

- Windows: `src-tauri/target/release/baanzon-chat.exe`,
  `src-tauri/target/release/bundle/nsis/*.exe`, `bundle/msi/*.msi`
- macOS: `src-tauri/target/release/bundle/dmg/*.dmg`, `bundle/macos/*.app`
- Linux: `src-tauri/target/release/bundle/deb/*.deb`,
  `bundle/appimage/*.AppImage`, `bundle/rpm/*.rpm`

## Signing / release (external credentials)

- `.github/workflows/desktop-release.yml` is manual `workflow_dispatch` only and
  builds on Windows, macOS and Linux; it uploads bundles as artifacts and does
  not publish them.
- Windows installers are unsigned unless configured under
  `bundle.windows.certificateThumbprint` / `signCommand` (or env vars).
- macOS needs an Apple Developer ID certificate and notarization; add an
  `icons/icon.icns` (for example via `npx tauri icon <1024px-png>`) before
  bundling on macOS.
- Linux packages are unsigned by default.
- Update artifacts are signed with the Tauri signer key (see Updater); nothing
  is signed or published until the operator supplies the signer secrets.

## Icons

Icons in `src-tauri/icons/` were derived from the existing web assets
(`client/public/assets/icon-512x512.png` and `favicon.ico`).
