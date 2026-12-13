// Vigía · pestaña Indicadores: dólar, euro, real, gasolina, GNV y la canasta de mercado.
// Los datos los arma el flujo «Indicadores» de GitHub Actions en indicadores/ (públicos, sin cifrar).
// Aquí solo se leen y se dibujan; tus avisos se guardan cifrados en tus ajustes.
import { SERIES, ORDEN_SERIES, AVISOS_POR_DEFECTO, sumarDias, hoyBogota } from "./indicadores.js";
import { $, escapar, hace, preferencia, guardarPreferencia } from "./nucleo.js";

let ctx = null; // { ajustes(), guardarAjustes(conf), toast(texto, op), github() }
let resumen = null; // indicadores/resumen.json
let estadoCarga = "cargando"; // cargando | listo | vacio | error
const seriesCargadas = new Map(); // id → puntos
let actualizando = null; // { desde }

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fechaCorta = (f) => { const [a, m, d] = f.split("-"); return `${+d} ${MESES[+m - 1]}${a !== hoyBogota().slice(0, 4) ? ` ${a}` : ""}`; };
const fechaLarga = (f) => { const [a, m, d] = f.split("-"); return `${+d} ${MESES[+m - 1]} ${a}`; };
const pesos = (n, dec = 0) => n == null ? "—" : "$ " + Number(n).toLocaleString("es-CO", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const valor = (id, n) => pesos(n, SERIES[id]?.decimales ?? 0);
const pct = (a, b) => (a && b != null ? ((b - a) / a) * 100 : null);
const textoPct = (p, dec = 1) => (p == null ? "" : `${p > 0 ? "▲" : p < 0 ? "▼" : "="} ${Math.abs(p).toLocaleString("es-CO", { minimumFractionDigits: dec, maximumFractionDigits: dec })} %`);
const clasePct = (p, alReves = false) => (p == null || Math.abs(p) < 0.005 ? "igual" : (p > 0) !== alReves ? "sube" : "baja");

// ---------- datos ----------
export async function cargarResumen() {
  try {
    const r = await fetch("indicadores/resumen.json", { cache: "no-store" });
    if (r.status === 404) { estadoCarga = resumen ? "listo" : "vacio"; }
    else if (!r.ok) { estadoCarga = resumen ? "listo" : "error"; }
    else { resumen = await r.json(); estadoCarga = "listo"; }
  } catch {
    estadoCarga = resumen ? "listo" : "error";
  }
  pintarIndicadores();
  return resumen;
}

async function cargarSerie(id) {
  if (seriesCargadas.has(id)) return seriesCargadas.get(id);
  try {
    const r = await fetch(`indicadores/series/${id}.json`, { cache: "no-store" });
    if (!r.ok) throw new Error();
    const puntos = (await r.json()).puntos || [];
    seriesCargadas.set(id, puntos);
    return puntos;
  } catch {
    return resumen?.series?.[id]?.reciente || [];
  }
}

// ---------- gráficas ----------
// Línea (series diarias) o escalones (precios que cambian de vez en cuando).
function trazar(puntos, ancho, alto, { margen = 3, escalon = false, hastaHoy = false } = {}) {
  let pts = puntos.filter((p) => p[1] > 0).map(([f, v]) => [Date.parse(f + "T12:00:00Z"), v, f]);
  if (!pts.length) return null;
  if (hastaHoy) pts = [...pts, [Math.max(Date.now(), pts.at(-1)[0] + 1), pts.at(-1)[1], hoyBogota()]];
  // Muchos puntos (años de TRM): se dibuja uno de cada k, conservando el último.
  const maxPts = Math.max(60, Math.floor(ancho / 1.5));
  if (pts.length > maxPts) {
    const k = Math.ceil(pts.length / maxPts);
    pts = pts.filter((_, i) => i % k === 0 || i === pts.length - 1);
  }
  const t0 = pts[0][0], t1 = pts.at(-1)[0];
  const vs = pts.map((p) => p[1]);
  let min = Math.min(...vs), max = Math.max(...vs);
  if (max === min) { max += max * 0.01 || 1; min -= min * 0.01 || 1; }
  const x = (t) => margen + ((t - t0) / (t1 - t0 || 1)) * (ancho - 2 * margen);
  const y = (v) => margen + (1 - (v - min) / (max - min)) * (alto - 2 * margen);
  let d = `M${x(pts[0][0]).toFixed(1)} ${y(pts[0][1]).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    d += escalon ? ` H${x(pts[i][0]).toFixed(1)} V${y(pts[i][1]).toFixed(1)}` : ` L${x(pts[i][0]).toFixed(1)} ${y(pts[i][1]).toFixed(1)}`;
  }
  const area = `${d} L${x(t1).toFixed(1)} ${alto} L${x(t0).toFixed(1)} ${alto} Z`;
  return { d, area, x, y, min, max, t0, t1, pts };
}

function mini(puntos, { escalon = false, hastaHoy = false, clase = "" } = {}) {
  const t = trazar(puntos || [], 96, 32, { escalon, hastaHoy });
  if (!t || t.pts.length < 2) return `<svg class="mini-ind" viewBox="0 0 96 32" aria-hidden="true"><path d="M3 16 H93" class="plana"/></svg>`;
  return `<svg class="mini-ind ${clase}" viewBox="0 0 96 32" preserveAspectRatio="none" aria-hidden="true"><path d="${t.area}" class="area"/><path d="${t.d}"/></svg>`;
}

// ---------- pintar la pestaña ----------
// Movimiento (base común): se reescribe solo si cambió, para no repetir las animaciones;
// las primeras tarjetas entran escalonadas al abrir la app y las filas siguientes aparecen al llegar.
const INICIO = performance.now();
const claseEntrada = (i) => (i < 8 ? (performance.now() - INICIO < 1500 ? ` mv-entra" style="--i:${i + 2}` : "") : " mv-aparece");
const cifra = (n, dec = 0) => `<span data-mv-cuenta="${Number(n)}" data-mv-prefijo="$ " data-mv-decimales="${dec}">${escapar(pesos(n, dec))}</span>`;

export function pintarIndicadores() {
  const raiz = $("#indicadores-cuerpo");
  if (!raiz) return;
  pintarCabeza();
  if (raiz.contains(document.activeElement) && document.activeElement.closest("#conversor")) { pintarConversor(); return; }
  if (estadoCarga === "cargando" && !resumen) { raiz._html = null; raiz.innerHTML = `<p class="sutil">Cargando…</p>`; return; }
  if (!resumen) {
    raiz._html = null;
    raiz.innerHTML = `<div class="vacio-grande">
      <p><b>${estadoCarga === "error" ? "No pude leer los indicadores." : "Todavía no hay indicadores."}</b></p>
      <p>${estadoCarga === "error" ? "Revisa tu conexión e inténtalo de nuevo." : "Los arma el flujo «Indicadores» de GitHub Actions, cuatro veces al día. Puedes pedir la primera vuelta ahora."}</p>
      <p><button type="button" class="boton mv-presiona primario" data-ind-accion="actualizar">Actualizar ahora</button></p>
    </div>`;
    return;
  }
  const s = resumen.series || {};
  const tarjetas = ORDEN_SERIES.map((id, i) => tarjetaSerie(id, s[id], i)).join("");
  const canasta = resumen.canasta || [];
  const html = `
    <div class="rejilla-ind">${tarjetas}</div>
    ${conversor()}
    <div class="cabeza-lista cabeza-canasta">
      <h2>Canasta de mercado</h2>
      <span class="sutil">${canasta.length ? resumenCanasta(canasta) : ""}</span>
    </div>
    ${canasta.length ? `<div class="lista-precios">${canasta.map((p, i) => filaCanasta(p, i + ORDEN_SERIES.length)).join("")}</div>` : `<p class="sutil">La canasta está vacía. Se arma con la lista de <code>indicadores/canasta.json</code>.</p>`}
    <p class="ayuda pie-ind">Se actualiza cuatro veces al día. Dólar: TRM oficial de la Superfinanciera. Euro y real: TRM por la tasa del Banco Central Europeo. Gasolina y gas: precio promedio nacional que publica SICOM (cambia cada mes). Canasta: precio en línea de cada supermercado, sin domicilio. Tus propios productos (de Jumbo, Olímpica, Carulla y la mayoría de tiendas) los sigues en la pestaña Precios.</p>`;
  if (raiz._html !== html) { raiz._html = html; raiz.innerHTML = html; }
  pintarConversor();
}

function pintarCabeza() {
  const info = $("#indicadores-info");
  if (!info) return;
  const t = resumen?.revisado;
  const errores = Object.entries(resumen?.fuentes || {}).filter(([, f]) => f.error).map(([id]) => SERIES[id]?.nombre || id);
  info.innerHTML = [
    actualizando ? "Actualizando… tarda 2 o 3 minutos" : t ? `Revisado ${escapar(hace(t))}` : "",
    !actualizando && errores.length ? `<span class="texto-alerta">sin respuesta: ${escapar(errores.join(", "))}</span>` : "",
  ].filter(Boolean).join(" · ");
  const b = $("#boton-actualizar-ind");
  if (b) { b.disabled = !!actualizando; b.textContent = actualizando ? "Actualizando…" : "Actualizar ahora"; }
}

function tarjetaSerie(id, r, i) {
  const s = SERIES[id];
  if (!r || r.sinDatos) {
    return `<div class="tarjeta-ind sin-datos${claseEntrada(i)}"><span class="ti-nombre">${s.emoji} ${escapar(s.nombre)}</span><span class="sutil">Sin datos todavía</span></div>`;
  }
  const escalon = id === "gasolina" || id === "gnv";
  const [fecha, v] = r.ultimo;
  const dia = pct(r.anterior?.[1], v);
  const mes = pct(r.hace30?.[1], v);
  const etiquetaDia = escalon ? "en el último cambio" : "en el día";
  return `<button type="button" class="tarjeta-ind mv-vivo${claseEntrada(i)}" data-serie="${id}">
    <span class="ti-nombre">${s.emoji} ${escapar(s.nombre)} <span class="sutil">${escapar(s.corto)}</span></span>
    <span class="ti-valor">${v == null ? escapar(valor(id, v)) : cifra(v, SERIES[id]?.decimales ?? 0)}</span>
    <span class="ti-cambios">
      ${dia != null && r.anterior ? `<span class="fp-cambio ${clasePct(dia)}">${textoPct(dia, 2)}</span> <span class="sutil">${escapar(etiquetaDia)}</span>` : ""}
      ${mes != null && !escalon ? ` <span class="sutil">· 30 días</span> <span class="fp-cambio ${clasePct(mes)}">${textoPct(mes)}</span>` : ""}
    </span>
    ${mini(r.reciente, { escalon, hastaHoy: escalon })}
    <span class="ti-fecha sutil">${escalon ? `vigente desde ${escapar(fechaCorta(fecha))}` : escapar(fechaLarga(fecha))}</span>
  </button>`;
}

function resumenCanasta(canasta) {
  const con = canasta.filter((p) => p.precio);
  const total = con.reduce((a, p) => a + p.precio, 0);
  const inicial = con.reduce((a, p) => a + (p.inicial || p.precio), 0);
  const c = pct(inicial, total);
  return `${con.length} productos suman <b>${cifra(total)}</b>${c != null && Math.abs(c) >= 0.05 ? ` <span class="fp-cambio ${clasePct(c)}">${textoPct(c)}</span> desde que empezó` : ""}`;
}

function filaCanasta(p, i) {
  const c = pct(p.inicial, p.precio);
  const meta = [
    escapar(p.tienda || ""),
    p.disponible === false ? `<span class="texto-alerta">agotado</span>` : "",
    p.error ? `<span class="texto-alerta">sin leer</span>` : "",
    p.minimo && p.precio > p.minimo ? `mínimo <span class="sin-corte">${escapar(pesos(p.minimo))}</span>` : "",
  ].filter(Boolean).join(" · ");
  return `<button type="button" class="fila-precio mv-vivo${claseEntrada(i)}" data-producto="${escapar(p.id)}">
    <span class="fp-portada">${p.imagen ? `<img src="${escapar(p.imagen)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</span>
    <span class="fp-info"><span class="fp-nombre">${escapar(p.nombre)}</span><span class="fp-meta">${meta}</span></span>
    ${mini(p.historial, { escalon: true, hastaHoy: true })}
    <span class="fp-precio">${p.precio ? `<b>${escapar(pesos(p.precio))}</b>${c && Math.abs(c) >= 0.5 ? `<span class="fp-cambio ${clasePct(c)}">${textoPct(c, 0)}</span>` : ""}` : `<span class="sutil">—</span>`}</span>
  </button>`;
}

// ---------- conversor ----------
let conv = preferencia("conversor", { monto: 100, moneda: "usd", sentido: "a-cop" });
function conversor() {
  return `<div class="conversor" id="conversor">
    <span class="sutil">Convertir</span>
    <input type="number" id="conv-monto" min="0" step="any" inputmode="decimal" value="${escapar(conv.monto)}" aria-label="Monto">
    <select id="conv-moneda" class="selector" aria-label="Moneda">
      ${["usd", "eur", "brl"].map((m) => `<option value="${m}" ${conv.moneda === m ? "selected" : ""}>${m === "usd" ? "dólares" : m === "eur" ? "euros" : "reales"}</option>`).join("")}
    </select>
    <button type="button" class="boton mv-presiona boton-icono" id="conv-sentido" title="Cambiar el sentido">${conv.sentido === "a-cop" ? "→ pesos" : "← pesos"}</button>
    <b id="conv-resultado"></b>
  </div>`;
}
function pintarConversor() {
  const out = $("#conv-resultado");
  if (!out) return;
  const tasa = resumen?.series?.[conv.moneda]?.ultimo?.[1];
  const m = Number(conv.monto) || 0;
  if (!tasa) { out.textContent = "—"; return; }
  if (conv.sentido === "a-cop") out.textContent = `= ${pesos(m * tasa)}`;
  else out.textContent = `$ ${m.toLocaleString("es-CO")} = ${(m / tasa).toLocaleString("es-CO", { maximumFractionDigits: 2 })} ${conv.moneda.toUpperCase()}`;
}

// ---------- detalle ----------
const RANGOS = [["1m", "1 mes", 30], ["6m", "6 meses", 182], ["1a", "1 año", 365], ["5a", "5 años", 1826], ["todo", "Todo", 0]];
let detalle = null; // { tipo: "serie"|"producto", id }
let rango = preferencia("rangoInd", "6m");

async function abrirSerie(id) {
  detalle = { tipo: "serie", id };
  $("#indicador-cuerpo").innerHTML = `<p class="sutil">Cargando…</p>`;
  if (!$("#dialogo-indicador").open) $("#dialogo-indicador").showModal();
  await cargarSerie(id);
  pintarDetalle();
}

function abrirProducto(id) {
  detalle = { tipo: "producto", id };
  pintarDetalle();
  if (!$("#dialogo-indicador").open) $("#dialogo-indicador").showModal();
}

function graficaDetalle(puntos, id, { escalon = false } = {}) {
  const W = 600, H = 200;
  const t = trazar(puntos, W, H, { margen: 6, escalon, hastaHoy: escalon });
  if (!t) return `<p class="sutil">Sin datos en este periodo.</p>`;
  const datos = encodeURIComponent(JSON.stringify(t.pts.map((p) => [p[2], p[1]])));
  return `<figure class="grafica-precio grafica-ind" data-puntos="${datos}" data-id="${escapar(id)}">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Historial">
      <line x1="0" x2="${W}" y1="${t.y(t.max).toFixed(1)}" y2="${t.y(t.max).toFixed(1)}" class="guia"/>
      <line x1="0" x2="${W}" y1="${t.y(t.min).toFixed(1)}" y2="${t.y(t.min).toFixed(1)}" class="guia"/>
      <path d="${t.area}" class="area"/>
      <path d="${t.d}"/>
      <line class="cursor oculto" x1="0" x2="0" y1="0" y2="${H}"/>
      <circle class="cursor-punto oculto" r="4"/>
    </svg>
    <figcaption><span>${escapar(fechaCorta(t.pts[0][2]))}</span><span class="lectura">Toca la gráfica para ver un día</span><span>${escapar(fechaCorta(t.pts.at(-1)[2]))}</span></figcaption>
  </figure>`;
}

function pintarDetalle() {
  const cuerpo = $("#indicador-cuerpo");
  if (!detalle || !cuerpo) return;
  if (detalle.tipo === "serie") {
    const id = detalle.id;
    const s = SERIES[id];
    const r = resumen?.series?.[id];
    const todos = seriesCargadas.get(id) || r?.reciente || [];
    const escalon = id === "gasolina" || id === "gnv";
    const dias = RANGOS.find((x) => x[0] === rango)?.[2] ?? 182;
    let puntos = dias ? todos.filter((p) => p[0] >= sumarDias(hoyBogota(), -dias)) : todos;
    if (escalon && dias) { const previo = todos.filter((p) => p[0] < sumarDias(hoyBogota(), -dias)).at(-1); if (previo) puntos = [[sumarDias(hoyBogota(), -dias), previo[1]], ...puntos]; }
    const vs = puntos.map((p) => p[1]);
    const ultimo = todos.at(-1);
    const cambio = puntos.length > 1 ? pct(puntos[0][1], ultimo?.[1]) : null;
    const minimo = vs.length ? Math.min(...vs) : null, maximo = vs.length ? Math.max(...vs) : null;
    const fechaDe = (v) => puntos.find((p) => p[1] === v)?.[0];
    cuerpo.innerHTML = `
      <div class="detalle-cabeza"><h2>${s.emoji} ${escapar(s.nombre)}</h2>${cambio != null ? `<span class="pildora" data-clase="${clasePct(cambio) === "baja" ? "cumple" : clasePct(cambio) === "sube" ? "espera" : "bien"}">${textoPct(cambio)}</span>` : ""}</div>
      <p class="sutil">${escapar(s.unidad)}</p>
      <div class="precio-grande"><div>
        <b>${escapar(valor(id, ultimo?.[1]))}</b><span class="sutil">${ultimo ? escapar(escalon ? `desde ${fechaLarga(ultimo[0])}` : fechaLarga(ultimo[0])) : ""}</span>
        <div class="datos-precio">
          <span>Mínimo del periodo<b>${escapar(valor(id, minimo))}</b>${minimo != null ? `<i class="sutil">${escapar(fechaCorta(fechaDe(minimo)))}</i>` : ""}</span>
          <span>Máximo del periodo<b>${escapar(valor(id, maximo))}</b>${maximo != null ? `<i class="sutil">${escapar(fechaCorta(fechaDe(maximo)))}</i>` : ""}</span>
          ${r?.hace365 && !escalon ? `<span>Hace un año<b>${escapar(valor(id, r.hace365[1]))}</b></span>` : ""}
        </div>
      </div></div>
      <div class="chips rangos-ind">${RANGOS.map(([k, n]) => `<button type="button" class="chip mv-presiona" data-rango="${k}" aria-pressed="${k === rango}">${n}</button>`).join("")}</div>
      ${graficaDetalle(puntos, id, { escalon })}
      <p class="sutil detalle-revisada">Fuente: ${escapar(s.fuente)}. ${todos.length ? `Historial desde ${escapar(fechaLarga(todos[0][0]))}.` : ""}${escalon ? " El precio regulado cambia como mucho una vez al mes; se anota cada vez que cambia." : ""}</p>`;
  } else {
    const p = (resumen?.canasta || []).find((x) => x.id === detalle.id);
    if (!p) { cuerpo.innerHTML = `<p class="sutil">Este producto ya no está en la canasta.</p>`; return; }
    const c = pct(p.inicial, p.precio);
    cuerpo.innerHTML = `
      <div class="detalle-cabeza"><h2>${escapar(p.nombre)}</h2>${c != null ? `<span class="pildora" data-clase="${c < 0 ? "cumple" : c > 0 ? "espera" : "bien"}">${c ? textoPct(c, 0) : "Igual"}</span>` : ""}</div>
      <a class="enlace-pagina" href="${escapar(p.url)}" target="_blank" rel="noopener noreferrer">${escapar(p.nombreTienda || p.nombre)} · ${escapar(p.tienda || "")} ↗</a>
      <div class="precio-grande">
        ${p.imagen ? `<img src="${escapar(p.imagen)}" alt="" referrerpolicy="no-referrer">` : ""}
        <div>
          <b>${escapar(pesos(p.precio))}</b>${p.precioLista ? `<s class="sutil">${escapar(pesos(p.precioLista))}</s>` : ""}
          <div class="datos-precio">
            <span>Al empezar<b>${escapar(pesos(p.inicial))}</b></span>
            <span>Mínimo<b>${escapar(pesos(p.minimo))}</b></span>
            <span>Máximo<b>${escapar(pesos(p.maximo))}</b></span>
          </div>
        </div>
      </div>
      ${graficaDetalle(p.historial || [], "producto", { escalon: true })}
      <p class="sutil detalle-revisada">${p.desde ? `Siguiendo desde ${escapar(fechaLarga(p.desde))}. ` : ""}${p.error ? `<span class="texto-alerta">${escapar(p.error)}</span>` : "Se anota cada vez que cambia el precio."}</p>`;
  }
}

// Lectura de un día al tocar o pasar el dedo por la gráfica.
function leerGrafica(e) {
  const fig = e.target.closest(".grafica-ind");
  if (!fig) return;
  const svg = fig.querySelector("svg");
  const caja = svg.getBoundingClientRect();
  const pts = JSON.parse(decodeURIComponent(fig.dataset.puntos || "[]"));
  if (!pts.length) return;
  const vb = svg.viewBox.baseVal;
  const xRel = Math.min(1, Math.max(0, (e.clientX - caja.left) / caja.width));
  const t0 = Date.parse(pts[0][0] + "T12:00:00Z"), t1 = Date.parse(pts.at(-1)[0] + "T12:00:00Z");
  const objetivo = t0 + xRel * (t1 - t0);
  let mejor = pts[0];
  for (const p of pts) if (Date.parse(p[0] + "T12:00:00Z") <= objetivo) mejor = p; else break;
  const vs = pts.map((p) => p[1]);
  let min = Math.min(...vs), max = Math.max(...vs);
  if (max === min) { max += max * 0.01 || 1; min -= min * 0.01 || 1; }
  const m = 6;
  const x = m + ((Date.parse(mejor[0] + "T12:00:00Z") - t0) / (t1 - t0 || 1)) * (vb.width - 2 * m);
  const y = m + (1 - (mejor[1] - min) / (max - min)) * (vb.height - 2 * m);
  const linea = fig.querySelector(".cursor"), punto = fig.querySelector(".cursor-punto");
  linea.setAttribute("x1", x); linea.setAttribute("x2", x); linea.classList.remove("oculto");
  punto.setAttribute("cx", x); punto.setAttribute("cy", y); punto.classList.remove("oculto");
  const id = fig.dataset.id;
  fig.querySelector(".lectura").innerHTML = `<b>${escapar(id === "producto" ? pesos(mejor[1]) : valor(id, mejor[1]))}</b> · ${escapar(fechaLarga(mejor[0]))}`;
}

// ---------- actualizar ahora ----------
async function actualizarAhora() {
  const c = ctx.github();
  if (!c) { ctx.toast("Conecta la app con GitHub (botón de arriba) para pedir una actualización.", { largo: true }); return; }
  if (actualizando) return;
  try {
    const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repoApp)}/actions/workflows/indicadores.yml/dispatches`, {
      method: "POST",
      headers: { Authorization: `Bearer ${c.token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main" }),
    });
    if (r.status !== 204) {
      ctx.toast(r.status === 403 || r.status === 404 ? "GitHub no dejó pedirla: al token le falta «Actions: Read and write» sobre vigia-app." : `GitHub no aceptó el pedido (${r.status}).`, { largo: true });
      return;
    }
  } catch {
    ctx.toast("No pude conectar con GitHub.");
    return;
  }
  const antes = resumen?.revisado || 0;
  actualizando = { desde: Date.now() };
  pintarCabeza();
  ctx.toast("Actualizando… los datos nuevos llegan en 2 o 3 minutos");
  const seguir = async () => {
    await cargarResumen();
    seriesCargadas.clear();
    if ((resumen?.revisado || 0) > antes || Date.now() - actualizando.desde > 6 * 60e3) {
      const listo = (resumen?.revisado || 0) > antes;
      actualizando = null;
      pintarIndicadores();
      if (detalle) pintarDetalle();
      ctx.toast(listo ? "Indicadores al día" : "Aún no llegan los datos nuevos; revisa más tarde.");
      return;
    }
    setTimeout(seguir, 30000);
  };
  setTimeout(seguir, 60000);
}

