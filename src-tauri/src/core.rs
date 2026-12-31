//! La copia local (un JSON en la carpeta de datos de la app) y la sincronización con Mongo.
//! La interfaz lee y escribe siempre la copia local; la sync la empareja con la base `ahorros`:
//! baja todo, mezcla (gana el más nuevo), guarda y sube lo que el local tiene más nuevo.

use crate::config::{self, AppConfig, Source};
use crate::db;
use crate::documents;
use crate::model::{self, Snapshot, COLL_ACCOUNTS, COLL_DOCS, COLL_EXPENSES, COLL_EXPENSE_LISTS, COLL_GOALS, COLL_LOANS, COLL_METRICS, COLL_MOVEMENTS, COLL_PAYMENTS, COLL_SETTINGS};
use mongodb::Database;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    /// "idle", "running", "ok" o "failed".
    pub state: String,
    pub at: i64,
    pub reason: Option<String>,
}

impl Default for SyncStatus {
    fn default() -> Self {
        SyncStatus { state: "idle".into(), at: 0, reason: None }
    }
}

pub struct Core {
    pub data_path: PathBuf,
    pub config_path: PathBuf,
    pub dashboard_path: Option<PathBuf>,
    data: Mutex<Snapshot>,
    status: Mutex<SyncStatus>,
    /// La conexión abierta y la URI con la que se abrió.
    conn: tokio::sync::Mutex<Option<(String, Database)>>,
    /// Una sync a la vez.
    sync_lock: tokio::sync::Mutex<()>,
    /// Cambia en cada edición local: la sync diferida solo corre si nadie editó después.
    pub edits: AtomicU64,
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// Una edición: colección e ítem (como lo manda la interfaz).
#[derive(Deserialize, Debug)]
pub struct PutItem {
    pub coll: String,
    pub item: serde_json::Value,
}

fn apply(data: &mut Snapshot, coll: &str, item: serde_json::Value) -> Result<(), String> {
    match coll {
        COLL_ACCOUNTS => model::upsert(&mut data.accounts, serde_json::from_value(item).map_err(|e| e.to_string())?),
        COLL_MOVEMENTS => model::upsert(&mut data.movements, serde_json::from_value(item).map_err(|e| e.to_string())?),
        COLL_GOALS => model::upsert(&mut data.goals, serde_json::from_value(item).map_err(|e| e.to_string())?),
        COLL_SETTINGS => model::upsert(&mut data.settings, serde_json::from_value(item).map_err(|e| e.to_string())?),
        COLL_EXPENSES => model::upsert(&mut data.expenses, serde_json::from_value(item).map_err(|e| e.to_string())?),
        COLL_PAYMENTS => model::upsert(&mut data.payments, serde_json::from_value(item).map_err(|e| e.to_string())?),
        COLL_EXPENSE_LISTS => model::upsert(&mut data.expense_lists, serde_json::from_value(item).map_err(|e| e.to_string())?),
        COLL_LOANS => model::upsert(&mut data.loans, serde_json::from_value(item).map_err(|e| e.to_string())?),
        other => return Err(format!("colección desconocida: {other}")),
    }
    Ok(())
}

impl Core {
    pub fn new(dir: PathBuf, dashboard_path: Option<PathBuf>) -> Self {
        let data_path = dir.join("ahorros.json");
        let data = std::fs::read_to_string(&data_path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default();
        Core {
            data_path,
            config_path: dir.join("config.json"),
            dashboard_path,
            data: Mutex::new(data),
            status: Mutex::new(SyncStatus::default()),
            conn: tokio::sync::Mutex::new(None),
            sync_lock: tokio::sync::Mutex::new(()),
            edits: AtomicU64::new(0),
        }
    }

    pub fn snapshot(&self) -> Snapshot {
        self.data.lock().unwrap().clone()
    }

    fn write(&self, s: &Snapshot) -> Result<(), String> {
        if let Some(dir) = self.data_path.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let tmp = self.data_path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_string(s).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &self.data_path).map_err(|e| e.to_string())
    }

