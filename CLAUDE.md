# AlphaSavings

Ahorros (cajas de ahorro, plazos fijos, inversiones y metas) en la AlphaSuite: Tauri 2 + Rust + SolidJS + Vite, como AlphaMarkets. Solo en español, sin i18n. Es la parte de ahorros de la app Android y comparte con ella los datos: la misma base Mongo `ahorros`, las mismas colecciones y los mismos campos.

## Estructura

- `src/calc.ts`: todas las cuentas (saldo, % del último movimiento, historial, plazo fijo, inversión, conversión, total, metas, reparto inteligente `allocate` + fondo de emergencia, orden/prioridad, formato uruguayo, `parseAmount`, enmascarar URI). Es un calco de `Calc.kt` del celular: si cambia uno, cambiar el otro (los casos de `CalcTest.kt` están copiados en `src/calc.test.ts`). Diferencia: el piso del fondo se pasa como parámetro (en Kotlin es `Calc.floorPct`, global).
- `src/store.ts`: estado de la interfaz, ediciones (`put` a Rust), preferencias de esta PC (ojito, compacto, plegados: localStorage) y cotización del dólar (localStorage, cada 6 h).
- `src/Home.tsx`, `src/Dialogs.tsx`, `src/Settings.tsx`, `src/TitleBar.tsx`: la interfaz. `src/themes.ts`: los 17 temas de `Themes.kt` (solo fondo, tarjeta, acento, sube, baja; las letras salen de `onColor()` por contraste WCAG; `--accent-text` es el acento usado como letra). `themes.test.ts` revisa el contraste de todos.
- Sin Mercados: esa pestaña es solo del celular.
- **Gastos** (0.4.0, solo escritorio por ahora): pestaña propia (`src/ExpensesPage.tsx`, diálogos en `src/ExpenseDialogs.tsx`, lógica pura en `src/expenses.ts` con `expenses.test.ts`; ojo: `expenses.ts` y una `Expenses.tsx` chocan en Windows por mayúsculas). Colecciones `gastos` (`Expense`: `freq` MONTHLY/EVENTUAL/ONCE, `months` 1-12 (mensual vacío = todos), `from`/`until` "AAAA-MM", `prices` = historial de precios con `from`, `auto`, `paidWith`, `day` texto («18-20»: cuenta el último número), `approx`) y `gastos_pagos` (`Payment`, `_id` = `<gasto>:<AAAA-MM>`, `status` PAID/SKIPPED; sin registro vale lo previsto). Estado de cada mes en `entryOf`: lo automático se da por cobrado al pasar el día; lo manual queda pendiente o atrasado. Los colores por tipo salen de `categorySlots` (los 7 que más pesan en el año; el resto gris) y de `--cat-0..6` que pone `applyTheme` (paleta validada, versión clara y oscura). El celular no lee estas colecciones: no se rompe nada allá.
- Metas: campo `note` (notas libres; no se escribe si está vacío). El celular no lo conoce todavía: si edita una meta con notas, las pierde.
- `field(label, el, hint)` en `Dialogs.tsx`: si la ayuda depende de lo que se escribe, pasarla como función. Calculada al llamar, cada tecla rearmaba el campo y el cursor se iba (bug del monto objetivo de la meta, arreglado en 0.4.0).
- Dos pantallas de inicio, a elegir en Ajustes (`classicHome` en localStorage, solo esta PC): la moderna en `src/Home.tsx` y la clásica de la 0.2.0 (tarjetas, igual al celular) en `src/HomeClassic.tsx`, que toma los ayudantes compartidos (montos, monedas, íconos) de `Home.tsx`. Sus estilos están separados en `styles.css` («Inicio moderno» con `.modern`, «Inicio clásico»). Si se agrega algo a la pantalla, agregarlo en las dos.
- Diseño de la pantalla moderna (propio del escritorio, no copia al celular): una libreta contable. Lo único llamativo es **la franja** del total (fondo de emergencia rayado, cada meta con % en un tono del acento por prioridad; no hay «Sin asignar»: `allocate(..., today)` cuadra con el total y reparte intereses y correcciones entre fondo (hasta su objetivo) y metas; solo sin metas con % aparece «Libre»; sin fondo ni metas con %, muestra las cuentas). Metas y cuentas son filas, no tarjetas; botones de las filas callados (se llenan al pasar el mouse). Cifras en Bahnschrift con `font-stretch: 75%` (no usar `font-variation-settings`, que anula lo condensado). Debajo de 900 px las filas pasan a dos columnas.
- `src-tauri/src/model.rs`: modelo (con `order`, `percent`, `fromEmergency` y `Settings` de la colección `ajustes`, todo del celular 0.6) + mezcla (gana `updatedAt` mayor; a igualdad, lo local) + `to_push` (nunca pisa ids ilegibles).
- `src-tauri/src/db.rs`: Mongo (conectar, ping, leer, subir) y errores en palabras simples.
- `src-tauri/src/config.rs`: de dónde sale la URI y `with_db`/`mask`.
- `src-tauri/src/core.rs`: copia local `ahorros.json` (escritura atómica) y la sync. `commands.rs`: comandos. `lib.rs`: ventana, sync al abrir, cada 2 min y al cerrar.
- `icon/alphasavings.svg`: fuente única del ícono (`npx tauri icon icon/alphasavings.svg -o src-tauri/icons`, después borrar `icons/android` e `icons/ios`). Colores: fondo #12372A, barras #3DDC97, moneda #F2C14E.