// ---------- ajustes: avisos ----------
export function pintarAjustesIndicadores() {
  const f = $("#form-indicadores");
  if (!f) return;
  const a = { ...AVISOS_POR_DEFECTO(), ...(ctx.ajustes().indicadores || {}) };
  f.elements.dolarSobre.value = a.dolarSobre || "";
  f.elements.dolarBajo.value = a.dolarBajo || "";
  f.elements.dolarMovimiento.checked = !!a.dolarMovimiento;
  f.elements.gasolina.checked = !!a.gasolina;
  f.elements.canasta.checked = !!a.canasta;
  const usd = resumen?.series?.usd?.ultimo?.[1];
  $("#ayuda-dolar").textContent = usd ? `La TRM de hoy es ${pesos(usd, 2)}.` : "";
}

function guardarAjustesIndicadores() {
  const f = $("#form-indicadores");
  const n = (v) => (Number(v) > 0 ? Number(v) : null);
  ctx.guardarAjustes({
    dolarSobre: n(f.elements.dolarSobre.value),
    dolarBajo: n(f.elements.dolarBajo.value),
    dolarMovimiento: f.elements.dolarMovimiento.checked,
    gasolina: f.elements.gasolina.checked,
    canasta: f.elements.canasta.checked,
  });
}

// ---------- arranque ----------
export function iniciarIndicadores(opciones) {
  ctx = opciones;
  const vista = $("#vista-indicadores");
  vista.addEventListener("click", (e) => {
    const tarjeta = e.target.closest("[data-serie]");
    if (tarjeta) return abrirSerie(tarjeta.dataset.serie);
    const fila = e.target.closest("[data-producto]");
    if (fila) return abrirProducto(fila.dataset.producto);
    if (e.target.closest("[data-ind-accion='actualizar']")) return actualizarAhora();
    if (e.target.closest("#conv-sentido")) {
      conv.sentido = conv.sentido === "a-cop" ? "de-cop" : "a-cop";
      guardarPreferencia("conversor", conv);
      e.target.closest("#conv-sentido").textContent = conv.sentido === "a-cop" ? "→ pesos" : "← pesos";
      pintarConversor();
    }
  });
  vista.addEventListener("input", (e) => {
    if (e.target.id === "conv-monto" || e.target.id === "conv-moneda") {
      conv[e.target.id === "conv-monto" ? "monto" : "moneda"] = e.target.value;
      guardarPreferencia("conversor", conv);
      pintarConversor();
    }
  });
  $("#boton-actualizar-ind").addEventListener("click", actualizarAhora);
  const dlg = $("#dialogo-indicador");
  dlg.addEventListener("click", (e) => {
    const r = e.target.closest("[data-rango]");
    if (r) { rango = r.dataset.rango; guardarPreferencia("rangoInd", rango); pintarDetalle(); return; }
    if (e.target.closest(".grafica-ind")) leerGrafica(e);
    if (e.target === dlg || e.target.closest("[data-cerrar]")) dlg.close();
  });
  dlg.addEventListener("pointermove", (e) => { if (e.target.closest(".grafica-ind")) leerGrafica(e); });
  dlg.addEventListener("close", () => { detalle = null; });
  $("#form-indicadores").addEventListener("change", guardarAjustesIndicadores);
  $("#form-indicadores").addEventListener("submit", (e) => e.preventDefault());
  cargarResumen();
}
