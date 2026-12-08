# AlphaSavings

Tus ahorros en un solo lugar: cajas de ahorro, plazos fijos e inversiones en pesos uruguayos y dólares, con metas que te dicen cuánto poner por mes y por semana. App de escritorio de la AlphaSuite (Tauri 2 + Rust + SolidJS), sincronizada por MongoDB con la versión para el celular.

![Inicio, tema oscuro](docs/inicio-oscuro.png)

## Qué hace

- **Total ahorrado** en pesos y en dólares, todo convertido con la cotización del día ([open.er-api.com](https://open.er-api.com), se guarda para usar sin conexión y se renueva cada 6 horas).
- **Cuentas**: banco (BROU, Itaú, Santander, Scotiabank, BBVA, HSBC, Heritage, Bandes, BHU, Prex, Mercado Pago, Midinero, OCA Blue, Ripio u otro), número con botón **Copiar**, moneda y tipo:
  - **Caja de ahorro**: el saldo es la suma de los movimientos.
  - **Plazo fijo**: tasa anual, inicio y vencimiento. Interés simple hasta hoy (sin pasar del vencimiento), días que faltan y total al vencimiento.
  - **Inversión**: tasa anual con interés compuesto desde la fecha de inicio.
- **Movimientos**: ingresar, sacar o fijar el saldo. Cada movimiento muestra cuánto cambió el saldo en % respecto al anterior; el historial deja borrar cualquiera.
- **Metas** en pesos o dólares, para todas las cuentas o una sola: cuánto tenés, cuánto te falta, % de avance y cuánto ahorrar **por mes** y **por semana** hasta la fecha. Se recalculan solas cada día. Todos los montos se ven en las dos monedas.
- **Temas**: Oscuro, Claro, Noche, Arena, Menta, Lila, Grafito y Papel. Las columnas se acomodan al ancho de la ventana.
- **Funciona sin conexión**: todo se guarda primero en la PC y se sincroniza al abrir, 1,5 s después de cada cambio, cada 2 minutos y al cerrar.

| Detalle de un plazo fijo | Ajustes y conexión |
| --- | --- |
| ![Detalle](docs/detalle-plazo-fijo.png) | ![Ajustes](docs/ajustes.png) |

![Inicio, tema claro](docs/inicio-claro.png)

*Las capturas usan datos inventados.*

## Compilar

Necesitás [Node.js](https://nodejs.org) 22 o más nuevo y [Rust](https://rustup.rs) estable (en Windows, con WebView2, que ya viene con Windows 11).

```sh
npm install
npx tauri dev                 # desarrollo (Vite en el puerto 1450)
npx tauri build --no-bundle   # ejecutable en src-tauri/target/release/alphasavings.exe
```

En Windows, `build-release.bat` compila e instala la versión en `%LOCALAPPDATA%\AlphaSavings\versiones\<versión>` con un acceso directo en el escritorio.

Pruebas:

```sh
npm test                      # cálculos (vitest)
npm run typecheck
cd src-tauri && cargo test    # modelo, mezcla, URI y lectura de Mongo
```

## Configurar la base

AlphaSavings guarda todo en una base MongoDB llamada `ahorros` (por ejemplo un cluster gratis de [MongoDB Atlas](https://www.mongodb.com/atlas)), con tres colecciones: `cuentas`, `movimientos` y `metas`. Un documento por cosa, con `_id` igual a su `id`.

1. Abrí **Ajustes → Conexión con la base**.
2. Pegá tu URI, por ejemplo `mongodb+srv://<usuario>:<contraseña>@<cluster>.mongodb.net/`. La contraseña se ve tapada; tocá el ojo para verla.
3. **Probar conexión** te dice si conecta y en cuántos ms, o por qué no conecta (usuario o contraseña, DNS, IP no permitida en Atlas o tiempo agotado).
4. **Guardar y conectar** la prueba primero, y si conecta la guarda en `config.json` dentro de la carpeta de datos de la app (en Windows, `%LOCALAPPDATA%\io.github.missingus3r.alphasavings`). Nunca queda en el repo.

Aunque la URI traiga otro nombre de base, siempre se usa `ahorros`. Si en Atlas no ves conexión, agregá tu IP en *Network Access*.

### Cómo se sincroniza

Cada cosa tiene `updatedAt` (ms) y `deleted`. La sincronización baja todo, mezcla por `id` quedándose con la versión más nueva, guarda y sube con `ReplaceOne` + `upsert` lo que la PC tiene más nuevo o Mongo no tiene. Borrar es marcar `deleted: true`, así el borrado también viaja. Un documento de Mongo que no se puede leer no se pisa nunca.

## Licencia

[MIT](LICENSE) © 2026 missingus3r