## Cómo se corre

Rust no está en el PATH de esta PC: anteponer `PATH="$HOME/.cargo/bin:$PATH"` en Git Bash.

- Desarrollo: `npx tauri dev` (Vite en el 1450, fijo). Con CDP para capturas: `npx tauri dev -- -- --cdp-port 9351` y `node scripts/cdp.mjs shot x.png` / `eval "<js>"` (`CDP_PORT`, por defecto 9351). En dev, `window.__as` expone `data`, `setData` y `setDialog`. Si la app instalada está abierta, `tauri dev` con `--cdp-port` falla (WebView2 0x8007139F, misma carpeta EBWebView con otros argumentos): exportar `WEBVIEW2_USER_DATA_FOLDER` a una carpeta aparte.
- **Para probar con datos, siempre `ALPHASAVINGS_DB=ahorros_test`**: nunca escribir datos de prueba en `ahorros` (leer está bien). Con otra base, la copia local va a una subcarpeta con ese nombre, así lo de prueba no sube a `ahorros` cuando se abre la app de verdad.
- Tests: `npm test`, `npm run typecheck`, `cd src-tauri && cargo test`. Sync de punta a punta contra Mongo (en `ahorros_test`, la borra al empezar y al terminar): `cargo test --test sync_e2e -- --ignored`.
- Release: `build-release.bat` (CRLF) → `npx tauri build --no-bundle` + `scripts/install.mjs`, que copia el exe a `%LOCALAPPDATA%\AlphaSavings\versiones\<v>` (si esa versión está abierta, a `<v>-<fecha>`) y crea o actualiza el acceso directo «AlphaSavings <v>» del escritorio.

## URI de Mongo

Orden: `ALPHASAVINGS_MONGO_URI` (pruebas) → la guardada en Ajustes (`config.json` en `%LOCALAPPDATA%\io.github.missingus3r.alphasavings`) → `financesMongoUri` de `%USERPROFILE%\Desktop\system_dashboard_widget\config.json`. La base es siempre `ahorros` aunque la URI traiga otra (`with_db`). Nunca copiar la URI al repo.

Ajustes: «Probar conexión» (con lo escrito, o con la que está en uso) da OK + ms o el motivo; «Guardar y conectar» prueba primero y solo guarda si conecta, después reconecta y sincroniza; «Usar la del System Dashboard» borra la guardada.

## Gotchas

