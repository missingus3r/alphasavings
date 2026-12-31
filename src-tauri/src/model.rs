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
/// Ajustes que viajan con los datos: un solo documento, `_id` = "app" (fondo de emergencia y su piso).
pub const COLL_SETTINGS: &str = "ajustes";
pub const SETTINGS_ID: &str = "app";
/// Gastos recurrentes (solo del escritorio por ahora: el celular no lee estas colecciones).
pub const COLL_EXPENSES: &str = "gastos";
/// Lo que pasó con un gasto en un mes (pagado con tal monto, o que no se pagó). `_id` = "<gasto>:<AAAA-MM>".
pub const COLL_PAYMENTS: &str = "gastos_pagos";
/// Las listas de tipos y de tarjetas o cuentas de Gastos: un solo documento, `_id` = "listas".
pub const COLL_EXPENSE_LISTS: &str = "gastos_listas";
/// Préstamos. Lo pagado de cada cuota va en `gastos_pagos`, con `expenseId` = "prestamo:<id>".
pub const COLL_LOANS: &str = "prestamos";
pub const EXPENSE_LISTS_ID: &str = "listas";
/// Documentos (recibos, resúmenes de tarjeta…). Los carga un programa aparte: la app los lee y nunca los sube.
pub const COLL_DOCS: &str = "documentos";
/// Los archivos de esos documentos (`_id` = sha256 del contenido). No se sincronizan: se bajan al abrirlos.
pub const COLL_DOC_FILES: &str = "documentos_archivos";
/// Números ya calculados para la pestaña Documentos (sueldo por año, tarjetas por mes, AFAP).
pub const COLL_METRICS: &str = "metricas";

