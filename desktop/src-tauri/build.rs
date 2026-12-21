fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(
            tauri_build::AppManifest::new().commands(&["notify", "open_file_dialog", "check_for_updates"]),
        ),
    )
    .expect("failed to run tauri-build");
}
