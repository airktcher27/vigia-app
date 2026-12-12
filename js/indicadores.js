// Vigía · indicadores: dólar, euro, real, gasolina y una canasta de mercado.
// Funciones sin red ni DOM, que usan el armador (revisor/indicadores.mjs), el revisor (avisos) y la app.
//
// Los datos son públicos (precios de Superfinanciera, el BCE, SICOM y supermercados), así que viven en
// este repo público, en indicadores/, y no en tus datos cifrados. Lo que es tuyo (tus avisos) sí va cifrado.

export const SERIES = {
  usd: { nombre: "Dólar", corto: "TRM", unidad: "COP por dólar", fuente: "Superfinanciera (TRM oficial)", decimales: 2, emoji: "💵" },
  eur: { nombre: "Euro", corto: "EUR", unidad: "COP por euro", fuente: "TRM × tasa del Banco Central Europeo", decimales: 2, emoji: "💶" },
  brl: { nombre: "Real brasileño", corto: "BRL", unidad: "COP por real", fuente: "TRM × tasa del Banco Central Europeo", decimales: 2, emoji: "🇧🇷" },
  gasolina: { nombre: "Gasolina corriente", corto: "Galón", unidad: "COP por galón · promedio nacional", fuente: "SICOM (Ministerio de Minas)", decimales: 0, emoji: "⛽" },
  gnv: { nombre: "Gas vehicular (GNV)", corto: "m³", unidad: "COP por m³ · promedio en estaciones", fuente: "SICOM (Ministerio de Minas)", decimales: 0, emoji: "🔥" },
};
export const ORDEN_SERIES = ["usd", "eur", "brl", "gasolina", "gnv"];

// Supermercados con catálogo VTEX que responden a GitHub (Éxito bloquea a los servidores).
export const TIENDAS_VTEX = {
  "jumbocolombia.com": "Jumbo",
  "olimpica.com": "Olímpica",
  "carulla.com": "Carulla",
  "tiendasmetro.co": "Metro",
};

// Fecha de hoy en Bogotá (AAAA-MM-DD).
export const hoyBogota = (ahora = Date.now()) => new Date(ahora - 5 * 3600e3).toISOString().slice(0, 10);
export const sumarDias = (fecha, n) => new Date(Date.parse(fecha + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);

// ---------- series ----------

// Junta puntos nuevos [fecha, valor] con los que había (el nuevo gana si es la misma fecha).
export function mezclarPuntos(viejos = [], nuevos = []) {
  const m = new Map(viejos.map((p) => [p[0], p[1]]));
  for (const [f, v] of nuevos) if (f && Number.isFinite(v) && v > 0) m.set(f, v);
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

// Para series que cambian poco (gasolina): solo se anota cuando el valor cambia.
export function anotarCambio(puntos = [], fecha, valor) {
  if (!Number.isFinite(valor) || valor <= 0) return puntos;
  const ultimo = puntos.at(-1);
  if (ultimo && ultimo[1] === valor) return puntos;
  if (ultimo && ultimo[0] === fecha) return [...puntos.slice(0, -1), [fecha, valor]];
  return [...puntos, [fecha, valor]];
}

// Valor vigente en una fecha (el último punto con fecha <= f). puntos ordenados.
export function valorEn(puntos, fecha) {
  let lo = 0, hi = puntos.length - 1, r = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (puntos[mid][0] <= fecha) { r = puntos[mid]; lo = mid + 1; } else hi = mid - 1;
  }
  return r;
}

// TRM de datos.gov.co: [{ valor, vigenciadesde }] → [[fecha, valor]].
export function puntosTRM(filas) {
  if (!Array.isArray(filas)) return [];
  return filas
    .map((f) => [String(f.vigenciadesde || "").slice(0, 10), Math.round(Number(f.valor) * 100) / 100])
    .filter(([f, v]) => /^\d{4}-\d{2}-\d{2}$/.test(f) && v > 500 && v < 20000);
}

// Frankfurter (BCE) base USD → euro y real en pesos usando la TRM vigente ese día.
export function cruzarConTRM(frankfurter, trm) {
  const eur = [], brl = [];
  for (const [fecha, tasas] of Object.entries(frankfurter?.rates || {})) {
    const t = valorEn(trm, fecha);
    if (!t) continue;
    if (tasas.EUR > 0) eur.push([fecha, Math.round((t[1] / tasas.EUR) * 100) / 100]);
    if (tasas.BRL > 0) brl.push([fecha, Math.round((t[1] / tasas.BRL) * 100) / 100]);
  }
  return { eur, brl };
}

// SICOM publica en su portada el precio promedio nacional del mes. Devuelve { gasolina, gnv } (o null).
export function leerSICOM(html) {
  const texto = String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ");
  const num = (s) => (s ? Number(s.replace(/\./g, "").replace(",", ".")) : null);
  const g = /Gasolina Motor\s*Corriente\s*COP\s*\$\s*([\d.,]+)/i.exec(texto);
  const n = /EDS\s*\(\$\/m3\)\s*COP\s*\$\s*([\d.,]+)/i.exec(texto);
  const gasolina = num(g?.[1]);
  const gnv = num(n?.[1]);
  return {
    gasolina: gasolina > 5000 && gasolina < 60000 ? gasolina : null,
    gnv: gnv > 500 && gnv < 20000 ? gnv : null,
  };
}

// Resumen corto de una serie para la portada (y para la tarjeta de Inicio).
export function resumirSerie(id, puntos, ahora = Date.now()) {
  const s = SERIES[id];
  if (!puntos?.length) return { id, nombre: s.nombre, unidad: s.unidad, sinDatos: true };
  const ultimo = puntos.at(-1);
  const anterior = puntos.length > 1 ? puntos.at(-2) : null;
  const hace = (dias) => valorEn(puntos, sumarDias(hoyBogota(ahora), -dias));
  const anio = puntos.filter((p) => p[0] >= sumarDias(hoyBogota(ahora), -365)).map((p) => p[1]);
  return {
    id, nombre: s.nombre, unidad: s.unidad, fuente: s.fuente,
    ultimo, anterior,
    hace30: hace(30), hace365: hace(365),
    min365: anio.length ? Math.min(...anio) : null,
    max365: anio.length ? Math.max(...anio) : null,
    desde: puntos[0][0],
    reciente: puntos.slice(-90),
  };
}

// ---------- canasta (VTEX) ----------

export function tiendaVTEX(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|secure)\./, "");
    const nombre = TIENDAS_VTEX[host];
    const m = /^\/(.+)\/p\/?$/.exec(u.pathname);
    if (!nombre || !m) return null;
    return { host: u.hostname.replace(/^secure\./, "www."), nombre, linkText: m[1] };
  } catch {
    return null;
  }
}

