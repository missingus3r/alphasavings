//! Mongo: conexión, prueba de conexión (ping) y lectura/escritura de las tres colecciones.

use crate::model::{normalize_number, Account, Expense, ExpenseLists, Goal, Loan, Movement, Payment, Settings, Snapshot, COLL_ACCOUNTS, COLL_EXPENSES, COLL_EXPENSE_LISTS, COLL_GOALS, COLL_LOANS, COLL_MOVEMENTS, COLL_PAYMENTS, COLL_SETTINGS};
use futures_util::TryStreamExt;
use mongodb::bson::{self, doc, Bson, Document};
use mongodb::error::ErrorKind;
use mongodb::options::{ClientOptions, ReplaceOptions};
use mongodb::{Client, Database};
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{Map, Value};
use std::time::{Duration, Instant};

pub const TIMEOUT: Duration = Duration::from_secs(8);

pub async fn connect(uri: &str, db: &str) -> Result<Database, String> {
    let mut opts = ClientOptions::parse(uri).await.map_err(|e| describe(&e))?;
    opts.server_selection_timeout = Some(TIMEOUT);
    opts.connect_timeout = Some(TIMEOUT);
    opts.app_name = Some("AlphaSavings".into());
    let client = Client::with_options(opts).map_err(|e| describe(&e))?;
    Ok(client.database(db))
}

/// Latencia de un `ping` en ms, o el motivo del error en palabras simples. El ping anda sin usuario:
/// después se listan las colecciones, que sí piden permiso de lectura, así una URI sin usuario y
/// contraseña no queda como "conecta".
pub async fn ping(db: &Database) -> Result<u64, String> {
    let t0 = Instant::now();
    tokio::time::timeout(TIMEOUT * 2, db.run_command(doc! { "ping": 1 }))
        .await
        .map_err(|_| "Mongo no respondió a tiempo".to_string())?
        .map_err(|e| describe(&e))?;
    let ms = t0.elapsed().as_millis() as u64;
    tokio::time::timeout(TIMEOUT * 2, db.run_command(doc! { "listCollections": 1, "nameOnly": true, "authorizedCollections": true }))
        .await
        .map_err(|_| "Mongo no respondió a tiempo".to_string())?
        .map_err(|e| describe(&e))?;
    Ok(ms)
}

/// Prueba una URI desde cero (sin tocar la conexión en uso).
pub async fn test_uri(uri: &str, db: &str) -> Result<u64, String> {
    let d = connect(uri, db).await?;
    ping(&d).await
}

/// El error del driver, en palabras: usuario/contraseña, DNS, IP no permitida, tiempo agotado o URI mal escrita.
pub fn describe(e: &mongodb::error::Error) -> String {
    let msg = e.to_string();
    if is_unauthorized(&msg) {
        return "conecta, pero falta el usuario y la contraseña en la URI (mongodb+srv://USUARIO:CONTRASEÑA@…)".into();
    }
    match e.kind.as_ref() {
        ErrorKind::Authentication { .. } => "usuario o contraseña de Mongo rechazados".into(),
        ErrorKind::DnsResolve { .. } => NOT_FOUND.into(),
        ErrorKind::InvalidArgument { message, .. } => format!("la URI no es válida: {}", short(message)),
        ErrorKind::ServerSelection { .. } => classify_selection(&msg),
        _ if msg.contains("auth") || msg.contains("Authentication") => "usuario o contraseña de Mongo rechazados".into(),
        _ => short(&msg),
    }
}

const NOT_FOUND: &str = "no se encontró el servidor (revisá la dirección del cluster o la conexión a internet)";

/// Sin usuario o con permisos que no alcanzan: Mongo contesta "Unauthorized" / "requires authentication" (código 13).
fn is_unauthorized(msg: &str) -> bool {
    msg.contains("Unauthorized") || msg.contains("requires authentication") || msg.contains("code 13")
}

/// Atlas corta el TLS a las IP fuera de su lista de acceso: el driver lo ve como servidores que no responden.
/// Un servidor que no existe también llega como "server selection timeout", con el error de DNS adentro
/// del texto: eso se revisa primero (como en el celular desde la 0.3.1).
pub fn classify_selection(msg: &str) -> String {
    let m = msg.to_lowercase();
    const DNS: [&str; 7] = ["no such host", "lookup address", "name or service not known", "nodename nor servname", "unknownhost", "dns error", "no address associated"];
    if DNS.iter().any(|k| m.contains(k)) {
        NOT_FOUND.into()
    } else if ["tls", "handshake", "connection reset", "closed", "forcibly", "eof"].iter().any(|k| m.contains(k)) {
        "Atlas no acepta esta IP (agregala en Network Access)".into()
    } else {
        "Mongo no respondió a tiempo".into()
    }
}

