# AlphaSavings

Tus ahorros en un solo lugar: cajas de ahorro, plazos fijos e inversiones en pesos uruguayos y dólares, con metas que te dicen cuánto poner por mes y por semana. Y tus gastos recurrentes (servicios, suscripciones, cuotas) con su histórico mes a mes. App de escritorio de la AlphaSuite (Tauri 2 + Rust + SolidJS), sincronizada por MongoDB con la versión para el celular.

![Inicio moderno, tema oscuro](docs/inicio-oscuro.png)

## Qué hace

- **Total ahorrado** en pesos y en dólares, todo convertido con la cotización del día ([open.er-api.com](https://open.er-api.com), se guarda para usar sin conexión y se renueva cada 6 horas).
- **Cuentas**: banco (BROU, Itaú, Santander, Scotiabank, BBVA, HSBC, Heritage, Bandes, BHU, Prex, Mercado Pago, Midinero, OCA Blue, Ripio u otro), número con botón **Copiar**, moneda y tipo:
  - **Caja de ahorro**: el saldo es la suma de los movimientos.
  - **Plazo fijo**: tasa anual, inicio y vencimiento. Interés simple hasta hoy (sin pasar del vencimiento), días que faltan y total al vencimiento.
  - **Inversión**: tasa anual desde la fecha de inicio, con interés simple o compuesto (se capitaliza cada día), a elección.
- **Movimientos**: ingresar, sacar o **corregir** el saldo (una corrección no cuenta como ingreso ni retiro). Cada movimiento muestra cuánto cambió el saldo en % respecto al anterior; en el historial se toca uno para corregir su monto o su nota, o se borra.
- **Metas** en pesos o dólares (con notas), para todas las cuentas o una sola: cuánto tenés, cuánto te falta, % de avance y cuánto ahorrar **por mes** y **por semana** hasta la fecha. Se recalculan solas cada día. Todos los montos se ven en las dos monedas.
- **Prioridad y orden**: cuentas y metas se ordenan arrastrando (o con flechas); las cuentas, **por banco** (primero los bancos y, dentro de cada uno, sus cuentas); en las metas, el orden es la **prioridad** (#1, #2…).
- **Metas con %** de los ahorros y **reparto inteligente** de cada ingreso: primero la cuota del mes de cada meta por prioridad, después se repone el fondo de emergencia y el resto adelanta las metas (con un piso mínimo para el fondo). En el historial se ve cuánto de cada ingreso fue a metas y cuánto al fondo.
- **Fondo de emergencia** (% del total, sincronizado en la colección `ajustes`): un retiro general baja todo en proporción, uno «del fondo» baja solo el fondo.
- **Dos pantallas de inicio**, a elegir en Ajustes: la **moderna** (una franja muestra cómo se reparte lo ahorrado entre el fondo de emergencia y cada meta; metas y cuentas en filas, como un libro) y la **clásica** (tarjetas, igual que en el celular).
- **Ojito** para ocultar los montos, cuentas en vista **compacta**, metas y fondo **plegables**.
- **Plazo fijo vencido**: al abrir la app pregunta si **extenderlo** (el interés pasa al capital y sigue con fechas nuevas, la tasa se puede cambiar) o **cerrarlo** (la plata pasa a la caja de ahorro del mismo banco, o a la cuenta de la misma moneda que elijas, con una transferencia que no desacomoda el reparto). Los cerrados quedan en **Cerradas**, con su historial.
- **Cuentas agrupadas por banco**: un banco con varias cuentas va en una tarjeta que se abre, con su saldo por moneda.
- La **ganancia estimada** de las inversiones y el **interés ganado** de los plazos fijos van en una etiqueta ámbar, aparte de los ingresos en verde.
- Cada cuenta con el **color de su tipo** de fondo: caja de ahorro azul, plazo fijo violeta, inversión rosa, con una leyenda arriba de la lista.
- **17 temas** de colores planos (Claro, Papel, Arena, Menta, Cielo, Rosa, Limón, Oscuro, Grafito, Noche, Océano, Bosque, Lila, Vino, Atardecer, Alto contraste y Negro total), los mismos del celular. Las letras salen solas en negro o blanco según el contraste con el fondo, así siempre se leen. Las columnas se acomodan al ancho de la ventana.
- **Gastos** (pestaña aparte): los gastos recurrentes con su tipo (servicios, suscripciones, IA, transporte… o uno propio), monto en pesos o dólares (o aproximado), día del mes, si se paga **automático o a mano** y con qué tarjeta o cuenta. Cada uno puede ser **mensual** (todos los meses o algunos), **eventual** (por ejemplo una vez al año, en marzo) o **de una sola vez**, con fecha de alta y de baja.
  - Arriba, el total del mes **pasado a pesos y a dólares**, y lo que está en cada moneda **por separado**, cuánto ya se pagó y cuánto falta, con una franja por tipo (tocá un tipo para ver solo esos).
  - La lista del mes, por día: lo automático se da por cobrado al llegar el día; lo manual se marca **pagado** (con el monto real si vino distinto) o «no se pagó este mes». Se puede mirar cualquier mes, para atrás o para adelante.
  - Si sube un precio, el monto nuevo **rige desde el mes que elijas** y los meses de antes no cambian.
  - Los **tipos** y las **tarjetas o cuentas** se eligen de listas a las que se les agrega o se les quita (botón «Tipos y tarjetas»); cada sección y cada tipo se puede **plegar** y queda así.
  - **Métricas** del año (total, promedio por mes, mes más caro y más barato, gráfico mes a mes de pesos y dólares, por tipo, por tarjeta o cuenta, automático o manual, fijos o eventuales, los que más pesan) y el **histórico por mes**.
  - Puede traer el **histórico de las tarjetas**: las compras viejas, una por una, en el mes de su resumen. Cuentan en los totales y en las métricas, pero no ensucian la lista de gastos fijos.
  - **Resúmenes de las tarjetas** del mes: total, mínimo, **cuánto se pagó**, **cuánto quedó sin pagar**, el interés que cobraron y si se pagó entero, en parte, tarde o menos del mínimo.
- **Préstamos** (pestaña aparte): en **pesos, dólares o UI** (Unidades Indexadas). Se carga para qué fue, el banco, cuánto se pidió, cuánto es la cuota, cuántas son, desde qué mes, qué día vencen y si se debitan solas o se pagan a mano. El resto lo calcula la app:
  - La **cuota que viene** en pesos, cuántas van **pagas**, cuántas **quedan** y cuándo termina, con una tira que tiene una casilla por cuota.
  - Los **intereses**, lo que se devuelve en total, lo pagado y lo que falta. En UI separa lo que cobra el banco de lo que subió la UI.
  - El valor de **cada cuota, mes a mes**. La UI y el dólar de cada día desde 2024 vienen adentro de la app (fuente: INE y Banco Central del Uruguay) y se ponen al día en cada versión; la UI que todavía no se publicó se estima y se marca con «~».
  - Cada cuota aparece sola en **Gastos**, en su mes. Si ya estaba cargada como gasto fijo, ese gasto deja de contar mientras dura el préstamo, sin borrarse.
- **Documentos** (pestaña aparte): recibos de sueldo, resúmenes de tarjeta, estados de la AFAP y comprobantes, por año, con buscador por mes, lugar o monto y un botón para **abrir cada archivo** (PDF, foto o planilla).
  - Arriba, las métricas de cada sección: lo cobrado por año y su promedio por mes; los gastos con tarjeta por mes, por tipo y por tarjeta, con intereses y comisiones, y lo que se pagó y lo que quedó debiendo de cada mes; y el saldo de la AFAP por semestre, con aportes y rentabilidad.
  - Es de **solo lectura**: los documentos los carga un programa aparte (ver [Documentos](#documentos)). Cada archivo se baja la primera vez que se abre y queda en la PC.
- **Funciona sin conexión**: todo se guarda primero en la PC y se sincroniza al abrir, 1,5 s después de cada cambio, cada 2 minutos y al cerrar.

| Detalle de un plazo fijo | Ajustes y conexión |
| --- | --- |
| ![Detalle](docs/detalle-plazo-fijo.png) | ![Ajustes](docs/ajustes.png) |

![Inicio moderno, tema claro](docs/inicio-claro.png)

![Inicio clásico, tema Grafito](docs/inicio-clasica.png)

![Documentos](docs/documentos.png)

*Las capturas usan datos inventados.*

## Compilar

Necesitás [Node.js](https://nodejs.org) 22 o más nuevo y [Rust](https://rustup.rs) estable (en Windows, con WebView2, que ya viene con Windows 11; en Linux, con WebKitGTK 4.1).

```sh
npm install
npx tauri dev                 # desarrollo (Vite en el puerto 1450)
npx tauri build --no-bundle   # ejecutable en src-tauri/target/release/alphasavings.exe
```

En Windows, `build-release.bat` compila e instala la versión en `%LOCALAPPDATA%\AlphaSavings\versiones\<versión>` con un acceso directo en el escritorio.

### Linux

Anda en cualquier distribución con WebKitGTK 4.1 (Ubuntu 22.04 o más nuevo, Debian 12, Fedora 38+…). Para compilar en Debian/Ubuntu:

```sh
sudo apt install libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust estable
./build-release.sh
```

`build-release.sh` arma un AppImage y un paquete `.deb` en `src-tauri/target/release/bundle/`, e instala el AppImage para tu usuario en `~/.local/share/AlphaSavings/versiones/<versión>` con su entrada en el menú de aplicaciones. Para llevarla a otra máquina alcanza con copiar el AppImage (y darle permiso de ejecución) o instalar el `.deb` con `sudo apt install ./AlphaSavings_<versión>_amd64.deb`. La configuración queda en `~/.config/io.github.missingus3r.alphasavings`.

Pruebas:

```sh
npm test                      # cálculos, reparto y contraste de los temas (vitest)
npm run typecheck
cd src-tauri && cargo test    # modelo, mezcla, URI y lectura de Mongo
```

## Configurar la base

AlphaSavings guarda todo en una base MongoDB llamada `ahorros` (por ejemplo un cluster gratis de [MongoDB Atlas](https://www.mongodb.com/atlas)), con ocho colecciones: `cuentas`, `movimientos`, `metas`, `ajustes` (un solo documento `app` con el fondo de emergencia), `gastos`, `gastos_pagos` (lo marcado en cada mes, con `_id` = `<gasto>:<AAAA-MM>`), `gastos_listas` (un documento `listas` con los tipos y las tarjetas) y `prestamos` (lo pagado de cada cuota va en `gastos_pagos`, con `expenseId` = `prestamo:<id>`). Un documento por cosa, con `_id` igual a su `id`.

1. Abrí **Ajustes → Conexión con la base**.
2. Pegá tu URI, por ejemplo `mongodb+srv://<usuario>:<contraseña>@<cluster>.mongodb.net/`. La contraseña se ve tapada; tocá el ojo para verla.
3. **Probar conexión** te dice si conecta y en cuántos ms, o por qué no conecta (usuario o contraseña rechazados o faltantes, servidor que no existe, IP no permitida en Atlas o tiempo agotado).
4. **Guardar y conectar** la prueba primero, y si conecta la guarda en `config.json` dentro de la carpeta de datos de la app (en Windows, `%LOCALAPPDATA%\io.github.missingus3r.alphasavings`). Nunca queda en el repo.

Aunque la URI traiga otro nombre de base, siempre se usa `ahorros`. Si en Atlas no ves conexión, agregá tu IP en *Network Access*.

### Cómo se sincroniza

Cada cosa tiene `updatedAt` (ms) y `deleted`. La sincronización baja todo, mezcla por `id` quedándose con la versión más nueva, guarda y sube con `ReplaceOne` + `upsert` lo que la PC tiene más nuevo o Mongo no tiene. Borrar es marcar `deleted: true`, así el borrado también viaja. Un documento de Mongo que no se puede leer no se pisa nunca.

### Documentos

La pestaña Documentos muestra lo que haya en tres colecciones más de la misma base, que se llenan con un programa propio. La app las copia cuando cambian y nunca escribe en ellas:

- `documentos`: `_id` = `id`, `kind` (`SALARY`, `CARD`, `AFAP` o `RECEIPT`), `entity`, `title`, `month` (`AAAA-MM`), `date` (ISO o null), `amounts` (`[{ label, value, currency }]`, el primer rótulo va grande), `files` (`[{ id, name, mime, size }]`), `note`, `updatedAt` y `deleted`.
- `documentos_archivos`: `_id` = sha256 del contenido (el `id` de `files`) y `data` (binario, hasta 16 MB). Se abren solo PDF, JPG, PNG, CSV y XLSX, y antes se revisa que el contenido coincida con su sha256.
- `metricas`: `sueldo` (`years: [{ year, months, net, stage }]`), `tarjetas` (`months: [{ month, cards, categories, financial, missing }]` y `balances` y `statements`: por resumen `{ month, card, due, total, min, paid, late, left, interest, status }`, con los montos como `{ uyu, usd }` o null si no se sabe, y `status` `FULL`, `PARTIAL`, `LATE`, `BELOW_MIN`, `OPEN`, `UNKNOWN`, `MOVED` o `ZERO`) y `afap` (`points: [{ date, balance, contributed, gain, fees }]`), con `updatedAt`.

El mismo programa puede cargar compras viejas de las tarjetas en `gastos`: son gastos comunes de una sola vez (`freq: "ONCE"`) con `source: "tarjetas"`. La app los cuenta en su mes y los deja fuera de la lista «Todos los gastos».

Los archivos quedan en la base de MongoDB: si está en la nube, están en la nube.

## Licencia

[MIT](LICENSE) © 2026 missingus3r