fn uyu() -> String {
    "UYU".into()
}
fn savings() -> String {
    "SAVINGS".into()
}
fn mv_in() -> String {
    "IN".into()
}
fn settings_id() -> String {
    SETTINGS_ID.into()
}
fn fifty() -> f64 {
    50.0
}
fn is_false(b: &bool) -> bool {
    !*b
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
    /// Lugar en la lista (se cambia arrastrando). null = por fecha de creación.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub order: Option<i64>,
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
    /// Retiro que sale del fondo de emergencia: baja solo el fondo, no lo de las metas.
    #[serde(default, skip_serializing_if = "is_false")]
    pub from_emergency: bool,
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
    /// Prioridad (1 = la primera); también es el orden en pantalla.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub order: Option<i64>,
    /// % de los ahorros disponibles (después del fondo de emergencia) que va a esta meta. null = cuenta
    /// todo lo de `accountId` (o de todas las cuentas).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub percent: Option<f64>,
    /// Notas libres. Sin notas no se escribe (el celular no lo conoce).
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub note: String,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Fondo de emergencia (% del total) y su piso (% del objetivo del fondo). Lo visual (tema, ojito,
/// plegados) es de cada equipo y no viaja.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default = "settings_id")]
    pub id: String,
    #[serde(default)]
    pub emergency_pct: f64,
    #[serde(default = "fifty")]
    pub floor_pct: f64,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Un precio que rige desde un mes (así el histórico no cambia si sube la suscripción).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PricePoint {
    /// "AAAA-MM".
    #[serde(default)]
    pub from: String,
    #[serde(default)]
    pub amount: f64,
    #[serde(default = "uyu")]
    pub currency: String,
}

/// Un gasto recurrente: servicio, suscripción, préstamo… con cuándo se paga y con qué.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Expense {
    pub id: String,
    #[serde(default)]
    pub name: String,
    /// Tipo: «Servicios», «Suscripciones», … (texto libre).
    #[serde(default)]
    pub category: String,
    /// El monto vigente (el último de `prices`).
    #[serde(default)]
    pub amount: f64,
    #[serde(default = "uyu")]
    pub currency: String,
    /// Monto aproximado (nafta, la tarjeta…).
    #[serde(default)]
    pub approx: bool,
    /// true = débito automático; false = se paga a mano.
    #[serde(default)]
    pub auto: bool,
    /// Tarjeta o cuenta con la que se paga (texto libre).
    #[serde(default)]
    pub paid_with: String,
    /// Día del mes, como texto: "10", "18-20".
    #[serde(default)]
    pub day: String,
    /// "MONTHLY", "EVENTUAL" o "ONCE".
    #[serde(default = "monthly")]
    pub freq: String,
    /// Meses (1-12) en que se paga. Mensual sin meses = todos.
    #[serde(default)]
    pub months: Vec<i64>,
    /// Desde qué mes cuenta ("AAAA-MM").
    #[serde(default)]
    pub from: String,
    /// Hasta qué mes (incluido); null = sigue.
    #[serde(default)]
    pub until: Option<String>,
    #[serde(default)]
    pub prices: Vec<PricePoint>,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Lo que pasó con un gasto en un mes. Sin registro, vale lo previsto.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Payment {
    pub id: String,
    #[serde(default)]
    pub expense_id: String,
    /// "AAAA-MM".
    #[serde(default)]
    pub month: String,
    /// "PAID" (pagado) o "SKIPPED" (no se pagó este mes).
    #[serde(default = "paid")]
    pub status: String,
    #[serde(default)]
    pub amount: f64,
    #[serde(default = "uyu")]
    pub currency: String,
    /// Cuándo se marcó (ms).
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

/// Tipos y tarjetas o cuentas que se ofrecen al cargar un gasto (se agregan y se quitan).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExpenseLists {
    #[serde(default = "lists_id")]
    pub id: String,
    #[serde(default)]
    pub categories: Vec<String>,
    #[serde(default)]
    pub paid_with: Vec<String>,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Un préstamo: los montos van en su moneda ("UYU", "USD" o "UI"). Cuánto es en pesos lo calcula la interfaz.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Loan {
    pub id: String,
    /// Para qué fue.
    #[serde(default)]
    pub purpose: String,
    #[serde(default)]
    pub bank: String,
    #[serde(default = "uyu")]
    pub currency: String,
    /// Mes en que se pidió y mes de la primera cuota ("AAAA-MM").
    #[serde(default)]
    pub taken: String,
    #[serde(default)]
    pub first: String,
    /// Cuántas cuotas son y cuánto es cada una.
    #[serde(default)]
    pub count: i64,
    #[serde(default)]
    pub installment: f64,
    /// Total pedido (`None` = no se sabe).
    #[serde(default)]
    pub principal: Option<f64>,
    /// Día del mes en que vence.
    #[serde(default = "first_day")]
    pub day: i64,
    /// true = débito automático.
    #[serde(default)]
    pub auto: bool,
    #[serde(default)]
    pub paid_with: String,
    /// Cuotas que ya estaban pagas al cargarlo.
    #[serde(default)]
    pub already_paid: i64,
    /// Cuánto se estima que sube la UI por año, en % (`None` = lo de los últimos 12 meses).
    #[serde(default)]
    pub ui_yearly: Option<f64>,
    /// Gasto fijo que deja de contar en los meses del préstamo.
    #[serde(default)]
    pub replaces: Option<String>,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Un monto de un documento: «Líquido», «Total a pagar»…
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DocAmount {
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub value: f64,
    #[serde(default = "uyu")]
    pub currency: String,
}

/// Un archivo de un documento. `id` = sha256 del contenido, en hexadecimal.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DocFile {
    pub id: String,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub mime: String,
    #[serde(default)]
    pub size: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Doc {
    pub id: String,
    /// "SALARY", "CARD", "AFAP" o "RECEIPT".
    #[serde(default)]
    pub kind: String,
    /// Quién lo emitió.
    #[serde(default)]
    pub entity: String,
    #[serde(default)]
    pub title: String,
    /// "AAAA-MM".
    #[serde(default)]
    pub month: String,
    /// Fecha de pago o vencimiento (ISO), si se conoce.
    #[serde(default)]
    pub date: Option<String>,
    #[serde(default)]
    pub amounts: Vec<DocAmount>,
    #[serde(default)]
    pub files: Vec<DocFile>,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

/// Métricas: cada `id` ("sueldo", "tarjetas", "afap") trae sus propios campos, que solo usa la interfaz.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Metric {
    pub id: String,
    #[serde(default)]
    pub updated_at: i64,
    #[serde(default)]
    pub deleted: bool,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

fn lists_id() -> String {
    EXPENSE_LISTS_ID.into()
}
fn first_day() -> i64 {
    1
}
fn monthly() -> String {
    "MONTHLY".into()
}
fn paid() -> String {
    "PAID".into()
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
synced!(Settings);
synced!(Expense);
synced!(Payment);
synced!(ExpenseLists);
synced!(Loan);
synced!(Doc);
synced!(Metric);

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    #[serde(default)]
    pub accounts: Vec<Account>,
    #[serde(default)]
    pub movements: Vec<Movement>,
    #[serde(default)]
    pub goals: Vec<Goal>,
    #[serde(default)]
    pub settings: Vec<Settings>,
    #[serde(default)]
    pub expenses: Vec<Expense>,
    #[serde(default)]
    pub payments: Vec<Payment>,
    #[serde(default)]
    pub expense_lists: Vec<ExpenseLists>,
    #[serde(default)]
    pub loans: Vec<Loan>,
    /// Copia de lo que hay en Mongo (solo de lectura, ver `COLL_DOCS`).
    #[serde(default)]
    pub documents: Vec<Doc>,
    #[serde(default)]
    pub metrics: Vec<Metric>,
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
        settings: merge_lists(&local.settings, &remote.settings),
        expenses: merge_lists(&local.expenses, &remote.expenses),
        payments: merge_lists(&local.payments, &remote.payments),
        expense_lists: merge_lists(&local.expense_lists, &remote.expense_lists),
        loans: merge_lists(&local.loans, &remote.loans),
        // No se mezclan: `Core::sync` los copia de Mongo cuando cambian.
        documents: local.documents.clone(),
        metrics: local.metrics.clone(),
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
    fn reads_the_phone_0_6_fields() {
        let g: Goal = serde_json::from_value(serde_json::json!({ "id": "g", "order": 2, "percent": 25 })).unwrap();
        assert_eq!(g.order, Some(2));
        assert_eq!(g.percent, Some(25.0));
        assert!(g.extra.is_empty());
        let m: Movement = serde_json::from_value(serde_json::json!({ "id": "m", "kind": "OUT", "fromEmergency": true })).unwrap();
        assert!(m.from_emergency);
        let s: Settings = serde_json::from_value(serde_json::json!({ "_x": 1, "emergencyPct": 20 })).unwrap();
        assert_eq!((s.id.as_str(), s.emergency_pct, s.floor_pct), ("app", 20.0, 50.0));
        // Sin prioridad ni %, no se escriben (el celular los lee como null).
        let back = serde_json::to_value(&serde_json::from_value::<Goal>(serde_json::json!({ "id": "h" })).unwrap()).unwrap();
        assert!(back.get("order").is_none() && back.get("percent").is_none());
    }

    #[test]
    fn expenses_and_payments_defaults() {
        let e: Expense = serde_json::from_value(serde_json::json!({ "id": "e", "name": "Spotify", "amount": 15, "currency": "USD", "months": [1, 7], "prices": [{ "from": "2026-12", "amount": 15 }] })).unwrap();
        assert_eq!((e.freq.as_str(), e.amount, e.months.clone(), e.until.clone()), ("MONTHLY", 15.0, vec![1, 7], None));
        assert_eq!(e.prices[0].currency, "UYU");
        let p: Payment = serde_json::from_value(serde_json::json!({ "id": "e:2026-12", "expenseId": "e", "month": "2026-12", "amount": 15.5 })).unwrap();
        assert_eq!(p.status, "PAID");
        // Un archivo viejo (sin gastos) se sigue leyendo.
        let s: Snapshot = serde_json::from_value(serde_json::json!({ "accounts": [] })).unwrap();
        assert!(s.expenses.is_empty() && s.payments.is_empty() && s.expense_lists.is_empty());
        let l: ExpenseLists = serde_json::from_value(serde_json::json!({ "categories": ["IA"], "paidWith": ["PayPal"] })).unwrap();
        assert_eq!((l.id.as_str(), l.paid_with.clone()), ("listas", vec!["PayPal".to_string()]));
    }

    #[test]
    fn loans_defaults_and_extra_fields() {
        // Un archivo de la 0.8.0 (sin préstamos) se sigue leyendo.
        assert!(serde_json::from_value::<Snapshot>(serde_json::json!({ "accounts": [] })).unwrap().loans.is_empty());
        let l: Loan = serde_json::from_value(serde_json::json!({ "id": "p", "currency": "UI", "first": "2025-01", "count": 36, "installment": 1000.5, "day": 3, "auto": true, "futuro": 1 })).unwrap();
        assert_eq!((l.currency.as_str(), l.count, l.installment, l.day, l.auto, l.principal, l.already_paid), ("UI", 36, 1000.5, 3, true, None, 0));
        let back = serde_json::to_value(&l).unwrap();
        assert_eq!((back["futuro"].clone(), back["principal"].clone(), back["alreadyPaid"].clone()), (Value::from(1), Value::Null, Value::from(0)));
    }

    #[test]
    fn documents_and_metrics_are_optional_and_keep_their_fields() {
        // Un archivo de la 0.6.0 (sin documentos) se sigue leyendo.
        let s: Snapshot = serde_json::from_value(serde_json::json!({ "accounts": [] })).unwrap();
        assert!(s.documents.is_empty() && s.metrics.is_empty());
        let d: Doc = serde_json::from_value(serde_json::json!({ "id": "d", "kind": "CARD", "month": "2026-01", "date": null, "amounts": [{ "label": "Total a pagar", "value": 100 }], "files": [{ "id": "ab", "name": "x.pdf" }] })).unwrap();
        assert_eq!((d.amounts[0].value, d.amounts[0].currency.as_str(), d.files[0].size, d.date.clone()), (100.0, "UYU", 0, None));
        let m: Metric = serde_json::from_value(serde_json::json!({ "id": "sueldo", "years": [{ "year": 2025 }] })).unwrap();
        assert_eq!(serde_json::to_value(&m).unwrap()["years"][0]["year"], 2025);
    }

    #[test]
    fn whole_doubles_become_integers() {
        assert_eq!(normalize_number(1796694608213.0), Value::from(1796694608213i64));
        assert_eq!(normalize_number(10.5), serde_json::json!(10.5));
    }
}
