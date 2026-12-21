# Baanzon Chat browser extension (Manifest V3)

Side-panel and popup chat client for Baanzon Chat. It talks to your Baanzon
server's OpenAI-compatible agent API (`/api/agents/v1/models` and
`/api/agents/v1/chat/completions`) using an agent API key, and can attach the
current page's title, URL, description, selected text and a screenshot as
context.

## Features

- Popup (`action`) and side panel (`sidePanel`) sharing one chat UI.
- Context menu actions: **Ask Baanzon about selection**, **Summarize this page
  with Baanzon**, **Open Baanzon side panel**.
- Quick prompts: Summarize page, Key takeaways, Explain selection, Ask this page.
- Attach page context and/or a visible-tab screenshot (`tabs.captureVisibleTab`).
- Options page for server URL, agent API key and default agent, with a
  connection test.
- Keyboard shortcuts: `Ctrl+Shift+B` / `Cmd+Shift+B` opens the popup,
  `Alt+Shift+B` / `Option+Shift+B` opens the side panel.

## Auth and API

- Credential: a Baanzon **agent API key** (create one via `POST /api/api-keys`
  on your server; the account needs the Remote Agents permission). The key is
  stored in `chrome.storage.local` and sent as `Authorization: Bearer <key>`.
- The web app's login token lives in memory (refreshed from an httpOnly cookie),
  so the extension cannot read it from the page. Use an agent API key.
- All requests are made from the background service worker. Extension pages
  message the worker, so requests are governed by the extension's host
  permissions rather than page CORS. If you prefer direct page requests, add the
  extension origin (`chrome-extension://<id>`) to `BAANZON_CORS_ALLOWLIST` on the
  server instead.
- Agent listing requires at least one agent shared with the key's owner with
  Remote Agent access. Without one, the options page reports that no agents are
  available.
- Chat currently uses non-streaming requests (`stream: false`); the worker still
  speaks the delta/done/error port protocol so streaming can be enabled later.

## Permissions

- `storage` — settings and pending context-menu prompts (`storage.session`).
- `activeTab`, `scripting` — read the active page and inject the content script
  when a tab predates the extension.
- `contextMenus` — selection/page/action menu items.
- `sidePanel` — side panel chat.
- `host_permissions: http://*/*, https://*/*` — the configured server URL is
  user-defined, the content script runs on web pages, and screenshots need the
  active tab.

## Load unpacked (development)

1. Open `chrome://extensions` (or `edge://extensions`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this `browser-extension/` directory.
4. Open the extension's **Settings** (or right-click the toolbar icon →
   Options), enter the server URL (default `https://baanzonchat.opraiz.com`),
   paste the agent API key, click **Test connection**, pick a default agent and
   save.
5. Pin the toolbar icon, open any web page, and click it (or select text →
   right-click → *Ask Baanzon about selection*).

Notes:
- Chrome/Edge 116+ is required for `chrome.sidePanel.open()`.
- Restricted pages (`chrome://`, the Chrome Web Store, PDF viewer) cannot be
  scripted; page context falls back to the tab title/URL, and screenshots are
  refused there.
- `Ctrl+Shift+B` may conflict with Chrome's bookmarks-bar shortcut; remap it at
  `chrome://extensions/shortcuts`.

## Package for the Chrome Web Store

```bash
node scripts/package-extension.mjs
```

Output: `dist/baanzon-chat-extension-<version>.zip` containing only runtime
files (`manifest.json`, `background.js`, `lib/`, `content/`, `popup/`,
`sidepanel/`, `options/`, `icons/`). Upload that zip in the Chrome Web Store
developer dashboard (one-time $5 registration, listing assets, privacy
practices disclosure for `activeTab`/page content, review).

## Tests

```bash
node --test tests/*.test.mjs
```

Covers manifest validity/permissions/file references/icons, server URL
normalization and allowlist, context sanitization and prompt building, SSE
parsing and response extraction, content-script message handling (via `vm`),
and the API client against fake `fetch`.

## Files

- `manifest.json` — MV3 manifest.
- `background.js` — service worker: menus, context/screenshot capture, API
  calls, port-based chat protocol.
- `lib/config.js` — server URL normalization/allowlist, storage keys.
- `lib/protocol.js` — message types, quick prompts, context formatting, SSE
  parser, response parsing.
- `lib/client.js` — `listModels` and `streamChatCompletion`.
- `lib/chat.js`, `lib/chat.css` — shared chat UI.
- `content/content.js` — page context reader and message responder.
- `popup/`, `sidepanel/`, `options/` — extension pages.
- `icons/` — 16/32/48/128 PNG icons derived from the web app icons.
- `scripts/package-extension.mjs` — zip packager.
- `tests/` — Node test-runner suites.

## Integration notes / limits

- Chat is single-turn history kept in the page (cleared on close) plus the
  current page context; it does not create Baanzon conversations in the web app.
- The API key is visible to anyone with access to this Chrome profile; treat it
  like a password and revoke it in Baanzon if leaked.
- Store submission, listing screenshots and review are external steps.
