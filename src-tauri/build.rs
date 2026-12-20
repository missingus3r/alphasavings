/// Commit y fecha de compilación, para la versión del pie ("0.5.4 · 6c20fe7+"). El "+" marca que había cambios sin
/// commitear al compilar. Sin git (una copia sin .git), el commit queda vacío.
fn build_info() {
    let manifest = std::env::var("CARGO_MANIFEST_DIR").unwrap();
    let repo = std::path::Path::new(&manifest).parent().unwrap().to_path_buf();
    let git = |args: &[&str]| {
        std::process::Command::new("git")
            .current_dir(&repo)
            .args(args)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
    };
    // `--exclude=*`: solo el hash, sin el nombre del tag adelante.
    let commit = git(&["describe", "--always", "--dirty=+", "--exclude=*"]).unwrap_or_default();
    let built = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    println!("cargo:rustc-env=ALPHASAVINGS_COMMIT={commit}");
    println!("cargo:rustc-env=ALPHASAVINGS_BUILT={built}");
    for f in [".git/HEAD", ".git/index"] {
        println!("cargo:rerun-if-changed={}", repo.join(f).display());
    }
}

fn main() {
    build_info();
    tauri_build::build()
}
