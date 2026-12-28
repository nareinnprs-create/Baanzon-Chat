#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use tauri::{
    menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconEvent},
    AppHandle, Manager, Runtime, Url, WebviewWindow, WindowEvent,
};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_updater::UpdaterExt;

const APP_ORIGIN: &str = "https://baanzonchat.opraiz.com";
const APP_HOST: &str = "baanzonchat.opraiz.com";
const DEEP_LINK_SCHEME: &str = "baanzon";
const MAIN_WINDOW: &str = "main";
const TRAY_ID: &str = "main";
const TOGGLE_SHORTCUT: &str = "CmdOrCtrl+Alt+B";
const UPDATER_PUBKEY_PLACEHOLDER_PREFIX: &str = "REPLACE_WITH";

// ---------------------------------------------------------------------------
// Pure logic (unit-tested below)
// ---------------------------------------------------------------------------

/// Maps `baanzon://<path>[?query][#fragment]` to the live app URL.
/// Returns `None` for anything that is not a safe same-origin app URL.
fn deep_link_to_app_url(raw: &str) -> Option<String> {
    let url = Url::parse(raw.trim()).ok()?;
    if url.scheme() != DEEP_LINK_SCHEME || url.cannot_be_a_base() {
        return None;
    }
    if !url.username().is_empty() || url.password().is_some() || url.port().is_some() {
        return None;
    }

    let mut segments: Vec<&str> = Vec::new();
    if let Some(host) = url.host_str().filter(|host| !host.is_empty()) {
        segments.push(host);
    }
    // `path_segments()` returns `None` for an empty path (e.g. `baanzon://chat`), so split manually.
    for segment in url.path().trim_start_matches('/').split('/') {
        if !segment.is_empty() {
            segments.push(segment);
        }
    }
    if segments.iter().any(|segment| !is_safe_path_segment(segment)) {
        return None;
    }

    let mut target = String::from(APP_ORIGIN);
    target.push('/');
    target.push_str(&segments.join("/"));
    if let Some(query) = url.query() {
        target.push('?');
        target.push_str(query);
    }
    if let Some(fragment) = url.fragment() {
        target.push('#');
        target.push_str(fragment);
    }

    // Last line of defence: the assembled URL must still be on the app origin.
    let parsed = Url::parse(&target).ok()?;
    let app_origin = Url::parse(APP_ORIGIN).ok()?.origin();
    if parsed.origin() != app_origin {
        return None;
    }
    Some(parsed.to_string())
}

fn is_safe_path_segment(segment: &str) -> bool {
    if segment.is_empty() || segment == "." || segment == ".." {
        return false;
    }
    let allowed = |b: u8| {
        b.is_ascii_alphanumeric()
            || matches!(
                b,
                b'-' | b'_' | b'.' | b'~' | b'!' | b'$' | b'&' | b'\'' | b'(' | b')' | b'*' | b'+' | b',' | b';' | b'=' | b':' | b'@' | b'%'
            )
    };
    if !segment.bytes().all(allowed) {
        return false;
    }
    // Reject percent-encoded dots, slashes, backslashes and NULs that a downstream
    // decoder could turn into traversal.
    let lower = segment.to_ascii_lowercase();
    !["%2e", "%2f", "%5c", "%00"]
        .iter()
        .any(|bad| lower.contains(bad))
}

#[derive(Debug, PartialEq, Eq)]
enum NavDecision {
    Allow,
    OpenExternal,
    Deny,
}

/// In-window navigation is limited to the app origin and `about:blank`.
/// `http(s)`, `mailto:` and `tel:` links leave the app through the system opener.
fn navigation_decision(url: &Url) -> NavDecision {
    if url.as_str() == "about:blank" {
        return NavDecision::Allow;
    }
    match url.scheme() {
        "https" if is_app_origin(url) => NavDecision::Allow,
        "https" | "http" | "mailto" | "tel" => NavDecision::OpenExternal,
        _ => NavDecision::Deny,
    }
}

fn is_app_origin(url: &Url) -> bool {
    url.scheme() == "https"
        && url.host_str() == Some(APP_HOST)
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
}

fn truncate_chars(value: &str, max_chars: usize) -> String {
    value.chars().take(max_chars).collect()
}

