# Baanzon Chat Desktop

Minimal Tauri v2 wrapper that opens the live web app at
`https://baanzonchat.opraiz.com` in a native window.

- Remote URL is configured directly in `src-tauri/tauri.conf.json`
  (`build.frontendDist` and `build.devUrl`); no frontend bundle is embedded.
- `tauri-plugin-opener` is registered in `src-tauri/src/main.rs`.
- `src-tauri/capabilities/default.json` grants only the remote app origin
  permission to open `http(s)`, `mailto` and `tel` links in the system browser
  (used by the plugin for `target="_blank"` and Ctrl/Shift-click links).
  In-place navigations remain inside the window.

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
npm run dev      # cargo run + tauri dev (opens the live site)
npm run build    # release binary + platform installer/bundle
```

Useful direct commands:

```bash
npx tauri info
npx tauri build --debug --no-bundle   # compile without producing installers
npx tauri build                        # platform installers
```

On low-memory machines, limit Cargo parallelism and disable debug info, e.g.
`CARGO_BUILD_JOBS=1 CARGO_PROFILE_DEV_DEBUG=0 npm run build` (set the same
variables as `$env:...` in PowerShell).

Expected outputs (paths relative to `desktop/`):

- Windows: `src-tauri/target/release/baanzon-chat.exe`,
  `src-tauri/target/release/bundle/nsis/*.exe`, `bundle/msi/*.msi`
- macOS: `src-tauri/target/release/bundle/dmg/*.dmg`, `bundle/macos/*.app`
- Linux: `src-tauri/target/release/bundle/deb/*.deb`,
  `bundle/appimage/*.AppImage`, `bundle/rpm/*.rpm`

## Signing / release (not configured)

- Windows installers are unsigned unless configured under
  `bundle.windows.certificateThumbprint` / `signCommand` (or env vars).
- macOS needs an Apple Developer ID certificate and notarization; add an
  `icons/icon.icns` (for example via `npx tauri icon <1024px-png>`) before
  bundling on macOS.
- Linux packages are unsigned by default.
- The app loads production web content, so desktop features are whatever the
  live site provides; there is no offline cache or native API bridge beyond
  the opener permission above.

## Icons

Icons in `src-tauri/icons/` were derived from the existing web assets
(`client/public/assets/icon-512x512.png` and `favicon.ico`).