    /// Una edición local: reemplaza o agrega por id en la colección que corresponda.
    pub fn put(&self, coll: &str, item: serde_json::Value) -> Result<Snapshot, String> {
        self.put_many(vec![PutItem { coll: coll.to_string(), item }])
    }

    /// Varias ediciones juntas (por ejemplo cerrar un plazo fijo): se guardan todas o ninguna,
    /// con una sola escritura del archivo.
    pub fn put_many(&self, items: Vec<PutItem>) -> Result<Snapshot, String> {
        let mut data = self.data.lock().unwrap();
        let mut next = data.clone();
        for it in items {
            apply(&mut next, &it.coll, it.item)?;
        }
        self.write(&next)?;
        *data = next;
        self.edits.fetch_add(1, Ordering::SeqCst);
        Ok(data.clone())
    }

    pub fn status(&self) -> SyncStatus {
        self.status.lock().unwrap().clone()
    }

    fn set_status(&self, s: SyncStatus) -> SyncStatus {
        *self.status.lock().unwrap() = s.clone();
        s
    }

    pub fn app_config(&self) -> AppConfig {
        config::load_config(&self.config_path)
    }

    pub fn uri(&self) -> (Option<String>, Source) {
        config::resolve(&self.app_config(), self.dashboard_path.as_deref())
    }

    /// La conexión en uso (la abre si hace falta, o si cambió la URI).
    async fn database(&self) -> Result<Database, String> {
        let (uri, _) = self.uri();
        let uri = uri.ok_or("no hay URI de Mongo: cargala en Ajustes")?;
        let mut conn = self.conn.lock().await;
        if let Some((u, d)) = conn.as_ref() {
            if *u == uri {
                return Ok(d.clone());
            }
        }
        let d = db::connect(&uri, &config::db_name()).await?;
        *conn = Some((uri, d.clone()));
        Ok(d)
    }

    pub async fn forget_connection(&self) {
        *self.conn.lock().await = None;
    }

    /// Ping con la conexión en uso.
    pub async fn ping(&self) -> Result<u64, String> {
        let d = self.database().await?;
        let r = db::ping(&d).await;
        if r.is_err() {
            self.forget_connection().await;
        }
        r
    }

    /// El archivo de un documento en esta PC: la copia ya bajada o, si no está, lo baja de Mongo. Siempre se
    /// revisa que el contenido sea el que dice su id (sha256).
    pub async fn document_file(&self, id: &str) -> Result<PathBuf, String> {
        let file = self.data.lock().unwrap().documents.iter().filter(|d| !d.deleted).flat_map(|d| &d.files).find(|f| f.id == id).cloned();
        let file = file.ok_or("ese archivo no es de ningún documento")?;
        let base = self.data_path.parent().ok_or("sin carpeta de datos")?;
        let path = documents::local_path(base, &file)?;
        if std::fs::read(&path).is_ok_and(|b| documents::sha256(&b) == file.id) {
            return Ok(path);
        }
        let bytes = db::file(&self.database().await?, &file.id).await?;
        if documents::sha256(&bytes) != file.id {
            return Err("el archivo de la base no coincide con el que se cargó".into());
        }
        std::fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
        let tmp = path.with_extension("tmp");
        std::fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
        Ok(path)
    }

