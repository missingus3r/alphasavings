#!/usr/bin/env bash
# Compila AlphaSavings para Linux (AppImage y .deb) y la instala para este usuario:
#   ~/.local/share/AlphaSavings/versiones/<versión>/AlphaSavings.AppImage
# con su entrada en el menú de aplicaciones. El equivalente de build-release.bat en Windows.
#
# Requisitos (Debian/Ubuntu): ver «Linux» en el README (webkit2gtk 4.1, Rust estable, Node 22+).
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"

[ -d node_modules ] || npm ci
npx tauri build --bundles appimage,deb

version=$(node -p "require('./package.json').version")
bundle=src-tauri/target/release/bundle
appimage=$(ls "$bundle"/appimage/*.AppImage | head -1)
deb=$(ls "$bundle"/deb/*.deb | head -1)

dest="$HOME/.local/share/AlphaSavings/versiones/$version"
mkdir -p "$dest"
cp "$appimage" "$dest/AlphaSavings.AppImage"
chmod +x "$dest/AlphaSavings.AppImage"

icons="$HOME/.local/share/icons/hicolor/128x128/apps"
mkdir -p "$icons" "$HOME/.local/share/applications"
cp src-tauri/icons/128x128.png "$icons/alphasavings.png"
cat > "$HOME/.local/share/applications/alphasavings.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=AlphaSavings
Comment=Ahorros, metas y gastos sincronizados con el celular
Exec="$dest/AlphaSavings.AppImage"
Icon=alphasavings
Categories=Office;Finance;
Terminal=false
EOF
command -v update-desktop-database >/dev/null && update-desktop-database "$HOME/.local/share/applications" || true

echo
echo "Listo: AlphaSavings $version"
echo "  AppImage (instalada para este usuario): $dest/AlphaSavings.AppImage"
echo "  Paquete .deb para otras máquinas:       $deb"
