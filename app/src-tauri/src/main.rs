#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ai;
mod commands;
mod domain;
mod session;
mod snapshots;
mod sources;

fn main() {
    let builder = tauri::Builder::default()
        .manage(commands::LocalRequests::default())
        .manage(snapshots::SnapshotStore::default())
        .setup(|app| {
            let webview_data = snapshots::app_root()?.join(".rift-ledger").join("webview");
            std::fs::create_dir_all(&webview_data)?;
            for window in &app.config().app.windows {
                tauri::WebviewWindowBuilder::from_config(app, window)?
                    .data_directory(webview_data.clone())
                    .build()?;
            }
            Ok(())
        });
    let builder = if option_env!("VITE_RIFT_SNAPSHOT_ONLY") == Some("1") {
        builder.invoke_handler(tauri::generate_handler![
            ai::get_ai_settings,
            ai::save_ai_settings,
            ai::ai_completion,
            snapshots::list_recent_snapshots,
            snapshots::get_recent_snapshot,
            snapshots::save_recent_snapshot,
            snapshots::export_snapshot,
            snapshots::delete_recent_snapshot,
        ])
    } else {
        builder.invoke_handler(tauri::generate_handler![
            ai::get_ai_settings,
            ai::save_ai_settings,
            ai::ai_completion,
            snapshots::list_recent_snapshots,
            snapshots::get_recent_snapshot,
            snapshots::save_recent_snapshot,
            snapshots::export_snapshot,
            snapshots::delete_recent_snapshot,
            commands::detect_local_client,
            commands::get_own_local_record,
            commands::cancel_local_record,
            commands::get_local_analysis,
            commands::find_local_record,
        ])
    };
    builder.run(tauri::generate_context!())
        .expect("could not start Rift Ledger");
}
