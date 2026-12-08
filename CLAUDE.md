# AlphaSavings

Ahorros (cajas de ahorro, plazos fijos, inversiones y metas) en la AlphaSuite: Tauri 2 + Rust + SolidJS + Vite, como AlphaMarkets. Solo en español, sin i18n. Es la parte de ahorros de la app Android y comparte con ella los datos: la misma base Mongo `ahorros`, las mismas colecciones y los mismos campos.

## Estructura

- `src/calc.ts`: todas las cuentas (saldo, % del último movimiento, historial, plazo fijo, inversión, conversión, total, metas, formato uruguayo, `parseAmount`, enmascarar URI). Es un calco de `Calc.kt` del celular: si cambia uno, cambiar el otro. Tests en `src/calc.test.ts`.
- `src/store.ts`: estado de la interfaz, ediciones (`put` a Rust) y cotización del dólar (localStorage, cada 6 h).
- `src/Home.tsx`, `src/Dialogs.tsx`, `src/Settings.tsx`, `src/TitleBar.tsx`: la interfaz. `src/themes.ts`: temas planos.
- `src-tauri/src/model.rs`: modelo + mezcla (gana `updatedAt` mayor; a igualdad, lo local) + `to_push` (nunca pisa ids ilegibles).
- `src-tauri/src/db.rs`: Mongo (conectar, ping, leer, subir) y errores en palabras simples.
- `src-tauri/src/config.rs`: de dónde sale la URI y `with_db`/`mask`.
- `src-tauri/src/core.rs`: copia local `ahorros.json` (escritura atómica) y la sync. `commands.rs`: comandos. `lib.rs`: ventana, sync al abrir, cada 2 min y al cerrar.
- `icon/alphasavings.svg`: fuente única del ícono (`npx tauri icon icon/alphasavings.svg -o src-tauri/icons`, después borrar `icons/android` e `icons/ios`). Colores: fondo #12372A, barras #3DDC97, moneda #F2C14E.

## Cómo se corre

Rust no está en el PATH de esta PC: anteponer `PATH="$HOME/.cargo/bin:$PATH"` en Git Bash.

- Desarrollo: `npx tauri dev` (Vite en el 1450, fijo). Con CDP para capturas: `npx tauri dev -- -- --cdp-port 9351` y `node scripts/cdp.mjs shot x.png` / `eval "<js>"` (`CDP_PORT`, por defecto 9351). En dev, `window.__as` expone `data`, `setData` y `setDialog`.
- **Para probar con datos, siempre `ALPHASAVINGS_DB=ahorros_test`**: nunca escribir datos de prueba en `ahorros` (leer está bien). Con otra base, la copia local va a una subcarpeta con ese nombre, así lo de prueba no sube a `ahorros` cuando se abre la app de verdad.
- Tests: `npm test`, `npm run typecheck`, `cd src-tauri && cargo test`. Sync de punta a punta contra Mongo (en `ahorros_test`, la borra al empezar y al terminar): `cargo test --test sync_e2e -- --ignored`.
- Release: `build-release.bat` (CRLF) → `npx tauri build --no-bundle` + `scripts/install.mjs`, que copia el exe a `%LOCALAPPDATA%\AlphaSavings\versiones\<v>` (si esa versión está abierta, a `<v>-<fecha>`) y crea o actualiza el acceso directo «AlphaSavings <v>» del escritorio.

## URI de Mongo

Orden: `ALPHASAVINGS_MONGO_URI` (pruebas) → la guardada en Ajustes (`config.json` en `%LOCALAPPDATA%\io.github.missingus3r.alphasavings`) → `financesMongoUri` de `%USERPROFILE%\Desktop\system_dashboard_widget\config.json`. La base es siempre `ahorros` aunque la URI traiga otra (`with_db`). Nunca copiar la URI al repo.

Ajustes: «Probar conexión» (con lo escrito, o con la que está en uso) da OK + ms o el motivo; «Guardar y conectar» prueba primero y solo guarda si conecta, después reconecta y sincroniza; «Usar la del System Dashboard» borra la guardada.

## Gotchas

- Node escribe `Date.now()` como Double: al leer, los Double enteros pasan a entero (`normalize_number`) para que `updatedAt`/`at`/`createdAt` entren en i64. Si un documento igual no se entiende, su id va a `unreadable` y **no se sube nunca** encima (fue el bug que pisaba datos en el celular).
- Al escribir, los enteros salen como Int64 y los montos como Double (serde → bson lo hace solo con i64/f64).
- Los campos desconocidos se guardan en `extra` (serde flatten) para no perder lo que agregue el celular.
- Borrar una cuenta marca `deleted` en la cuenta y en todos sus movimientos.
- Atlas corta el TLS a las IP que no están en Network Access: el driver lo ve como "server selection timeout" con TLS/EOF en el texto; `classify_selection` lo traduce a «Atlas no acepta esta IP».
- Al cerrar la ventana se hace una última sync (tope 8 s) y recién ahí sale; el segundo pedido de cierre pasa directo.
- 365 días son 11,99 meses de 30,44: `timeLeft(365)` da «11 meses y 4 semanas», igual que el celular.
- El repo es público: nada personal en código, docs ni capturas (las capturas de `docs/` usan datos inventados en `ahorros_test` y una URI de ejemplo puesta a mano en el campo).