// ---------------------------------------------------------------------------
// Window, tray and menu
// ---------------------------------------------------------------------------

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN_WINDOW)
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn hide_main_window(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let _ = window.hide();
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(window) = main_window(app) {
        let visible = window.is_visible().unwrap_or(false);
        let minimized = window.is_minimized().unwrap_or(false);
        if visible && !minimized {
            let _ = window.hide();
        } else {
            show_main_window(app);
        }
    }
}

fn toggle_shortcut() -> Shortcut {
    TOGGLE_SHORTCUT
        .parse()
        .expect("TOGGLE_SHORTCUT is a valid accelerator")
}

fn build_app_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let hide = MenuItem::with_id(app, "hide", "Hide to Tray", true, None::<&str>)?;
    let file_sep = PredefinedMenuItem::separator(app)?;
    let quit = PredefinedMenuItem::quit(app, None)?;
    let file = Submenu::with_items(app, "File", true, &[&hide, &file_sep, &quit])?;

    let undo = PredefinedMenuItem::undo(app, None)?;
    let redo = PredefinedMenuItem::redo(app, None)?;
    let edit_sep = PredefinedMenuItem::separator(app)?;
    let cut = PredefinedMenuItem::cut(app, None)?;
    let copy = PredefinedMenuItem::copy(app, None)?;
    let paste = PredefinedMenuItem::paste(app, None)?;
    let select_all = PredefinedMenuItem::select_all(app, None)?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[&undo, &redo, &edit_sep, &cut, &copy, &paste, &select_all],
    )?;

    let reload = MenuItem::with_id(app, "reload", "Reload", true, None::<&str>)?;
    let fullscreen = PredefinedMenuItem::fullscreen(app, None)?;
    let view = Submenu::with_items(app, "View", true, &[&reload, &fullscreen])?;

    let website = MenuItem::with_id(
        app,
        "open_website",
        "Open Baanzon Chat Website",
        true,
        None::<&str>,
    )?;
    let updates = MenuItem::with_id(app, "check_updates", "Check for Updates...", true, None::<&str>)?;
    let about = PredefinedMenuItem::about(
        app,
        Some("About Baanzon Chat"),
        Some(AboutMetadata {
            name: Some("Baanzon Chat".into()),
            version: Some(app.package_info().version.to_string()),
            ..Default::default()
        }),
    )?;
    let help = Submenu::with_items(app, "Help", true, &[&website, &updates, &about])?;

    Menu::with_items(app, &[&file, &edit, &view, &help])
}

fn build_tray_menu<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let open = MenuItem::with_id(app, "show", "Open Baanzon Chat", true, None::<&str>)?;
    let hide = MenuItem::with_id(app, "hide", "Hide to Tray", true, None::<&str>)?;
    let updates = MenuItem::with_id(app, "check_updates", "Check for Updates...", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "quit", "Quit Baanzon Chat", true, None::<&str>)?;
    Menu::with_items(app, &[&open, &hide, &updates, &sep, &quit])
}

/// The tray icon itself comes from `app.trayIcon` in tauri.conf.json (id `main`);
/// attach the menu and click behaviour to that instance instead of creating a second icon.
fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        eprintln!("tray icon '{TRAY_ID}' missing; tray menu not attached");
        return Ok(());
    };
    tray.set_menu(Some(build_tray_menu(app)?))?;
    tray.on_tray_icon_event(|tray, event| {
        if let TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } = event
        {
            toggle_main_window(tray.app_handle());
        }
    });
    Ok(())
}

fn handle_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        "show" => show_main_window(app),
        "hide" => hide_main_window(app),
        "reload" => {
            if let Some(window) = main_window(app) {
                let _ = window.reload();
            }
        }
        "open_website" => {
            if let Err(error) = tauri_plugin_opener::open_url(APP_ORIGIN, None::<&str>) {
                eprintln!("failed to open website: {error}");
            }
        }
        "check_updates" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let result = check_updates(&app).await;
                notify_update_result(&app, result);
            });
        }
        "quit" => app.exit(0),
        _ => {}
    }
}

// ---------------------------------------------------------------------------
// Deep links
// ---------------------------------------------------------------------------

