//! Sync de punta a punta contra Mongo real, en una base propia, `ahorros_test_sync`: la borra entera al empezar
//! y al terminar (nunca `ahorros`, ni `ahorros_test`, que tiene los datos inventados de las capturas).
//! No corre con `cargo test` común: `cargo test --test sync_e2e -- --ignored`.
//! Usa la URI del System Dashboard (o `ALPHASAVINGS_MONGO_URI`).

use alphasavings_lib::config;
use alphasavings_lib::core::Core;
use mongodb::bson::doc;
use serde_json::json;

const TEST_DB: &str = "ahorros_test_sync";

fn account(id: &str, bank: &str, t: i64) -> serde_json::Value {
    json!({ "id": id, "bank": bank, "number": "001", "currency": "UYU", "createdAt": t, "updatedAt": t, "deleted": false,
            "kind": "TERM", "rate": 5.5, "startDate": "2026-12-01", "endDate": "2027-06-01" })
}

#[tokio::test]
#[ignore]
async fn two_pcs_and_a_phone_stay_in_sync() {
    std::env::set_var("ALPHASAVINGS_DB", TEST_DB);
    let uri = std::env::var("ALPHASAVINGS_MONGO_URI").ok().or_else(|| config::dashboard_config_path().and_then(|p| config::dashboard_uri(&p))).expect("sin URI");
    let uri = config::with_db(&uri, TEST_DB);
    std::env::set_var("ALPHASAVINGS_MONGO_URI", &uri);
    let db = alphasavings_lib::db::connect(&uri, TEST_DB).await.unwrap();
    assert_eq!(db.name(), TEST_DB);
    db.drop().await.unwrap();

    let (da, dbb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let a = Core::new(da.path().to_path_buf(), None);
    let b = Core::new(dbb.path().to_path_buf(), None);

    // PC A carga una cuenta y sincroniza; PC B la recibe.
    a.put("cuentas", account("c1", "BROU", 1000)).unwrap();
    assert_eq!(a.sync().await.0.state, "ok");
    let (st, snap) = b.sync().await;
    assert_eq!(st.state, "ok", "{:?}", st.reason);
    let got = &snap.unwrap().accounts[0];
    assert_eq!((got.bank.as_str(), got.kind.as_str(), got.rate), ("BROU", "TERM", 5.5));

    // B la edita (más nueva) → A la recibe.
    b.put("cuentas", account("c1", "BROU editada", 2000)).unwrap();
    b.sync().await;
    a.sync().await;
    assert_eq!(a.snapshot().accounts[0].bank, "BROU editada");

    // "El celular" (otro programa) escribe con números Double: se lee igual.
    db.collection::<mongodb::bson::Document>("movimientos")
        .insert_one(doc! { "_id": "m1", "id": "m1", "accountId": "c1", "amount": 500.0, "kind": "IN", "at": 1796694608213.0_f64, "note": "", "updatedAt": 1796694608213.0_f64, "deleted": false })
        .await
        .unwrap();
    a.sync().await;
    assert_eq!(a.snapshot().movements.len(), 1);
    assert_eq!(a.snapshot().movements[0].at, 1796694608213);

    // Un documento que no se entiende no se pisa aunque el local tenga uno con ese id más nuevo.
    db.collection::<mongodb::bson::Document>("metas").insert_one(doc! { "_id": "g1", "id": "g1", "target": "no es número", "updatedAt": 1_i64 }).await.unwrap();
    a.put("metas", json!({ "id": "g1", "name": "Viaje", "target": 1000.0, "currency": "USD", "deadline": "2027-06-30", "accountId": null, "createdAt": 5, "updatedAt": 5 })).unwrap();
    a.sync().await;
    let raw = db.collection::<mongodb::bson::Document>("metas").find_one(doc! { "_id": "g1" }).await.unwrap().unwrap();
    assert_eq!(raw.get_str("target").unwrap(), "no es número");

    // Campos del celular 0.6: prioridad, % por meta, retiro del fondo y la colección `ajustes`.
    db.collection::<mongodb::bson::Document>("metas")
        .insert_one(doc! { "_id": "g2", "id": "g2", "name": "Auto", "target": 12000.0, "currency": "UYU", "deadline": "2027-12-01", "createdAt": 1_i64, "updatedAt": 10_i64, "order": 1_i32, "percent": 40.0 })
        .await
        .unwrap();
    db.collection::<mongodb::bson::Document>("ajustes").insert_one(doc! { "_id": "app", "id": "app", "emergencyPct": 20.0, "floorPct": 50.0, "updatedAt": 10_i64 }).await.unwrap();
    a.sync().await;
    let g2 = a.snapshot().goals.into_iter().find(|g| g.id == "g2").unwrap();
    assert_eq!((g2.order, g2.percent), (Some(1), Some(40.0)));
    assert_eq!(a.snapshot().settings[0].emergency_pct, 20.0);
    // La PC cambia el fondo y lo sube; un retiro del fondo viaja con su marca.
    a.put("ajustes", json!({ "id": "app", "emergencyPct": 30.0, "floorPct": 60.0, "updatedAt": 20 })).unwrap();
    a.put("movimientos", json!({ "id": "m2", "accountId": "c1", "amount": -50.0, "kind": "OUT", "at": 30, "updatedAt": 30, "fromEmergency": true })).unwrap();
    a.sync().await;
    let raw = db.collection::<mongodb::bson::Document>("ajustes").find_one(doc! { "_id": "app" }).await.unwrap().unwrap();
    assert_eq!((raw.get_f64("emergencyPct").unwrap(), raw.get_f64("floorPct").unwrap()), (30.0, 60.0));
    let raw = db.collection::<mongodb::bson::Document>("movimientos").find_one(doc! { "_id": "m2" }).await.unwrap().unwrap();
    assert!(raw.get_bool("fromEmergency").unwrap());
    b.sync().await;
    assert_eq!(b.snapshot().settings[0].floor_pct, 60.0);

    // Borrar viaja como versión nueva con deleted: true.
    let mut del = account("c1", "BROU editada", 3000);
    del["deleted"] = json!(true);
    a.put("cuentas", del).unwrap();
    a.sync().await;
    b.sync().await;
    assert!(b.snapshot().accounts[0].deleted);

    // Gastos: se bajan solo si cambiaron; lo que agrega otro programa, lo editado en una PC y lo borrado llegan igual.
    let expenses = db.collection::<mongodb::bson::Document>("gastos");
    let buy = |id: &str, t: i64| doc! { "_id": id, "id": id, "name": "Compra", "category": "Súper", "amount": 100.0, "currency": "UYU", "freq": "ONCE", "from": "2025-03", "until": "2025-03", "source": "tarjetas", "createdAt": t, "updatedAt": t, "deleted": false };
    expenses.insert_many([buy("t1", 10), buy("t2", 10)]).await.unwrap();
    assert_eq!(a.sync().await.1.unwrap().expenses.len(), 2);
    b.sync().await;
    assert!(a.sync().await.1.is_none(), "sin cambios no hay nada nuevo");
    let mut edited = serde_json::to_value(a.snapshot().expenses.iter().find(|e| e.id == "t1").unwrap()).unwrap();
    assert_eq!(edited["source"], "tarjetas");
    edited["name"] = json!("Compra corregida");
    edited["updatedAt"] = json!(20);
    a.put("gastos", edited.clone()).unwrap();
    a.sync().await;
    let raw_t1 = expenses.find_one(doc! { "_id": "t1" }).await.unwrap().unwrap();
    assert_eq!((raw_t1.get_str("name").unwrap(), raw_t1.get_str("source").unwrap()), ("Compra corregida", "tarjetas"));
    assert_eq!(b.sync().await.1.unwrap().expenses.iter().find(|e| e.id == "t1").unwrap().name, "Compra corregida");
    edited["deleted"] = json!(true);
    edited["updatedAt"] = json!(30);
    b.put("gastos", edited).unwrap();
    b.sync().await;
    assert!(a.sync().await.1.unwrap().expenses.iter().find(|e| e.id == "t1").unwrap().deleted);

    // Préstamos: viajan de una PC a la otra, y lo que otro programa agregue a un préstamo no se pierde.
    a.put("prestamos", json!({ "id": "p1", "purpose": "Moto", "bank": "Banco Uno", "currency": "UI", "taken": "2025-01", "first": "2025-02", "count": 36, "installment": 1000.5, "principal": null, "day": 3, "auto": true, "updatedAt": 10 })).unwrap();
    a.sync().await;
    let loans = db.collection::<mongodb::bson::Document>("prestamos");
    loans.update_one(doc! { "_id": "p1" }, doc! { "$set": { "principal": 30000.0, "delCelular": "sí", "updatedAt": 20_i64 } }).await.unwrap();
    let p1 = b.sync().await.1.unwrap().loans.into_iter().find(|l| l.id == "p1").unwrap();
    assert_eq!((p1.count, p1.installment, p1.principal, p1.day), (36, 1000.5, Some(30000.0), 3));
    let mut edited = serde_json::to_value(&p1).unwrap();
    edited["purpose"] = json!("Moto nueva");
    edited["updatedAt"] = json!(30);
    b.put("prestamos", edited).unwrap();
    b.sync().await;
    let raw = loans.find_one(doc! { "_id": "p1" }).await.unwrap().unwrap();
    assert_eq!((raw.get_str("purpose").unwrap(), raw.get_str("delCelular").unwrap()), ("Moto nueva", "sí"));
    assert_eq!(a.sync().await.1.unwrap().loans[0].purpose, "Moto nueva");

    // Documentos: los carga otro programa; la app los copia, no los sube, y baja el archivo al abrirlo.
    let content = b"%PDF-1.4 de prueba".to_vec();
    let id = alphasavings_lib::documents::sha256(&content);
    let raw = |id: &str, data: &[u8]| doc! { "_id": id, "mime": "application/pdf", "data": mongodb::bson::Binary { subtype: mongodb::bson::spec::BinarySubtype::Generic, bytes: data.to_vec() } };
    let files = db.collection::<mongodb::bson::Document>("documentos_archivos");
    let bad = "0".repeat(64);
    files.insert_one(raw(&id, &content)).await.unwrap();
    files.insert_one(raw(&bad, b"otra cosa")).await.unwrap();
    let docs = db.collection::<mongodb::bson::Document>("documentos");
    let one = |t: i64, title: &str| doc! { "_id": "d1", "id": "d1", "kind": "SALARY", "title": title, "month": "2026-01", "amounts": [{ "label": "Líquido", "value": 1000.0, "currency": "UYU" }],
        "files": [{ "id": id.as_str(), "name": "Recibo, enero.pdf", "mime": "application/pdf", "size": 18_i32 }, { "id": bad.as_str(), "name": "roto.pdf", "mime": "application/pdf", "size": 9_i32 }], "updatedAt": t, "deleted": false };
    docs.insert_one(one(10, "Sueldo")).await.unwrap();
    db.collection::<mongodb::bson::Document>("metricas").insert_one(doc! { "_id": "sueldo", "id": "sueldo", "years": [{ "year": 2026_i32, "net": 1000.0 }], "updatedAt": 10_i64 }).await.unwrap();
    let snap = a.sync().await.1.expect("llegaron documentos");
    assert_eq!((snap.documents.len(), snap.documents[0].title.as_str(), snap.metrics.len()), (1, "Sueldo", 1));
    assert_eq!(snap.accounts.len(), 1, "lo demás sigue igual");
    assert!(a.sync().await.1.is_none(), "sin cambios no se vuelve a bajar");
    let path = a.document_file(&id).await.unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), content);
    std::fs::write(&path, b"pisado").unwrap();
    assert_eq!(std::fs::read(a.document_file(&id).await.unwrap()).unwrap(), content, "una copia local rota se baja de nuevo");
    assert!(a.document_file(&bad).await.unwrap_err().contains("no coincide"));
    assert!(a.document_file(&"1".repeat(64)).await.is_err(), "solo archivos de documentos conocidos");
    docs.replace_one(doc! { "_id": "d1" }, one(20, "Sueldo corregido")).await.unwrap();
    assert_eq!(a.sync().await.1.unwrap().documents[0].title, "Sueldo corregido");
    docs.delete_one(doc! { "_id": "d1" }).await.unwrap();
    assert!(a.sync().await.1.unwrap().documents.is_empty());
    assert_eq!(docs.count_documents(doc! {}).await.unwrap(), 0, "la app no vuelve a subir lo que se sacó de la base");

    db.drop().await.unwrap();
}