// Enlace del producto → enlace del catálogo que devuelve su precio en JSON.
export function urlCatalogoVTEX(url) {
  const t = tiendaVTEX(url);
  return t ? `https://${t.host}/api/catalog_system/pub/products/search/${t.linkText}/p` : null;
}

// Respuesta del catálogo → { precio, precioLista, disponible, nombre, imagen, moneda } o null.
export function leerVTEX(texto) {
  let j;
  try { j = typeof texto === "string" ? JSON.parse(texto) : texto; } catch { return null; }
  const p = Array.isArray(j) ? j[0] : null;
  if (!p?.items?.length) return null;
  const item = p.items[0];
  const vendedores = item.sellers || [];
  const v = vendedores.find((s) => s.commertialOffer?.IsAvailable) || vendedores[0];
  const o = v?.commertialOffer;
  if (!o) return null;
  const disponible = !!o.IsAvailable;
  const precio = o.Price > 0 ? Math.round(o.Price) : null;
  if (!precio && disponible) return null;
  const lista = o.ListPrice > 0 ? Math.round(o.ListPrice) : null;
  return {
    precio,
    precioLista: lista && precio && lista > precio ? lista : null,
    disponible,
    nombre: p.productName || "",
    imagen: (item.images?.[0]?.imageUrl || "").split("?")[0],
    moneda: "COP",
  };
}

// Anota una lectura en el estado de un producto de la canasta. Solo cambia si cambió algo.
export function anotarProducto(previo, lectura, { fecha, ahora = Date.now(), error = null } = {}) {
  const e = previo ? JSON.parse(JSON.stringify(previo)) : { historial: [] };
  if (error || !lectura) {
    e.error = error || "No encontré el precio.";
    return e;
  }
  delete e.error;
  e.nombreTienda = lectura.nombre || e.nombreTienda || "";
  if (lectura.imagen) e.imagen = lectura.imagen;
  e.disponible = lectura.disponible;
  e.precioLista = lectura.precioLista || null;
  if (lectura.precio) {
    e.precio = lectura.precio;
    e.historial = anotarCambio(e.historial || [], fecha, lectura.precio);
    const ps = e.historial.map((p) => p[1]);
    e.inicial ??= lectura.precio;
    e.desde ??= fecha;
    e.minimo = Math.min(...ps);
    e.maximo = Math.max(...ps);
  }
  return e;
}