fn setup_deep_links(app: &AppHandle) {
    #[cfg(any(windows, target_os = "linux"))]
    if let Err(error) = app.deep_link().register_all() {
        eprintln!("deep-link scheme registration failed: {error}");
    }

    let handle = app.clone();
    app.deep_link().on_open_url(move |event| {
        for url in event.urls() {
            open_deep_link(&handle, url.as_str());
        }
    });

    // Windows/Linux first launch: the plugin parsed argv during its own setup,
    // which ran before the listener above was registered.
    if let Ok(Some(urls)) = app.deep_link().get_current() {
        for url in urls {
            open_deep_link(app, url.as_str());
        }
    }
}

fn open_deep_link(app: &AppHandle, raw: &str) {
    let Some(target) = deep_link_to_app_url(raw) else {
        eprintln!("ignoring invalid deep link: {raw}");
        return;
    };
    let Ok(url) = target.parse::<Url>() else {
        return;
    };
    if let Some(window) = main_window(app) {
        if let Err(error) = window.navigate(url) {
            eprintln!("deep-link navigation failed: {error}");
        }
        show_main_window(app);
    }
}

// ---------------------------------------------------------------------------
// Navigation guard + JS bridge
// ---------------------------------------------------------------------------

fn desktop_plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("baanzon-desktop")
        .js_init_script(include_str!("bridge.js"))
        .on_navigation(|_webview, url| match navigation_decision(url) {
            NavDecision::Allow => true,
            NavDecision::OpenExternal => {
                if let Err(error) = tauri_plugin_opener::open_url(url.as_str(), None::<&str>) {
                    eprintln!("failed to open external url {url}: {error}");
                }
                false
            }
            NavDecision::Deny => false,
        })
        .build()
}

// ---------------------------------------------------------------------------
// Commands exposed to the remote frontend via window.BaanzonDesktop
// ---------------------------------------------------------------------------

#[derive(Serialize)]
struct UpdateInfo {
    available: bool,
    current_version: String,
    version: Option<String>,
    body: Option<String>,
    date: Option<String>,
}

/// A release build gets `plugins.updater` pubkey/endpoints merged in by
/// `scripts/tauri-config.mjs` from `TAURI_UPDATER_PUBKEY`; the base config keeps
/// an empty updater block so a plain build stays unsigned and update checks
/// report "not configured".
fn updater_pubkey_configured(pubkey: Option<&str>) -> bool {
    pubkey.is_some_and(|pubkey| {
        let pubkey = pubkey.trim();
        !pubkey.is_empty() && !pubkey.starts_with(UPDATER_PUBKEY_PLACEHOLDER_PREFIX)
    })
}

fn updater_configured(app: &AppHandle) -> bool {
    let pubkey = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|config| config.get("pubkey"))
        .and_then(|pubkey| pubkey.as_str());
    updater_pubkey_configured(pubkey)
}

async fn check_updates(app: &AppHandle) -> Result<UpdateInfo, String> {
    if !updater_configured(app) {
        return Err("Automatic updates are not configured in this build".into());
    }
    let current_version = app.package_info().version.to_string();
    let update = app
        .updater()
        .map_err(|error| error.to_string())?
        .check()
        .await
        .map_err(|error| error.to_string())?;
    Ok(match update {
        Some(update) => UpdateInfo {
            available: true,
            current_version: update.current_version.clone(),
            version: Some(update.version.clone()),
            body: update.body.clone(),
            date: update.date.map(|date| date.to_string()),
        },
        None => UpdateInfo {
            available: false,
            current_version,
            version: None,
            body: None,
            date: None,
        },
    })
}

fn notify_update_result(app: &AppHandle, result: Result<UpdateInfo, String>) {
    let body = match result {
        Ok(info) if info.available => format!(
            "Version {} is available.",
            info.version.unwrap_or_else(|| "unknown".into())
        ),
        Ok(_) => "You are running the latest version.".to_string(),
        Err(error) => format!("Update check failed: {error}"),
    };
    if let Err(error) = app
        .notification()
        .builder()
        .title("Baanzon Chat")
        .body(body)
        .show()
    {
        eprintln!("failed to show update notification: {error}");
    }
}

#[tauri::command]
fn notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    let title = truncate_chars(title.trim(), 120);
    if title.is_empty() {
        return Err("Notification title must not be empty".into());
    }
    let body = truncate_chars(body.trim(), 500);
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|error| error.to_string())
}