    /// Baja todo, mezcla con lo local de ESE momento (lo editado mientras se bajaba no se pierde),
    /// guarda y sube lo que el local tiene más nuevo. Devuelve el estado y, si cambió algo, los datos.
    pub async fn sync(&self) -> (SyncStatus, Option<Snapshot>) {
        let _one = self.sync_lock.lock().await;
        self.set_status(SyncStatus { state: "running".into(), ..self.status() });
        let result: Result<Option<Snapshot>, String> = async {
            let d = self.database().await?;
            let before = self.data.lock().unwrap().clone();
            let remote = db::read_all(&d, &before).await?;
            let (merged, changed) = {
                let mut data = self.data.lock().unwrap();
                let merged = model::merge(&data, &remote.snap);
                let changed = merged != *data;
                if changed {
                    self.write(&merged)?;
                    *data = merged.clone();
                }
                (merged, changed)
            };
            let r = &remote.snap;
            let u = &remote.unreadable;
            db::push(&d, COLL_ACCOUNTS, &model::to_push(&merged.accounts, &r.accounts, u)).await?;
            db::push(&d, COLL_MOVEMENTS, &model::to_push(&merged.movements, &r.movements, u)).await?;
            db::push(&d, COLL_GOALS, &model::to_push(&merged.goals, &r.goals, u)).await?;
            db::push(&d, COLL_SETTINGS, &model::to_push(&merged.settings, &r.settings, u)).await?;
            db::push(&d, COLL_EXPENSES, &model::to_push(&merged.expenses, &r.expenses, u)).await?;
            db::push(&d, COLL_PAYMENTS, &model::to_push(&merged.payments, &r.payments, u)).await?;
            db::push(&d, COLL_EXPENSE_LISTS, &model::to_push(&merged.expense_lists, &r.expense_lists, u)).await?;
            db::push(&d, COLL_LOANS, &model::to_push(&merged.loans, &r.loans, u)).await?;
            // Documentos y métricas: al final (si fallan, lo propio ya quedó arriba) y en un solo sentido.
            let docs = db::mirror(&d, COLL_DOCS, &merged.documents).await?;
            let metrics = db::mirror(&d, COLL_METRICS, &merged.metrics).await?;
            if docs.is_none() && metrics.is_none() {
                return Ok(changed.then_some(merged));
            }
            let mut data = self.data.lock().unwrap();
            let mut next = data.clone();
            next.documents = docs.unwrap_or(next.documents);
            next.metrics = metrics.unwrap_or(next.metrics);
            self.write(&next)?;
            *data = next.clone();
            Ok(Some(next))
        }
        .await;
        match result {
            Ok(snap) => (self.set_status(SyncStatus { state: "ok".into(), at: now_ms(), reason: None }), snap),
            Err(e) => {
                self.forget_connection().await;
                eprintln!("[sync] {e}");
                (self.set_status(SyncStatus { state: "failed".into(), at: now_ms(), reason: Some(e) }), None)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn core() -> (Core, PathBuf) {
        let dir = std::env::temp_dir().join(format!("alphasavings-test-{}-{}", std::process::id(), now_ms()));
        (Core::new(dir.clone(), None), dir)
    }

    #[test]
    fn put_many_saves_all_or_nothing() {
        let (c, dir) = core();
        let ok = vec![
            PutItem { coll: COLL_ACCOUNTS.into(), item: json!({ "id": "caja", "bank": "BROU" }) },
            PutItem { coll: COLL_MOVEMENTS.into(), item: json!({ "id": "m1", "accountId": "caja", "amount": 10.0, "kind": "IN", "at": 1, "transferId": "x" }) },
        ];
        let bad = vec![
            PutItem { coll: COLL_ACCOUNTS.into(), item: json!({ "id": "otra" }) },
            PutItem { coll: "nada".into(), item: json!({ "id": "y" }) },
        ];
        assert!(c.put_many(bad).is_err());
        assert!(c.snapshot().accounts.is_empty(), "un error no deja la mitad guardada");
        assert!(!dir.join("ahorros.json").exists());
        let s = c.put_many(ok).unwrap();
        assert_eq!(s.accounts.len(), 1);
        assert_eq!(s.movements.len(), 1);
        // Quedó en el disco: otra instancia lo lee igual.
        let again = Core::new(dir.clone(), None).snapshot();
        assert_eq!(again.movements.len(), 1);
        let _ = std::fs::remove_dir_all(dir);
    }
}
