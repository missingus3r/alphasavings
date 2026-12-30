//! Los archivos de la pestaña Documentos en esta PC: dónde se guarda cada uno y con qué se abre.

use crate::commands::CoreState;
use crate::model::DocFile;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::State;

pub fn sha256(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// Solo se abren estos tipos: la extensión sale de acá y no del nombre, así nunca se ejecuta nada.
fn extension(mime: &str) -> Option<&'static str> {
    Some(match mime {
        "application/pdf" => "pdf",
        "image/jpeg" => "jpg",
        "image/png" => "png",
        "text/csv" => "csv",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" => "xlsx",
        _ => return None,
    })
}

/// El nombre sin extensión, con letras, números, espacios, «-», «_» y paréntesis (explorer.exe corta los
/// argumentos en las comas).
fn safe_stem(name: &str) -> String {
    let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
    let clean: String = stem.chars().map(|c| if c.is_alphanumeric() || " -_()".contains(c) { c } else { '_' }).take(80).collect();
    let clean = clean.trim();
    if clean.is_empty() { "documento".into() } else { clean.into() }
}

/// `<carpeta de datos>/documentos/<sha256 corto>/<nombre>.<ext>`.
pub fn local_path(base: &Path, f: &DocFile) -> Result<PathBuf, String> {
    if f.id.len() != 64 || !f.id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)) {
        return Err("el archivo tiene un identificador inválido".into());
    }
    let ext = extension(&f.mime).ok_or_else(|| format!("no se abren archivos de tipo «{}»", f.mime))?;
    Ok(base.join("documentos").join(&f.id[..16]).join(format!("{}.{ext}", safe_stem(&f.name))))
}

/// Abre un archivo con el programa de siempre (el visor de PDF, de fotos…). La primera vez lo baja.
#[tauri::command]
pub async fn open_document(core: State<'_, CoreState>, id: String) -> Result<(), String> {
    let path = core.document_file(&id).await?;
    let opener = if cfg!(windows) { "explorer.exe" } else { "xdg-open" };
    std::process::Command::new(opener).arg(&path).spawn().map(|_| ()).map_err(|e| format!("{opener}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(id: &str, name: &str, mime: &str) -> DocFile {
        DocFile { id: id.into(), name: name.into(), mime: mime.into(), size: 1 }
    }

    #[test]
    fn known_hash() {
        assert_eq!(sha256(b"abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    }

    #[test]
    fn paths_stay_inside_the_folder_and_never_run_anything() {
        let id = sha256(b"abc");
        let base = Path::new("datos");
        let dir = base.join("documentos").join(&id[..16]);
        let path = |name: &str, mime: &str| local_path(base, &file(&id, name, mime));
        assert_eq!(path("Recibo, enero.pdf", "application/pdf").unwrap(), dir.join("Recibo_ enero.pdf"));
        assert_eq!(path("../../malo.exe", "application/pdf").unwrap(), dir.join("______malo.pdf"));
        assert_eq!(path("", "image/png").unwrap(), dir.join("documento.png"));
        assert!(path("x.exe", "application/x-msdownload").is_err());
        assert!(local_path(base, &file("../otra", "x.pdf", "application/pdf")).is_err());
        assert!(local_path(base, &file(&"é".repeat(32), "x.pdf", "application/pdf")).is_err());
    }
}
