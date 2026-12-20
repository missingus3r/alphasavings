//! Comandos que llama la interfaz.

use crate::config::{self, Source};
use crate::core::{Core, SyncStatus};
use crate::db;
use crate::model::Snapshot;
use serde::Serialize;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

pub type CoreState = Arc<Core>;

/// Corre una sync y avisa a la ventana (estado y, si cambió algo, los datos nuevos).
pub async fn run_sync(app: &AppHandle, core: &Core) -> SyncStatus {
    let _ = app.emit("sync", &SyncStatus { state: "running".into(), ..core.status() });
    let (st, snap) = core.sync().await;
    if let Some(s) = snap {
        let _ = app.emit("snapshot", &s);
    }
    let _ = app.emit("sync", &st);
    st
}

#[tauri::command]
pub fn load(core: State<'_, CoreState>) -> Snapshot {
    core.snapshot()
}

/// Edición local. A los 1,5 s se sincroniza (si no hubo otra edición en el medio).
#[tauri::command]
pub fn put(app: AppHandle, core: State<'_, CoreState>, coll: String, item: serde_json::Value) -> Result<Snapshot, String> {
    let s = core.put(&coll, item)?;
    schedule_sync(app, &core);
    Ok(s)
}

/// Varias ediciones juntas, todas o ninguna (cerrar o extender un plazo fijo).
#[tauri::command]
pub fn put_many(app: AppHandle, core: State<'_, CoreState>, items: Vec<crate::core::PutItem>) -> Result<Snapshot, String> {
    let s = core.put_many(items)?;
    schedule_sync(app, &core);
    Ok(s)
}

fn schedule_sync(app: AppHandle, core: &State<'_, CoreState>) {
    let core = core.inner().clone();
    let mark = core.edits.load(std::sync::atomic::Ordering::SeqCst);
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        if core.edits.load(std::sync::atomic::Ordering::SeqCst) == mark {
            run_sync(&app, &core).await;
        }
    });
}

#[tauri::command]
pub async fn sync_now(app: AppHandle, core: State<'_, CoreState>) -> Result<SyncStatus, String> {
    Ok(run_sync(&app, &core).await)
}

#[tauri::command]
pub fn sync_status(core: State<'_, CoreState>) -> SyncStatus {
    core.status()
}

#[derive(Serialize)]
pub struct AppInfo {
    pub version: &'static str,
    /// Commit corto; con "+" si había cambios sin commitear al compilar.
    pub commit: &'static str,
    /// Cuándo se compiló (unix, segundos).
    pub built: u64,
    /// Dónde está el ejecutable que corre.
    pub exe: String,
}

#[tauri::command]
pub fn app_info() -> AppInfo {
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        commit: env!("ALPHASAVINGS_COMMIT"),
        built: env!("ALPHASAVINGS_BUILT").parse().unwrap_or(0),
        exe: std::env::current_exe().map(|p| p.display().to_string()).unwrap_or_default(),
    }
}

/// Pesos por dólar (open.er-api.com, sin clave).
#[tauri::command]
pub async fn usd_rate() -> Result<f64, String> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(10)).build().map_err(|e| e.to_string())?;
    let v: serde_json::Value = client.get("https://open.er-api.com/v6/latest/USD").send().await.map_err(|e| e.to_string())?.json().await.map_err(|e| e.to_string())?;
    let uyu = v["rates"]["UYU"].as_f64().ok_or("la respuesta no trae UYU")?;
    if uyu > 1.0 { Ok(uyu) } else { Err("cotización inválida".into()) }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbConfig {
    /// La URI en uso, completa (la interfaz la muestra enmascarada salvo que se toque el ojo).
    pub uri: Option<String>,
    pub masked: Option<String>,
    /// "app" (guardada en Ajustes), "dashboard" (la del System Dashboard) o "none".
    pub source: Source,
    pub db: String,
}

#[tauri::command]
pub fn db_config(core: State<'_, CoreState>) -> DbConfig {
    let (uri, source) = core.uri();
    DbConfig { masked: uri.as_deref().map(config::mask), uri, source, db: config::db_name() }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    pub ok: bool,
    pub ms: Option<u64>,
    pub error: Option<String>,
}

fn probe(r: Result<u64, String>) -> Probe {
    match r {
        Ok(ms) => Probe { ok: true, ms: Some(ms), error: None },
        Err(e) => Probe { ok: false, ms: None, error: Some(e) },
    }
}

/// «Probar conexión»: con una URI escrita (sin guardarla) o con la que está en uso.
#[tauri::command]
pub async fn test_connection(core: State<'_, CoreState>, uri: Option<String>) -> Result<Probe, String> {
    Ok(match uri.map(|u| u.trim().to_string()).filter(|u| !u.is_empty()) {
        Some(u) => probe(db::test_uri(&config::with_db(&u, &config::db_name()), &config::db_name()).await),
        None => probe(core.ping().await),
    })
}

/// «Guardar y conectar»: la prueba primero; si conecta la guarda en el config de la app y sincroniza.
/// Vacía = volver a la del System Dashboard.
#[tauri::command]
pub async fn save_uri(app: AppHandle, core: State<'_, CoreState>, uri: String) -> Result<Probe, String> {
    let uri = uri.trim().to_string();
    let mut cfg = core.app_config();
    let result = if uri.is_empty() {
        cfg.mongo_uri = None;
        Probe { ok: true, ms: None, error: None }
    } else {
        let p = probe(db::test_uri(&config::with_db(&uri, &config::db_name()), &config::db_name()).await);
        if !p.ok {
            return Ok(p);
        }
        cfg.mongo_uri = Some(uri);
        p
    };
    config::save_config(&core.config_path, &cfg)?;
    core.forget_connection().await;
    let core = core.inner().clone();
    tauri::async_runtime::spawn(async move {
        run_sync(&app, &core).await;
    });
    Ok(result)
}
