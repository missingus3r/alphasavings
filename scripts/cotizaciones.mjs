// Arma src/cotizaciones.json: la UI y el dólar interbancario de cada día, desde el 1/1/2024 hasta lo último
// publicado. La app no consulta nada: trae estos valores adentro. `release.mjs` los pone al día en cada versión.
//   node scripts/cotizaciones.mjs            → escribe el archivo
//   node scripts/cotizaciones.mjs --stdout   → solo lo muestra
// Fuente: Banco Central del Uruguay (cotizaciones.bcu.gub.uy); el valor de la UI lo fija el INE.
import { writeFileSync } from "node:fs";

const URL_BCU = "https://cotizaciones.bcu.gub.uy/wscotizaciones/servlet/awsbcucotizaciones";
const FROM = "2024-01-01";
const DAY = 86_400_000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);

/** Un tramo (el servicio no acepta más de un año). Sin datos en el tramo: lista vacía. */
async function piece(code, from, to) {
  const body = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:cot="Cotiza"><soapenv:Header/><soapenv:Body><cot:wsbcucotizaciones.Execute><cot:Entrada><cot:Moneda><cot:item>${code}</cot:item></cot:Moneda><cot:FechaDesde>${from}</cot:FechaDesde><cot:FechaHasta>${to}</cot:FechaHasta><cot:Grupo>0</cot:Grupo></cot:Entrada></cot:wsbcucotizaciones.Execute></soapenv:Body></soapenv:Envelope>`;
  const res = await fetch(URL_BCU, { method: "POST", headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: "" }, body, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`BCU: HTTP ${res.status}`);
  const xml = await res.text();
  const error = xml.match(/<codigoerror>(\d+)<\/codigoerror>/)?.[1];
  if (error === "100") return []; // no hay cotización en esas fechas
  if (error !== "0") throw new Error(`BCU: error ${error} entre ${from} y ${to}`);
  return [...xml.matchAll(/<Fecha>(\d{4}-\d{2}-\d{2})[^<]*<\/Fecha>[\s\S]*?<TCV>([\d.]+)<\/TCV>/g)].map((m) => [m[1], Number(m[2])]);
}

/** Un valor por día seguido; los días sin cotización (fines de semana del dólar) llevan el anterior. */
async function series(code) {
  const end = new Date().getUTCFullYear() + 1;
  const years = [];
  for (let y = Number(FROM.slice(0, 4)); y <= end; y++) years.push(y);
  const days = new Map((await Promise.all(years.map((y) => piece(code, `${y}-01-01`, `${y}-12-31`)))).flat());
  if (!days.size) throw new Error(`sin valores para ${code}`);
  const last = [...days.keys()].sort().at(-1);
  const values = [];
  let prev = [...days.entries()].sort()[0][1];
  for (let t = Date.parse(FROM); t <= Date.parse(last); t += DAY) values.push((prev = days.get(iso(t)) ?? prev));
  return { from: FROM, to: last, values };
}

const [ui, usd] = await Promise.all([series(9800), series(2225)]);
const text = `${JSON.stringify({ source: "Banco Central del Uruguay e INE", ui, usd })}\n`;
if (process.argv.includes("--stdout")) process.stdout.write(text);
else writeFileSync(new URL("../src/cotizaciones.json", import.meta.url), text);
console.error(`UI: ${ui.values.length} días hasta el ${ui.to} (${ui.values.at(-1)}). Dólar: ${usd.values.length} días hasta el ${usd.to} (${usd.values.at(-1)}).`);
