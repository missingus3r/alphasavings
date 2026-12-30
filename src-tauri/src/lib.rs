pub mod commands;
pub mod config;
pub mod core;
pub mod db;
pub mod documents;
pub mod model;
pub mod updates;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// Cada cuánto se sincroniza aunque no se toque nada (por si se cargó algo en el celular).
const SYNC_EVERY: Duration = Duration::from_secs(120);

pub fn run() {
    let closing = Arc::new(AtomicBool::new(false));
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            commands::load,
            commands::put,
            commands::put_many,
            commands::sync_now,
            commands::sync_status,
            commands::usd_rate,
            commands::db_config,
            commands::test_connection,
            commands::save_uri,
            commands::app_info,
            documents::open_document,
            updates::update_status,
            updates::update_retry,
            updates::update_open_log
        ])
        .setup(|app| {
            // Con otra base (pruebas: ALPHASAVINGS_DB=ahorros_test) la copia local va en una subcarpeta
            // aparte, para que los datos de prueba nunca suban a `ahorros`.
            let mut dir = app.path().app_local_data_dir()?;
            if config::db_name() != config::DB_NAME {
                dir = dir.join(config::db_name());
            }
            let core: commands::CoreState = Arc::new(core::Core::new(dir, config::dashboard_config_path()));
            app.manage(core.clone());

            let args: Vec<String> = std::env::args().collect();
            let mut win = WebviewWindowBuilder::new(app, "main", WebviewUrl::default())
                .title("AlphaSavings")
                .inner_size(1180.0, 820.0)
                .min_inner_size(420.0, 520.0)
                .decorations(false)
                .background_color(tauri::window::Color(0x12, 0x12, 0x12, 0xFF));
            // `--cdp-port N`: depuración remota de WebView2, para capturas y pruebas.
            if let Some(port) = args.iter().position(|a| a == "--cdp-port").and_then(|i| args.get(i + 1)).and_then(|v| v.parse::<u16>().ok()) {
                win = win.additional_browser_args(&format!("--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --remote-debugging-port={port}"));
            }
            win.build()?;
            // app-versions: unos segundos después, ¿hay una versión nueva a la que actualizar?
            updates::start(app.handle().clone());

            // Sync al abrir y cada 2 minutos.
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                loop {
                    commands::run_sync(&handle, &core).await;
                    tokio::time::sleep(SYNC_EVERY).await;
                }
            });
            Ok(())
        })
        .on_window_event(move |window, event| {
            // Al cerrar: una última sync (con tope de 8 s) para que lo cargado suba aunque se cierre enseguida.
            if let WindowEvent::CloseRequested { api, .. } = event {
                if closing.swap(true, Ordering::SeqCst) {
                    return;
                }
                api.prevent_close();
                let app = window.app_handle().clone();
                tauri::async_runtime::spawn(async move {
                    let core = app.state::<commands::CoreState>().inner().clone();
                    let _ = tokio::time::timeout(Duration::from_secs(8), core.sync()).await;
                    app.exit(0);
                });
            }
        })
        .run(tauri::generate_context!())
        .expect("error al abrir AlphaSavings");
}