#[tauri::command]
async fn open_file_dialog(app: AppHandle, multiple: Option<bool>) -> Result<Vec<String>, String> {
    let dialog = app.dialog().file().set_title("Select a file");
    let picked = if multiple.unwrap_or(false) {
        dialog.blocking_pick_files().unwrap_or_default()
    } else {
        dialog.blocking_pick_file().into_iter().collect()
    };
    picked
        .into_iter()
        .map(|file| {
            file.into_path()
                .map(|path| path.to_string_lossy().into_owned())
                .map_err(|error| error.to_string())
        })
        .collect()
}

#[tauri::command]
async fn check_for_updates(app: AppHandle) -> Result<UpdateInfo, String> {
    check_updates(&app).await
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            // With the `deep-link` feature, argv was already forwarded to the
            // deep-link plugin (firing `on_open_url`) before this callback runs.
            show_main_window(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed && shortcut == &toggle_shortcut() {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .plugin(desktop_plugin())
        .menu(build_app_menu)
        .on_menu_event(handle_menu_event)
        .on_window_event(|window, event| {
            if window.label() == MAIN_WINDOW {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            notify,
            open_file_dialog,
            check_for_updates
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            if let Err(error) = setup_tray(&handle) {
                eprintln!("tray setup failed: {error}");
            }
            if let Err(error) = handle.global_shortcut().register(TOGGLE_SHORTCUT) {
                eprintln!("global shortcut {TOGGLE_SHORTCUT} could not be registered: {error}");
            }
            setup_deep_links(&handle);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Baanzon Chat");
}

// ---------------------------------------------------------------------------
// Tests (pure functions only)
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn map(raw: &str) -> Option<String> {
        deep_link_to_app_url(raw)
    }

    fn nav(raw: &str) -> NavDecision {
        navigation_decision(&Url::parse(raw).expect("test url must parse"))
    }

    #[test]
    fn deep_link_maps_host_to_first_path_segment() {
        assert_eq!(
            map("baanzon://chat"),
            Some("https://baanzonchat.opraiz.com/chat".into())
        );
        assert_eq!(
            map("BAANZON://chat"),
            Some("https://baanzonchat.opraiz.com/chat".into())
        );
    }

    #[test]
    fn deep_link_keeps_nested_path_query_and_fragment() {
        assert_eq!(
            map("baanzon://c/abc-123?model=gpt-4&x=1#top"),
            Some("https://baanzonchat.opraiz.com/c/abc-123?model=gpt-4&x=1#top".into())
        );
    }

    #[test]
    fn deep_link_root_and_empty_host_forms() {
        assert_eq!(map("baanzon://"), Some("https://baanzonchat.opraiz.com/".into()));
        assert_eq!(map("baanzon:///"), Some("https://baanzonchat.opraiz.com/".into()));
        assert_eq!(
            map("baanzon:///c/abc"),
            Some("https://baanzonchat.opraiz.com/c/abc".into())
        );
    }

    #[test]
    fn deep_link_trims_surrounding_whitespace() {
        assert_eq!(
            map("  baanzon://chat  "),
            Some("https://baanzonchat.opraiz.com/chat".into())
        );
    }

    #[test]
    fn deep_link_rejects_other_schemes_and_non_urls() {
        for raw in [
            "",
            "not a url",
            "https://baanzonchat.opraiz.com/chat",
            "http://baanzonchat.opraiz.com/chat",
            "javascript:alert(1)",
            "file:///C:/Windows/win.ini",
            "baanzon:chat",
        ] {
            assert_eq!(map(raw), None, "expected rejection for {raw:?}");
        }
    }

    #[test]
    fn deep_link_rejects_authority_tricks() {
        for raw in [
            "baanzon://user@baanzonchat.opraiz.com/chat",
            "baanzon://user:pass@chat/x",
            "baanzon://chat:8080/x",
        ] {
            assert_eq!(map(raw), None, "expected rejection for {raw:?}");
        }
    }

    #[test]
    fn deep_link_rejects_encoded_separators_and_unsafe_segments() {
        for raw in [
            "baanzon://chat/a%2fb",
            "baanzon://chat/a%2Fb",
            "baanzon://chat/a%5cb",
            "baanzon://chat/a%00b",
            "baanzon://chat/a\\b",
            "baanzon://chat/%2e%2e%2fadmin",
            "baanzon://chat/%2e%2e%5cadmin",
            "baanzon://chat/a|b",
        ] {
            assert_eq!(map(raw), None, "expected rejection for {raw:?}");
        }
    }

    #[test]
    fn deep_link_normalises_dot_segments_within_app_origin() {
        // url normalises literal and whole-segment percent-encoded dot segments
        // before our validation, so they collapse onto the app origin.
        for raw in [
            "baanzon://chat/c/../admin",
            "baanzon://chat/%2e%2e/admin",
            "baanzon://chat/%2E%2E/admin",
        ] {
            assert_eq!(
                map(raw),
                Some("https://baanzonchat.opraiz.com/chat/admin".into()),
                "for {raw:?}"
            );
        }
        assert_eq!(
            map("baanzon://chat/c/./admin"),
            Some("https://baanzonchat.opraiz.com/chat/c/admin".into())
        );
    }

    #[test]
    fn deep_link_output_always_stays_on_app_origin() {
        let app_origin = Url::parse(APP_ORIGIN).unwrap().origin();
        let candidates = [
            "baanzon://chat",
            "baanzon://@evil.com/x",
            "baanzon://evil.com\\@baanzonchat.opraiz.com/x",
            "baanzon://chat?next=https://evil.com",
            "baanzon://chat#//evil.com",
            "baanzon://chat/%2f%2fevil.com",
            "baanzon://chat/..%2f..%2fevil",
            "baanzon://baanzonchat.opraiz.com.evil.com/x",
            "baanzon://[::1]/x",
        ];
        for raw in candidates {
            if let Some(mapped) = map(raw) {
                let parsed = Url::parse(&mapped).unwrap();
                assert_eq!(parsed.origin(), app_origin, "escaped origin for {raw:?}");
                assert_eq!(parsed.scheme(), "https");
                assert_eq!(parsed.host_str(), Some(APP_HOST));
            }
        }
    }

    #[test]
    fn navigation_allows_only_app_origin_and_about_blank_in_window() {
        for raw in [
            "https://baanzonchat.opraiz.com/",
            "https://baanzonchat.opraiz.com/c/abc?x=1#top",
            "https://baanzonchat.opraiz.com:443/c/abc",
            "about:blank",
        ] {
            assert_eq!(nav(raw), NavDecision::Allow, "expected Allow for {raw}");
        }
    }

    #[test]
    fn navigation_sends_web_and_mail_links_to_system_opener() {
        for raw in [
            "https://example.com/",
            "https://baanzonchat.opraiz.com.evil.com/",
            "https://evil.com/?u=https://baanzonchat.opraiz.com",
            "https://user@baanzonchat.opraiz.com/",
            "http://baanzonchat.opraiz.com/",
            "mailto:support@opraiz.com",
            "tel:+919876543210",
        ] {
            assert_eq!(nav(raw), NavDecision::OpenExternal, "expected OpenExternal for {raw}");
        }
    }

    #[test]
    fn navigation_denies_everything_else() {
        for raw in [
            "about:srcdoc",
            "file:///C:/Windows/win.ini",
            "javascript:alert(1)",
            "data:text/html,<h1>hi</h1>",
            "baanzon://chat",
            "tauri://localhost/",
            "blob:https://baanzonchat.opraiz.com/abc",
        ] {
            assert_eq!(nav(raw), NavDecision::Deny, "expected Deny for {raw}");
        }
    }

    #[test]
    fn truncate_chars_respects_char_boundaries() {
        assert_eq!(truncate_chars("hello", 3), "hel");
        assert_eq!(truncate_chars("hello", 10), "hello");
        assert_eq!(truncate_chars("éééé", 2), "éé");
    }

    #[test]
    fn toggle_shortcut_is_valid() {
        let shortcut = toggle_shortcut();
        assert_eq!(shortcut, toggle_shortcut());
    }

    #[test]
    fn updater_pubkey_requires_a_real_key() {
        assert!(!updater_pubkey_configured(None));
        assert!(!updater_pubkey_configured(Some("")));
        assert!(!updater_pubkey_configured(Some("   ")));
        assert!(!updater_pubkey_configured(Some(
            "REPLACE_WITH_TAURI_SIGNER_PUBLIC_KEY"
        )));
        assert!(updater_pubkey_configured(Some("dW50cnVzdGVkIGNvbW1lbnQ6")));
    }
}