// ---------- avisos (los manda el revisor, con tu tema de ntfy) ----------

export const AVISOS_POR_DEFECTO = () => ({ dolarSobre: null, dolarBajo: null, dolarMovimiento: true, gasolina: true, canasta: false });

const pesos = (n, d = 0) => "$ " + Number(n).toLocaleString("es-CO", { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (a, b) => ((b - a) / a) * 100;

// resumen: el de indicadores/resumen.json. previo: lo que se avisó antes. Devuelve { estado, avisos }.
export function evaluarIndicadores(resumen, conf = {}, previo = null) {
  const c = { ...AVISOS_POR_DEFECTO(), ...(conf || {}) };
  const estado = previo ? JSON.parse(JSON.stringify(previo)) : {};
  const avisos = [];
  if (!resumen?.series) return { estado, avisos };
  const primeraVez = !previo;

  // Dólar: umbrales y movimientos grandes del día.
  const usd = resumen.series.usd;
  if (usd?.ultimo) {
    const [fecha, v] = usd.ultimo;
    const zona = c.dolarSobre > 0 && v >= c.dolarSobre ? "sobre" : c.dolarBajo > 0 && v <= c.dolarBajo ? "bajo" : "medio";
    if (!primeraVez && zona !== "medio" && zona !== estado.dolarZona) {
      avisos.push(zona === "sobre"
        ? { titulo: `El dólar pasó de ${pesos(c.dolarSobre)}`, mensaje: `La TRM de hoy es ${pesos(v, 2)}.`, prioridad: 4, etiquetas: ["dollar", "chart_with_upwards_trend"] }
        : { titulo: `El dólar bajó de ${pesos(c.dolarBajo)}`, mensaje: `La TRM de hoy es ${pesos(v, 2)}.`, prioridad: 4, etiquetas: ["dollar", "chart_with_downwards_trend"] });
    }
    estado.dolarZona = zona;
    if (c.dolarMovimiento && usd.anterior && estado.dolarFecha !== fecha && !primeraVez) {
      const cambio = pct(usd.anterior[1], v);
      if (Math.abs(cambio) >= 1.5) {
        avisos.push({
          titulo: `El dólar ${cambio > 0 ? "subió" : "bajó"} ${Math.abs(cambio).toFixed(1).replace(".", ",")} % en un día`,
          mensaje: `TRM: ${pesos(usd.anterior[1], 2)} → ${pesos(v, 2)}.`,
          prioridad: 3,
          etiquetas: ["dollar"],
        });
      }
    }
    estado.dolarFecha = fecha;
  }

  // Gasolina: cada vez que cambia el precio regulado.
  const gas = resumen.series.gasolina;
  if (gas?.ultimo) {
    const v = gas.ultimo[1];
    if (c.gasolina && estado.gasolina && v !== estado.gasolina) {
      const sube = v > estado.gasolina;
      avisos.push({
        titulo: `La gasolina ${sube ? "subió" : "bajó"}: ${pesos(v)} el galón`,
        mensaje: `Antes ${pesos(estado.gasolina)} (promedio nacional, SICOM).`,
        prioridad: 3,
        etiquetas: ["fuelpump"],
      });
    }
    estado.gasolina = v;
  }

  // Canasta: bajadas de 5 % o más, todas en un solo aviso.
  const vistos = estado.canasta || {};
  const bajas = [];
  for (const p of resumen.canasta || []) {
    if (!p.precio) continue;
    const antes = vistos[p.id];
    if (c.canasta && antes && p.precio <= antes * 0.95) bajas.push(`${p.nombre}: ${pesos(antes)} → ${pesos(p.precio)}`);
    vistos[p.id] = p.precio;
  }
  estado.canasta = vistos;
  if (bajas.length) {
    avisos.push({
      titulo: bajas.length === 1 ? "Bajó un producto de tu canasta" : `Bajaron ${bajas.length} productos de tu canasta`,
      mensaje: bajas.slice(0, 10).join("\n"),
      prioridad: 3,
      etiquetas: ["shopping_cart"],
    });
  }
  estado.visto = resumen.actualizado || null;
  return { estado, avisos };
}
