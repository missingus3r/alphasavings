//! De dónde sale la URI de Mongo. Orden: la guardada en Ajustes (`config.json` en la carpeta de datos
//! de la app, nunca en el repo) → `financesMongoUri` del System Dashboard
//! (`Desktop\system_dashboard_widget\config.json`). Sea cual sea, la base es siempre `ahorros`
//! (la misma que usa el celular); `ALPHASAVINGS_DB` la cambia para pruebas (`ahorros_test`).

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

pub const DB_NAME: &str = "ahorros";

pub fn db_name() -> String {
    std::env::var("ALPHASAVINGS_DB").ok().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| DB_NAME.into())
}

#[derive(Serialize, Deserialize, Default, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mongo_uri: Option<String>,
}

pub fn load_config(path: &Path) -> AppConfig {
    std::fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn save_config(path: &Path, cfg: &AppConfig) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

pub fn dashboard_config_path() -> Option<PathBuf> {
    let home = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))?;
    Some(PathBuf::from(home).join("Desktop").join("system_dashboard_widget").join("config.json"))
}

pub fn dashboard_uri(path: &Path) -> Option<String> {
    let s = std::fs::read_to_string(path).ok()?;
    let v: serde_json::Value = serde_json::from_str(&s).ok()?;
    v.get("financesMongoUri")?.as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from)
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    App,
    Dashboard,
    None,
}

/// La URI a usar y de dónde salió. `ALPHASAVINGS_MONGO_URI` gana sobre todo (pruebas).
pub fn resolve(app_cfg: &AppConfig, dashboard: Option<&Path>) -> (Option<String>, Source) {
    if let Ok(u) = std::env::var("ALPHASAVINGS_MONGO_URI") {
        if !u.trim().is_empty() {
            return (Some(with_db(u.trim(), &db_name())), Source::App);
        }
    }
    if let Some(u) = app_cfg.mongo_uri.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        return (Some(with_db(u, &db_name())), Source::App);
    }
    if let Some(u) = dashboard.and_then(dashboard_uri) {
        return (Some(with_db(&u, &db_name())), Source::Dashboard);
    }
    (None, Source::None)
}

/// Pone `db` como nombre de base en la URI (reemplaza el que traiga, o lo agrega).
pub fn with_db(uri: &str, db: &str) -> String {
    let Some(scheme_end) = uri.find("://").map(|i| i + 3) else { return uri.to_string() };
    let (head, rest) = uri.split_at(scheme_end);
    // La parte de usuario y servidores termina en la primera '/' o '?' (después del '@', si hay).
    let after_at = rest.rfind('@').map(|i| i + 1).unwrap_or(0);
    let tail = &rest[after_at..];
    let end_hosts = after_at + tail.find(['/', '?']).unwrap_or(tail.len());
    let (hosts, after) = rest.split_at(end_hosts);
    let query = after.find('?').map(|i| &after[i..]).unwrap_or("");
    format!("{head}{hosts}/{db}{query}")
}

/// La URI con la contraseña tapada, para mostrarla.
pub fn mask(uri: &str) -> String {
    let Some(scheme_end) = uri.find("://").map(|i| i + 3) else { return uri.to_string() };
    let rest = &uri[scheme_end..];
    let Some(at) = rest.rfind('@') else { return uri.to_string() };
    let user_info = &rest[..at];
    match user_info.find(':') {
        Some(colon) => format!("{}{}:••••••{}", &uri[..scheme_end], &user_info[..colon], &rest[at..]),
        None => uri.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const U: &str = "mongodb+srv://<usuario>:se:cr@et@<cluster>.ejemplo.net/otra_base?retryWrites=true&w=majority";

    #[test]
    fn replaces_or_adds_the_database() {
        assert_eq!(with_db(U, "ahorros"), "mongodb+srv://<usuario>:se:cr@et@<cluster>.ejemplo.net/ahorros?retryWrites=true&w=majority");
        assert_eq!(with_db("mongodb://h1:27017,h2:27017", "ahorros"), "mongodb://h1:27017,h2:27017/ahorros");
        assert_eq!(with_db("mongodb://u:p@h/?tls=true", "ahorros"), "mongodb://u:p@h/ahorros?tls=true");
        assert_eq!(with_db("mongodb://u:p@h?tls=true", "ahorros"), "mongodb://u:p@h/ahorros?tls=true");
    }

    #[test]
    fn masks_only_the_password() {
        assert_eq!(mask(U), "mongodb+srv://<usuario>:••••••@<cluster>.ejemplo.net/otra_base?retryWrites=true&w=majority");
        assert_eq!(mask("mongodb://h:27017/x"), "mongodb://h:27017/x");
    }

    #[test]
    fn app_uri_wins_over_dashboard() {
        let dir = tempfile::tempdir().unwrap();
        let dash = dir.path().join("config.json");
        std::fs::write(&dash, r#"{"financesMongoUri":"mongodb://d/otra"}"#).unwrap();
        let (u, src) = resolve(&AppConfig::default(), Some(&dash));
        assert_eq!((u.as_deref(), src), (Some("mongodb://d/ahorros"), Source::Dashboard));
        let cfg = AppConfig { mongo_uri: Some("mongodb://a/x".into()) };
        let (u, src) = resolve(&cfg, Some(&dash));
        assert_eq!((u.as_deref(), src), (Some("mongodb://a/ahorros"), Source::App));
        let (u, src) = resolve(&AppConfig::default(), Some(&dir.path().join("no.json")));
        assert_eq!((u, src), (None, Source::None));
    }

    #[test]
    fn config_round_trip() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("sub").join("config.json");
        save_config(&p, &AppConfig { mongo_uri: Some("mongodb://x".into()) }).unwrap();
        assert_eq!(load_config(&p).mongo_uri.as_deref(), Some("mongodb://x"));
        assert!(load_config(&dir.path().join("nada.json")).mongo_uri.is_none());
    }
}
