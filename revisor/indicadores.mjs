// Vigía · armador de indicadores. Lo corre GitHub Actions unas veces al día (y con «Actualizar ahora»).
//
// Baja la TRM (Superfinanciera, en datos.gov.co), el euro y el real (Banco Central Europeo, vía
// Frankfurter, cruzados con la TRM), la gasolina y el GNV (portada de SICOM) y los precios de la
// canasta (catálogo VTEX de cada supermercado). Los guarda en indicadores/ de este repo público:
//   series/<id>.json   todos los puntos de cada serie
//   resumen.json       lo último de cada serie, los últimos 90 días y la canasta (lo lee la app y Inicio)
// No necesita secretos: todo es información pública.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import {
  ORDEN_SERIES, hoyBogota, sumarDias, mezclarPuntos, anotarCambio, puntosTRM, cruzarConTRM, leerSICOM,
  resumirSerie, tiendaVTEX, urlCatalogoVTEX, leerVTEX, anotarProducto,
} from "../js/indicadores.js";

export const VERSION = "0.5.0";
const AGENTE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Vigia/0.5";
const DESDE = "2010-01-01";
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

async function leerJSON(ruta, porDefecto) {
  try { return JSON.parse(await readFile(ruta, "utf8")); } catch { return porDefecto; }
}

async function traer(url, { fetchFn = fetch, json = false, timeout = 45000 } = {}) {
  const ctrl = new AbortController();
  const reloj = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetchFn(url, { signal: ctrl.signal, headers: { "User-Agent": AGENTE, Accept: json ? "application/json" : "text/html,*/*", "Accept-Language": "es-CO,es;q=0.9" } });
    if (!r.ok) return { error: `HTTP ${r.status}` };
    return { ok: true, datos: json ? await r.json() : await r.text() };
  } catch (e) {
    return { error: e?.name === "AbortError" ? "sin respuesta" : "sin conexión" };
  } finally {
    clearTimeout(reloj);
  }
}

// Una serie compacta: [[fecha, valor], ...] en una línea por punto (diffs pequeños en git).
const textoSerie = (id, puntos) => `{"id":"${id}","puntos":[\n${puntos.map((p) => JSON.stringify(p)).join(",\n")}\n]}\n`;