fn short(s: &str) -> String {
    let s = s.trim();
    if s.chars().count() > 160 { format!("{}…", s.chars().take(160).collect::<String>()) } else { s.into() }
}

/// Documento de Mongo → JSON del modelo (enteros guardados como Double pasan a entero).
pub fn bson_to_json(b: &Bson) -> Value {
    match b {
        Bson::Double(d) => normalize_number(*d),
        Bson::Int32(i) => Value::from(*i as i64),
        Bson::Int64(i) => Value::from(*i),
        Bson::String(s) => Value::String(s.clone()),
        Bson::Boolean(v) => Value::Bool(*v),
        Bson::Null | Bson::Undefined => Value::Null,
        Bson::Array(a) => Value::Array(a.iter().map(bson_to_json).collect()),
        Bson::Document(d) => Value::Object(d.iter().map(|(k, v)| (k.clone(), bson_to_json(v))).collect::<Map<_, _>>()),
        Bson::DateTime(t) => Value::from(t.timestamp_millis()),
        Bson::ObjectId(o) => Value::String(o.to_hex()),
        Bson::Decimal128(d) => d.to_string().parse::<f64>().map(normalize_number).unwrap_or(Value::Null),
        other => Value::String(other.to_string()),
    }
}

/// Lo leído de una colección: lo que se entendió y los ids de lo que no (eso no se pisa nunca).
pub struct Read<T> {
    pub items: Vec<T>,
    pub unreadable: Vec<String>,
}

pub fn decode_docs<T: DeserializeOwned>(docs: Vec<Document>) -> Read<T> {
    let mut out = Read { items: vec![], unreadable: vec![] };
    for mut d in docs {
        let id = d.get("_id").map(|v| match v {
            Bson::String(s) => s.clone(),
            other => other.to_string(),
        });
        d.remove("_id");
        // El documento de ajustes puede no traer `id`: es su `_id`.
        if !d.contains_key("id") {
            if let Some(id) = &id {
                d.insert("id", id.clone());
            }
        }
        match serde_json::from_value::<T>(bson_to_json(&Bson::Document(d))) {
            Ok(x) => out.items.push(x),
            Err(e) => {
                eprintln!("[sync] no se pudo leer {id:?}: {e}");
                if let Some(id) = id {
                    out.unreadable.push(id);
                }
            }
        }
    }
    out
}

pub fn encode_doc<T: Serialize>(id: &str, item: &T) -> Result<Document, String> {
    let mut d = bson::to_document(item).map_err(|e| e.to_string())?;
    d.insert("_id", id);
    Ok(d)
}

async fn read_coll<T: DeserializeOwned + Send + Sync>(db: &Database, name: &str) -> Result<Read<T>, String> {
    let docs: Vec<Document> = db.collection::<Document>(name).find(doc! {}).await.map_err(|e| describe(&e))?.try_collect().await.map_err(|e| describe(&e))?;
    Ok(decode_docs(docs))
}

pub struct Remote {
    pub snap: Snapshot,
    pub unreadable: Vec<String>,
}

/// Lee todo. Los gastos son miles (histórico de las tarjetas) y la sync corre cada 2 minutos: se bajan solo si
/// cambiaron; si no, lo de Mongo es lo mismo que `local`.
pub async fn read_all(db: &Database, local: &Snapshot) -> Result<Remote, String> {
    let a = read_coll::<Account>(db, COLL_ACCOUNTS).await?;
    let m = read_coll::<Movement>(db, COLL_MOVEMENTS).await?;
    let g = read_coll::<Goal>(db, COLL_GOALS).await?;
    let s = read_coll::<Settings>(db, COLL_SETTINGS).await?;
    let e = read_if_changed::<Expense>(db, COLL_EXPENSES, &local.expenses).await?.unwrap_or_else(|| Read { items: local.expenses.clone(), unreadable: vec![] });
    let p = read_coll::<Payment>(db, COLL_PAYMENTS).await?;
    let l = read_coll::<ExpenseLists>(db, COLL_EXPENSE_LISTS).await?;
    let loans = read_coll::<Loan>(db, COLL_LOANS).await?;
    let mut unreadable = a.unreadable;
    unreadable.extend(m.unreadable);
    unreadable.extend(g.unreadable);
    unreadable.extend(s.unreadable);
    unreadable.extend(e.unreadable);
    unreadable.extend(p.unreadable);
    unreadable.extend(l.unreadable);
    unreadable.extend(loans.unreadable);
    Ok(Remote { snap: Snapshot { accounts: a.items, movements: m.items, goals: g.items, settings: s.items, expenses: e.items, payments: p.items, expense_lists: l.items, loans: loans.items, ..Default::default() }, unreadable })
}

/// Cuántos documentos hay y la suma de sus `updatedAt`: si coincide con lo local, no cambió nada.
pub fn fingerprint<T: crate::model::Synced>(items: &[T]) -> (i64, i64) {
    (items.len() as i64, items.iter().map(|x| x.updated_at()).sum())
}

