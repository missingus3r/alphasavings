#!/usr/bin/env bash
# Saca una versión nueva de AlphaSavings para Linux (AppImage y .deb), la instala para este usuario
# (~/.local/share/AlphaSavings/versiones/<versión>/AlphaSavings.AppImage, con su entrada en el menú)
# y la publica en app-versions. El equivalente de build-release.bat en Windows.
#   ./build-release.sh            0.5.0 → 0.5.1 (parche)
#   ./build-release.sh --minor    0.5.0 → 0.6.0
#   ./build-release.sh --misma    recompila la misma versión sin publicar
#
# Requisitos (Debian/Ubuntu): ver «Linux» en el README (webkit2gtk 4.1, Rust estable, Node 22+).
set -euo pipefail
cd "$(dirname "$0")"
exec node scripts/release.mjs "$@"