export async function armar({ dir = "indicadores", fetchFn = fetch, ahora = Date.now(), log = () => {}, pausa = 900 } = {}) {
  const hoy = hoyBogota(ahora);
  const series = {};
  for (const id of ORDEN_SERIES) series[id] = (await leerJSON(`${dir}/series/${id}.json`, { puntos: [] })).puntos || [];
  const antes = JSON.stringify(series);
  const resumenPrevio = await leerJSON(`${dir}/resumen.json`, {});
  const config = await leerJSON(`${dir}/canasta.json`, { productos: [] });
  const estadoFuentes = { ...(resumenPrevio.fuentes || {}) };
  const marcar = (id, error) => { estadoFuentes[id] = error ? { error, t: ahora, ok: estadoFuentes[id]?.ok || null } : { ok: ahora }; };

  // 1. Dólar (TRM). La primera vez trae todo desde 2010; luego, los últimos días.
  const desdeUsd = series.usd.length ? sumarDias(series.usd.at(-1)[0], -10) : DESDE;
  const q = new URLSearchParams({
    $select: "valor,vigenciadesde",
    $where: `vigenciadesde >= '${desdeUsd}T00:00:00'`,
    $order: "vigenciadesde ASC",
    $limit: "50000",
  });
  const trm = await traer(`https://www.datos.gov.co/resource/32sa-8pi3.json?${q}`, { fetchFn, json: true });
  if (trm.ok) {
    const nuevos = puntosTRM(trm.datos);
    series.usd = mezclarPuntos(series.usd, nuevos);
    marcar("usd", nuevos.length ? null : "vacío");
  } else marcar("usd", trm.error);

  // 2. Euro y real: tasas del BCE (base dólar) × TRM del mismo día.
  if (series.usd.length) {
    const ultimoEur = series.eur.at(-1)?.[0];
    const desde = ultimoEur ? sumarDias(ultimoEur, -10) : DESDE;
    const fx = await traer(`https://api.frankfurter.dev/v1/${desde}..${hoy}?base=USD&symbols=EUR,BRL`, { fetchFn, json: true });
    if (fx.ok) {
      const { eur, brl } = cruzarConTRM(fx.datos, series.usd);
      series.eur = mezclarPuntos(series.eur, eur);
      series.brl = mezclarPuntos(series.brl, brl);
      marcar("eur", eur.length ? null : "vacío");
      marcar("brl", brl.length ? null : "vacío");
    } else { marcar("eur", fx.error); marcar("brl", fx.error); }
  }

  // 3. Gasolina y GNV: precio promedio nacional del mes en la portada de SICOM.
  const sicom = await traer("https://www.sicom.gov.co/", { fetchFn });
  if (sicom.ok) {
    const { gasolina, gnv } = leerSICOM(sicom.datos);
    if (gasolina) series.gasolina = anotarCambio(series.gasolina, hoy, gasolina);
    if (gnv) series.gnv = anotarCambio(series.gnv, hoy, gnv);
    marcar("gasolina", gasolina ? null : "no encontré el precio en la página");
    marcar("gnv", gnv ? null : "no encontré el precio en la página");
  } else { marcar("gasolina", sicom.error); marcar("gnv", sicom.error); }

  // 4. Canasta.
  const previos = new Map((resumenPrevio.canasta || []).map((p) => [p.id, p]));
  const canasta = [];
  let leidos = 0;
  for (const item of config.productos || []) {
    if (!item?.id || !item?.url) continue;
    const t = tiendaVTEX(item.url);
    const previo = previos.get(item.id);
    const base = { id: item.id, nombre: item.nombre || previo?.nombre || item.id, url: item.url, tienda: t?.nombre || "" };
    if (!t) { canasta.push({ ...previo, ...base, error: "Esa tienda no está soportada (usa Jumbo, Olímpica, Carulla o Metro)." }); continue; }
    if (leidos) await espera(pausa);
    leidos++;
    const r = await traer(urlCatalogoVTEX(item.url), { fetchFn, json: true });
    const lectura = r.ok ? leerVTEX(r.datos) : null;
    const e = anotarProducto(previo, lectura, { fecha: hoy, ahora, error: r.ok ? (lectura ? null : "No encontré el producto en la tienda.") : `La tienda no respondió (${r.error}).` });
    canasta.push({ ...e, ...base });
  }

  // 5. Escribir solo si algo cambió (o una vez al día, para saber que sigue vivo).
  const resumen = {
    version: 1,
    actualizado: resumenPrevio.actualizado || null,
    revisado: ahora,
    series: Object.fromEntries(ORDEN_SERIES.map((id) => [id, resumirSerie(id, series[id], ahora)])),
    canasta,
    fuentes: estadoFuentes,
  };
  const cambioSeries = JSON.stringify(series) !== antes;
  const datosResumen = (r) => JSON.stringify({ s: r.series, c: (r.canasta || []).map(({ error, ...x }) => x) });
  const cambio = cambioSeries || datosResumen(resumen) !== datosResumen(resumenPrevio);
  const viejo = !resumenPrevio.revisado || ahora - resumenPrevio.revisado > 20 * 3600e3;
  const errores = Object.values(estadoFuentes).filter((f) => f.error).length;
  if (cambio) resumen.actualizado = ahora;
  if (cambio || viejo || errores) {
    await mkdir(`${dir}/series`, { recursive: true });
    if (cambioSeries) for (const id of ORDEN_SERIES) await writeFile(`${dir}/series/${id}.json`, textoSerie(id, series[id]));
    await writeFile(`${dir}/resumen.json`, JSON.stringify(resumen) + "\n");
  }
  log(`Series: ${ORDEN_SERIES.map((id) => `${id} ${series[id].length}`).join(" · ")} · canasta: ${canasta.filter((p) => p.precio).length}/${canasta.length} · fuentes con error: ${errores} · ${cambio ? "hubo cambios" : "sin cambios"}`);
  return { series, resumen, cambio };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  armar({ log: (m) => console.log(m) }).then(
    () => process.exit(0),
    (e) => { console.log(`::error::Falló el armado de indicadores (${e?.message || e}).`); process.exit(1); }
  );
}
