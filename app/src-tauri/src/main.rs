#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod application;
mod cache;
mod commands;
mod domain;
mod session;
mod snapshots;
mod sources;

fn main() {
    tauri::Builder::default()
        .manage(application::Queries::default())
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
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_preview_snapshot,
            snapshots::list_recent_snapshots,
            snapshots::save_recent_snapshot,
            snapshots::export_snapshot,
            snapshots::delete_recent_snapshot,
            commands::get_connection_status,
            commands::detect_local_client,
            commands::get_own_local_record,
            commands::cancel_local_record,
            commands::get_local_analysis,
            commands::find_local_record,
            commands::find_player,
            commands::get_match_history,
            commands::get_match_detail,
            commands::get_player_statistics
        ])
        .run(tauri::generate_context!())
        .expect("could not start Rift Ledger");
}