- Campos del celular 0.6: `order` (cuentas 0, 1, 2…; metas = prioridad 1, 2, 3…), `percent` de la meta (con %, la meta cuenta lo que le toca en el reparto y no su cuenta; `accountId` queda null), `fromEmergency` en retiros, y `ajustes/app` con `emergencyPct` y `floorPct`. `order`/`percent` no se escriben si no hay (el celular los lee como null), y `fromEmergency` solo si es true. Un `SET` es una «corrección»: no cuenta como «Último» ni lleva %.
- Node escribe `Date.now()` como Double: al leer, los Double enteros pasan a entero (`normalize_number`) para que `updatedAt`/`at`/`createdAt` entren en i64. Si un documento igual no se entiende, su id va a `unreadable` y **no se sube nunca** encima (fue el bug que pisaba datos en el celular).
- Al escribir, los enteros salen como Int64 y los montos como Double (serde → bson lo hace solo con i64/f64).
- Los campos desconocidos se guardan en `extra` (serde flatten) para no perder lo que agregue el celular.
- Borrar una cuenta marca `deleted` en la cuenta y en todos sus movimientos.
- Atlas corta el TLS a las IP que no están en Network Access: el driver lo ve como "server selection timeout" con TLS/EOF en el texto; `classify_selection` lo traduce a «Atlas no acepta esta IP». Antes mira si el texto trae un error de DNS (un host que no existe también llega como timeout): eso es «no se encontró el servidor».
- El `ping` anda sin usuario: `db::ping` además lista las colecciones, así una URI sin usuario y contraseña da «falta el usuario y la contraseña» en vez de «conecta».
- Al cerrar la ventana se hace una última sync (tope 8 s) y recién ahí sale; el segundo pedido de cierre pasa directo.
- 365 días son 11,99 meses de 30,44: `timeLeft(365)` da «11 meses y 4 semanas», igual que el celular.
- El repo es público: nada personal en código, docs ni capturas (las capturas de `docs/` usan datos inventados en `ahorros_test` y una URI de ejemplo puesta a mano en el campo).
- Inversiones: campo `compound` en la cuenta (también en el celular desde la 0.6.2; un celular 0.6.1 o anterior no lo conoce y lo pierde si edita la cuenta). Sin el dato = compuesto (como antes); compuesto capitaliza cada día `(1 + r/365)^días`, simple `r·días/365`. La ganancia estimada va en la etiqueta ámbar `.tag-est`, no en verde (el verde es para ingresos).
- Vencimientos (0.3.0): `Movement.transferId` (los dos lados de una transferencia; `allocate` los ignora) y `Account.closedAt` (cerrada: no se borra, rinde 0, va en «Cerradas», detalle de solo lectura). `calc.ts`: `expiredTerms`, `extendPlan`, `closeTargets`, `groupByBank`/`bankKey`; `store.ts`: `extendTerm` (SET del interés + fechas nuevas) y `closeTerm` (SET + transferencia + `closedAt`). Al abrir la app pregunta por cada plazo vencido (`askNextExpired`, «Después» dura hasta cerrar la app). Igual en el celular 0.7.0.
- Cuentas agrupadas por banco (`bankKey`: sin mayúsculas ni espacios de más); un banco con una sola cuenta se ve como siempre. Abiertos en `localStorage` `alphasavings.banksOpen`.
- Antes de extender o cerrar, la tienda revisa `canResolve` (mismo vencimiento que mostró el diálogo, sin cerrar, vencido y con plata): si otro dispositivo ya lo resolvió, no escribe nada. El aviso del arranque espera la primera sync (ok o failed, tope 10 s). Al cerrar, las metas atadas al plazo pasan a la cuenta destino (`retargetGoals`); como destino solo se ofrecen cajas de ahorro.
- Extender y cerrar se arman en `calc.resolveWrites` (función pura, con tests) y se graban de una sola vez con el comando Rust `put_many` (todo o nada, una sola escritura del archivo). Los movimientos de una transferencia o de una cuenta cerrada no se editan ni se borran (`canEditMovement`). `extendPlan` propone un vencimiento posterior a hoy (salta de a plazos enteros) y sin `startDate` cuenta desde `createdAt`.