/// Baja una colección entera solo si cambió (la sync corre cada 2 minutos). `None` = igual que lo local.
async fn read_if_changed<T: DeserializeOwned + Send + Sync + crate::model::Synced>(db: &Database, name: &str, local: &[T]) -> Result<Option<Read<T>>, String> {
    let sum = vec![doc! { "$group": { "_id": null, "n": { "$sum": 1 }, "t": { "$sum": "$updatedAt" } } }];
    let found: Vec<Document> = db.collection::<Document>(name).aggregate(sum).await.map_err(|e| describe(&e))?.try_collect().await.map_err(|e| describe(&e))?;
    let int = |k: &str| found.first().and_then(|d| d.get(k)).and_then(|v| bson_to_json(v).as_i64()).unwrap_or(0);
    if (int("n"), int("t")) == fingerprint(local) {
        return Ok(None);
    }
    Ok(Some(read_coll::<T>(db, name).await?))
}

/// Copia de solo lectura de una colección. `None` = igual que lo local.
pub async fn mirror<T: DeserializeOwned + Send + Sync + crate::model::Synced>(db: &Database, name: &str, local: &[T]) -> Result<Option<Vec<T>>, String> {
    Ok(read_if_changed(db, name, local).await?.map(|r| r.items))
}

/// El contenido de un archivo de `documentos_archivos`.
pub async fn file(db: &Database, id: &str) -> Result<Vec<u8>, String> {
    let d = db.collection::<Document>(crate::model::COLL_DOC_FILES).find_one(doc! { "_id": id }).await.map_err(|e| describe(&e))?.ok_or("el archivo no está en la base")?;
    d.get_binary_generic("data").cloned().map_err(|_| "el archivo está mal guardado en la base".to_string())
}

/// Sube cada cosa con ReplaceOne + upsert (`_id` = id).
pub async fn push<T: Serialize + crate::model::Synced>(db: &Database, coll: &str, items: &[T]) -> Result<(), String> {
    let c = db.collection::<Document>(coll);
    for x in items {
        let d = encode_doc(x.id(), x)?;
        c.replace_one(doc! { "_id": x.id() }, d).with_options(ReplaceOptions::builder().upsert(true).build()).await.map_err(|e| describe(&e))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_numbers_written_by_node_and_skips_bad_docs() {
        let docs = vec![
            doc! { "_id": "a", "id": "a", "bank": "BROU", "currency": "USD", "createdAt": 1796694530225.0_f64, "updatedAt": 1796694608213_i64, "deleted": false, "rate": 4_i32 },
            doc! { "_id": "b", "id": "b", "bank": 5_i32 },
        ];
        let r = decode_docs::<Account>(docs);
        assert_eq!(r.items.len(), 1);
        let a = &r.items[0];
        assert_eq!(a.created_at, 1796694530225);
        assert_eq!(a.updated_at, 1796694608213);
        assert_eq!(a.rate, 4.0);
        assert_eq!(a.kind, "SAVINGS");
        assert_eq!(r.unreadable, vec!["b".to_string()]);
    }

    #[test]
    fn writes_longs_as_int64_and_amounts_as_double() {
        let m: Movement = serde_json::from_value(serde_json::json!({ "id": "m", "accountId": "a", "amount": 1000.0, "kind": "IN", "at": 1796694530225_i64, "updatedAt": 1796694530225_i64 })).unwrap();
        let d = encode_doc("m", &m).unwrap();
        assert_eq!(d.get("_id"), Some(&Bson::String("m".into())));
        assert!(matches!(d.get("at"), Some(Bson::Int64(_))));
        assert!(matches!(d.get("amount"), Some(Bson::Double(_))));
        assert_eq!(d.get("note"), Some(&Bson::String(String::new())));
    }

    #[test]
    fn selection_errors_in_plain_words() {
        assert!(classify_selection("Server selection timeout: ... TLS handshake eof").contains("IP"));
        assert!(classify_selection("Server selection timeout: No available servers").contains("a tiempo"));
        // El texto real del driver en Windows con un host que no existe.
        let unknown = "Kind: Server selection timeout: No available servers. Topology: { Type: Unknown, Servers: [ { Address: host-que-no-existe.invalid:27017, Type: Unknown, Error: Kind: I/O error: No such host is known. (os error 11001), labels: {}, source: None, server response: None } ] }";
        assert!(classify_selection(unknown).contains("no se encontró el servidor"));
        // En Linux, con la conexión cortada al final del texto: igual es DNS.
        assert!(classify_selection("Server selection timeout: failed to lookup address information: Name or service not known; connection closed").contains("no se encontró"));
        assert!(is_unauthorized("Command failed (Unauthorized): command listCollections requires authentication"));
    }
}
