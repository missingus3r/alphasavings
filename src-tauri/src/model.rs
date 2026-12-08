//! El modelo de datos, idéntico al de la app del celular: mismos nombres de campo
//! (camelCase), mismas colecciones de Mongo. Todo lo que se guarda tiene `id`, `updatedAt` y `deleted`:
//! la sincronización se queda con la versión más nueva de cada cosa y borrar es marcar `deleted`.
//!
//! Los campos que no conocemos se conservan en `extra` (si el celular suma uno, no se pierde al pasar
//! por acá).

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub const COLL_ACCOUNTS: &str = "cuentas";
pub const COLL_MOVEMENTS: &str = "movimientos";
pub const COLL_GOALS: &str = "metas";

fn uyu() -> String {
    "UYU".into()
}
fn savings() -> String {
    "SAVINGS".into()
}
fn mv_in() -> String {
    "IN".into()
}

pub trait Synced {
    fn id(&self) -> &str;
    fn updated_at(&self) -> i64;
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    #[serde(default)]
    pub bank: String,
    #[serde(default)]
    pub number: String,
    #[serde(default = "uyu")]
    pub currency: String,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted: bool,
    /// "SAVINGS" (caja de ahorro), "TERM" (plazo fijo) o "INVEST" (inversión).
    #[serde(default = "savings")]
    pub kind: String,
    /// % anual.
    #[serde(default)]
    pub rate: f64,
    #[serde(default)]
    pub start_date: Option<String>,
    #[serde(default)]
    pub end_date: Option<String>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Movement {
    pub id: String,
    #[serde(default)]
    pub account_id: String,
    /// Con signo: positivo ingresa, negativo saca.
    #[serde(default)]
    pub amount: f64,
    /// "IN", "OUT" o "SET" (ajuste de saldo: la diferencia).
    #[serde(default = "mv_in")]
    pub kind: String,
    #[serde(default)]
    pub at: i64,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Goal {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub target: f64,
    #[serde(default = "uyu")]
    pub currency: String,
    /// Fecha ISO (2027-06-30).
    #[serde(default)]
    pub deadline: String,
    /// null = suma todas las cuentas.
    #[serde(default)]
    pub account_id: Option<String>,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

macro_rules! synced {
    ($t:ty) => {
        impl Synced for $t {
            fn id(&self) -> &str {
                &self.id
            }
            fn updated_at(&self) -> i64 {
                self.updated_at
            }
        }
    };
}
synced!(Account);
synced!(Movement);
synced!(Goal);

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    #[serde(default)]
    pub accounts: Vec<Account>,
    #[serde(default)]
    pub movements: Vec<Movement>,
    #[serde(default)]
    pub goals: Vec<Goal>,
}

/// "Gana el más nuevo": por id queda la versión con `updatedAt` mayor (a igualdad, la local).
pub fn merge_lists<T: Synced + Clone>(local: &[T], remote: &[T]) -> Vec<T> {
    let mut out: Vec<T> = local.to_vec();
    for r in remote {
        match out.iter_mut().find(|l| l.id() == r.id()) {
            Some(l) if r.updated_at() > l.updated_at() => *l = r.clone(),
            Some(_) => {}
            None => out.push(r.clone()),
        }
    }
    out
}

pub fn merge(local: &Snapshot, remote: &Snapshot) -> Snapshot {
    Snapshot {
        accounts: merge_lists(&local.accounts, &remote.accounts),
        movements: merge_lists(&local.movements, &remote.movements),
        goals: merge_lists(&local.goals, &remote.goals),
    }
}

/// Lo que hay que subir: lo que Mongo no tiene o tiene más viejo, salvo lo que está en Mongo pero
/// no se pudo leer (`unreadable`): eso no se pisa nunca.
pub fn to_push<T: Synced + Clone>(merged: &[T], remote: &[T], unreadable: &[String]) -> Vec<T> {
    merged
        .iter()
        .filter(|m| !unreadable.iter().any(|u| u == m.id()))
        .filter(|m| remote.iter().find(|r| r.id() == m.id()).map_or(true, |r| m.updated_at() > r.updated_at()))
        .cloned()
        .collect()
}

/// Reemplaza (o agrega) un elemento por id: es una edición local.
pub fn upsert<T: Synced + Clone>(list: &mut Vec<T>, item: T) {
    match list.iter_mut().find(|x| x.id() == item.id()) {
        Some(x) => *x = item,
        None => list.push(item),
    }
}

/// Número de JSON → lo que espera el modelo. Un entero puede venir como Int32, Int64 o Double (Node
/// escribe `Date.now()` como Double): los Double enteros pasan a entero para poder leerse como i64.
pub fn normalize_number(d: f64) -> Value {
    if d.fract() == 0.0 && d.abs() < 9e15 {
        Value::from(d as i64)
    } else {
        serde_json::Number::from_f64(d).map(Value::Number).unwrap_or(Value::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn acc(id: &str, bank: &str, t: i64) -> Account {
        serde_json::from_value(serde_json::json!({ "id": id, "bank": bank, "updatedAt": t })).unwrap()
    }

    #[test]
    fn defaults_and_extra_fields_survive() {
        let a: Account = serde_json::from_value(serde_json::json!({ "id": "1", "bank": "BROU", "futuro": 7 })).unwrap();
        assert_eq!(a.currency, "UYU");
        assert_eq!(a.kind, "SAVINGS");
        assert_eq!(a.rate, 0.0);
        assert_eq!(a.start_date, None);
        let back = serde_json::to_value(&a).unwrap();
        assert_eq!(back["futuro"], 7);
        assert_eq!(back["createdAt"], 0);
    }

    #[test]
    fn newest_wins_each_way_and_push_only_newer() {
        let local = vec![acc("1", "local-nuevo", 5), acc("2", "local-viejo", 1), acc("3", "solo-local", 1)];
        let remote = vec![acc("1", "remoto-viejo", 2), acc("2", "remoto-nuevo", 9), acc("4", "solo-remoto", 1)];
        let merged = merge_lists(&local, &remote);
        let bank = |id: &str| merged.iter().find(|a| a.id == id).unwrap().bank.clone();
        assert_eq!(bank("1"), "local-nuevo");
        assert_eq!(bank("2"), "remoto-nuevo");
        assert_eq!(bank("3"), "solo-local");
        assert_eq!(bank("4"), "solo-remoto");
        let push: Vec<String> = to_push(&merged, &remote, &[]).into_iter().map(|a| a.id).collect();
        assert_eq!(push, vec!["1", "3"]);
    }

    #[test]
    fn unreadable_remote_is_never_overwritten() {
        let merged = vec![acc("x", "local", 5)];
        assert!(to_push(&merged, &[], &["x".to_string()]).is_empty());
    }

    #[test]
    fn whole_doubles_become_integers() {
        assert_eq!(normalize_number(1796694608213.0), Value::from(1796694608213i64));
        assert_eq!(normalize_number(10.5), serde_json::json!(10.5));
    }
}
