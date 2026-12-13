// Vigía · la app: lista de páginas vigiladas, detalle con historial, ajustes de avisos (ntfy),
// estado del revisor automático (GitHub Actions) y sincronización cifrada.
import { crearDocumento, ESTADOS } from "./comun/documento.js";
import { aRegistros, desdeRegistros } from "./registros.js";
import { describirRegla, nombreDe, opciones, REGLAS, formatoPrecio, aplicarPrecio, esSoloPC } from "./motor.js";
import { APPS_POR_DEFECTO, listaDeApps } from "./misapps.js";
import { AVISOS_POR_DEFECTO } from "./indicadores.js";
import { iniciarIndicadores, pintarIndicadores, pintarAjustesIndicadores, cargarResumen } from "./vista-indicadores.js";
import { VERSION, $, $$, nuevoId, clonar, escapar, preferencia, guardarPreferencia, temaAleatorio, hace, cuando, dominio } from "./nucleo.js";

// Estilos del sistema de diseño "Apps de Mateo" (los colores están en css/temas.css).
const ESTILOS = [
  { id: "sereno", nombre: "Sereno", muestra: ["#f2ede3", "#33452f", "#dce3d0", "#fbf8f2"],
    letra: "Fraunces, Georgia, serif", peso: 400,
    fuentes: "family=Fraunces:opsz,wght@9..144,400;9..144,500&family=Manrope:wght@400;500;600;700" },
  { id: "daylight", nombre: "Daylight", muestra: ["#f7f5f0", "#7c84d6", "#f7de7e", "#1d2252"],
    letra: "Outfit, system-ui, sans-serif", peso: 500,
    fuentes: "family=Outfit:wght@300;400;500;600" },
  { id: "panel", nombre: "Panel", muestra: ["#161714", "#ee6b2f", "#d6d9c2", "#2e2f29"],
    letra: "'Space Grotesk', system-ui, sans-serif", peso: 600,
    fuentes: "family=Space+Grotesk:wght@400;500;600;700&family=DotGothic16" },
  { id: "gatitos", nombre: "Gatitos", muestra: ["#fbf7f0", "#1e1b33", "#f9c393", "#ffffff"],
    letra: "Fredoka, Nunito, sans-serif", peso: 600,
    fuentes: "family=Fredoka:wght@400;500;600;700&family=Nunito:wght@400;600;700;800" },
  { id: "tinta", nombre: "Tinta", muestra: ["#ffffff", "#111111", "#e4e3de", "#111111"],
    letra: "Montserrat, Nunito, sans-serif", peso: 800,
    fuentes: "family=Montserrat:wght@500;600;700;800&family=Nunito:wght@400;600;700;800" },
  // Sobrio (base común diseno-apps): fuentes: null → la letra viene en css/fuentes-sobrio.css.
  ...(window.Apariencia ? [window.Apariencia.ESTILO_SOBRIO] : []),
];
function estiloCompartido() {
  try { const e = localStorage.getItem("apps:estilo"); if (ESTILOS.some((x) => x.id === e)) return e; } catch {}
  return "sereno";
}

const AJUSTES = () => ({ ntfyServidor: "https://ntfy.sh", ntfyTema: "", ntfyToken: "", repoApp: "vigia-app", indicadores: AVISOS_POR_DEFECTO() });
const datosIniciales = () => ({ ajustes: AJUSTES(), vigias: [], estados: {}, revisor: null, misapps: null, indicadores: null });

function normalizarDatos(d) {
  if (!d || typeof d !== "object") return datosIniciales();
  d.ajustes = { ...AJUSTES(), ...(d.ajustes || {}) };
  d.ajustes.indicadores = { ...AVISOS_POR_DEFECTO(), ...(d.ajustes.indicadores || {}) };
  d.vigias = Array.isArray(d.vigias) ? d.vigias.filter((v) => v && v.id && v.url) : [];
  for (const v of d.vigias) {
    if (!Object.values(REGLAS).includes(v.regla)) v.regla = REGLAS.desaparece;
    v.donde = v.donde === "codigo" ? "codigo" : "visible";
    v.texto ??= "";
    v.activo = v.activo !== false;
    if (v.regla === REGLAS.precio) v.objetivo = Number(v.objetivo) > 0 ? Number(v.objetivo) : null;
  }
  d.estados = d.estados && typeof d.estados === "object" ? d.estados : {};
  d.revisor ??= null;
  d.misapps ??= null;
  d.indicadores ??= null;
  return d;
}

let listo = false;
let datos = datosIniciales();
const sync = await crearDocumento({
  app: "vigia",
  version: VERSION,
  inicial: datosIniciales,
  aRegistros,
  desdeRegistros,
  pedirContrasena,
  alCambiar: ({ estado: e, mensaje, datosCambiaron }) => {
    if (!listo) return;
    if (datosCambiaron) {
      datos = normalizarDatos(clonar(sync.datos));
      aplicarApariencia();
      pintar();
      revisarPedido();
    }
    pintarEstadoSync(e, mensaje);
  },
});
datos = normalizarDatos(clonar(sync.datos));

// Lo que escribe el revisor (estados y "revisor") siempre se toma de lo último sincronizado:
// así la app nunca pisa ni borra por error lo que el revisor encontró.
// La excepción: los precios que trae el favorito desde tu carro (estadosNuevos).
function guardar(estadosNuevos = {}) {
  const ultimo = sync.datos || {};
  const ids = new Set(datos.vigias.map((v) => v.id));
  const estados = {};
  for (const [id, e] of Object.entries({ ...(ultimo.estados || {}), ...estadosNuevos })) if (ids.has(id)) estados[id] = e;
  datos.estados = clonar(estados);
  datos.revisor = ultimo.revisor ? clonar(ultimo.revisor) : null;
  datos.misapps = ultimo.misapps ? clonar(ultimo.misapps) : null;
  datos.indicadores = ultimo.indicadores ? clonar(ultimo.indicadores) : null;
  sync.guardar(clonar(datos));
}

// ---------- apariencia ----------
const K_TEMA = "vigia:tema";
const TEMAS = ["auto", "claro", "oscuro", "negro"];
function temaDispositivo() {
  try { const t = localStorage.getItem(K_TEMA); if (TEMAS.includes(t)) return t; } catch {}
  return "auto";
}
function aplicarApariencia() {
  if (!ESTILOS.some((x) => x.id === datos.ajustes.estilo)) datos.ajustes.estilo = estiloCompartido();
  const estilo = ESTILOS.find((x) => x.id === datos.ajustes.estilo);
  const tema = temaDispositivo();
  const modo = tema !== "auto" ? tema : matchMedia("(prefers-color-scheme: light)").matches ? "claro" : "oscuro";
  const raiz = document.documentElement;
  raiz.dataset.estilo = estilo.id;
  raiz.dataset.modo = modo;
  raiz.dataset.tema = modo === "claro" ? "claro" : "oscuro";
  const enlace = $("#fuentes-estilo");
  if (enlace && estilo.fuentes) {
    const href = `https://fonts.googleapis.com/css2?${estilo.fuentes}&display=swap`;
    if (enlace.href !== href) enlace.href = href;
  } else if (enlace) enlace.removeAttribute("href");
  const fondo = getComputedStyle(raiz).getPropertyValue("--bg").trim() || "#1a1d18";
  $('meta[name="theme-color"]').setAttribute("content", fondo);
  try {
    localStorage.setItem("vigia:apariencia", JSON.stringify({ tema, estilo: estilo.id, fondo }));
    localStorage.setItem("apps:estilo", estilo.id);
  } catch {}
}
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => aplicarApariencia());
// Otro tono de Sobrio (aquí o en otra app): el color de la barra del celular sigue al fondo nuevo.
document.addEventListener("apariencia:cambio", () => { if (listo) aplicarApariencia(); });

// ---------- movimiento (base común: js/movimiento.js) ----------
// Solo se escribe el HTML si cambió: así lo que ya está en pantalla no se vuelve a animar
// en cada repintado (cada 30 s y en cada sincronización).
function ponerHTML(el, html) {
  if (el._html === html) return;
  el._html = html;
  el.innerHTML = html;
}
// Al abrir la app, las tarjetas de la vista entran escalonadas (efecto 1); después, las filas
// de listas largas aparecen al llegar a ellas (S1).
const INICIO = performance.now();
function claseEntrada(i) {
  if (i < 8) return performance.now() - INICIO < 1500 ? ` mv-entra" style="--i:${i + 2}` : "";
  return " mv-aparece";
}

// ---------- GitHub: el revisor ----------
function configGithub() {
  try {
    const c = JSON.parse(localStorage.getItem("vigia:sync"));
    return c && c.owner && c.token ? c : null;
  } catch {
    return null;
  }
}
const repoApp = () => (datos.ajustes.repoApp || "vigia-app").trim();
const cabeceras = (token) => ({
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
});

// Últimas rondas del revisor (de la API de Actions; el repo de la app es público).
let rondas = { cargado: false };
async function consultarRondas() {
  const c = configGithub();
  if (!c) { rondas = { cargado: true, sinConexion: true }; pintarRevisor(); return; }
  const url = `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(repoApp())}/actions/workflows/revisar.yml/runs?per_page=12`;
  try {
    let r = await fetch(url, { headers: cabeceras(c.token), cache: "no-store" });
    if (r.status === 401 || r.status === 403) r = await fetch(url, { headers: cabeceras(null), cache: "no-store" });
    if (r.status === 404) { rondas = { cargado: true, noEncontrado: true }; }
    else if (!r.ok) { rondas = { cargado: true, fallo: true }; }
    else {
      const lista = (await r.json()).workflow_runs || [];
      const fecha = (x) => Date.parse(x.updated_at || x.run_started_at || x.created_at);
      const ultima = lista[0] || null;
      const ok = lista.find((x) => x.status === "completed" && x.conclusion === "success");
      rondas = {
        cargado: true,
        ultima: ultima && { estado: ultima.status, resultado: ultima.conclusion, t: fecha(ultima), url: ultima.html_url },
        ultimaOk: ok ? fecha(ok) : null,
        enCurso: lista.some((x) => x.status !== "completed"),
      };
    }
  } catch {
    rondas = { cargado: true, fallo: true };
  }
  pintarRevisor();
  pintarLista();
}

let pedido = null; // { id, desde }
async function revisarAhora({ silencioso = false, precios = false } = {}) {
  const c = configGithub();
  if (!c) { abrirConectar(); return false; }
  if (pedido) return true;
  pedido = { id: "", desde: Date.now() };
  pintarRevisor();
  try {
    await sync.sincronizar({ interactivo: !silencioso }); // primero suben las vigías nuevas o editadas
    const id = (precios ? "p:" : "") + nuevoId(); // "p:" = revisar también todos los precios
    const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(repoApp())}/actions/workflows/revisar.yml/dispatches`, {
      method: "POST",
      headers: { ...cabeceras(c.token), "Content-Type": "application/json" },
      body: JSON.stringify({ ref: "main", inputs: { pedido: id } }),
    });
    if (r.status !== 204) {
      pedido = null;
      pintarRevisor();
      if (!silencioso) {
        mostrarToast(r.status === 403 || r.status === 404
          ? "No pude pedir la revisión: al token le falta «Actions: Read and write» sobre vigia-app, o el revisor aún no está en GitHub."
          : `GitHub no aceptó el pedido (${r.status}).`, { largo: true });
      }
      return false;
    }
    pedido = { id, desde: Date.now() };
    pintarRevisor();
    mostrarToast(silencioso ? "Guardado · pedí una primera revisión" : precios ? "Revisando los precios… tarda unos minutos" : "Revisando… tarda cerca de un minuto");
    setTimeout(seguirPedido, 15000);
    return true;
  } catch {
    pedido = null;
    pintarRevisor();
    if (!silencioso) mostrarToast("No pude conectar con GitHub.");
    return false;
  }
}

async function seguirPedido() {
  if (!pedido?.id) return;
  await sync.sincronizar();
  if (!pedido?.id || revisarPedido()) return; // ya llegó (pudo atenderse al sincronizar)
  consultarRondas();
  if (Date.now() - pedido.desde > (pedido.id.startsWith("p:") ? 9 : 4) * 60 * 1000) {
    pedido = null;
    pintarRevisor();
    mostrarToast("La revisión está tardando; los resultados llegarán solos.");
    return;
  }
  setTimeout(seguirPedido, 8000);
}

// ¿Ya llegó la respuesta al "Revisar ahora"?
function revisarPedido() {
  if (!pedido?.id || datos.revisor?.pedido !== pedido.id) return false;
  pedido = null;
  mostrarToast("Revisión lista");
  consultarRondas();
  pintar();
  return true;
}

// ---------- pintar ----------
function pintar() {
  pintarRevisor();
  pintarVista();
  pintarLista();
  pintarPrecios();
  pintarMisApps();
  pintarIndicadores();
  if ($("#dialogo-detalle").open) pintarDetalle();
}

// ---------- pestañas: Páginas / Precios ----------
const VISTAS = ["paginas", "precios", "indicadores", "apps"];
const vistaDelHash = () => ({ "#precios": "precios", "#apps": "apps", "#indicadores": "indicadores" })[location.hash] || null;
let vista = vistaDelHash() || preferencia("vista", "paginas");
if (!VISTAS.includes(vista)) vista = "paginas";
function pintarVista() {
  for (const b of $$("#pestanas [data-vista]")) b.setAttribute("aria-pressed", String(b.dataset.vista === vista));
  for (const v of VISTAS) $(`#vista-${v}`).classList.toggle("oculto", vista !== v);
  const caidas = problemasMisApps().length;
  const insApps = $("#insignia-apps");
  insApps.textContent = caidas;
  insApps.classList.toggle("oculto", !caidas);
  const nuevos = datos.vigias.filter((v) => v.regla === REGLAS.precio && hayNovedad(v)).length;
  const ins = $("#insignia-precios");
  ins.textContent = nuevos;
  ins.classList.toggle("oculto", !nuevos);
}
$("#pestanas").addEventListener("click", (e) => {
  const b = e.target.closest("[data-vista]");
  if (!b) return;
  const antes = VISTAS.indexOf(vista);
  vista = b.dataset.vista;
  guardarPreferencia("vista", vista);
  if (vistaDelHash()) history.replaceState(null, "", location.pathname + location.search);
  const cambio = () => pintarVista();
  if (window.Movimiento && VISTAS.indexOf(vista) !== antes) Movimiento.transicion(cambio, { direccion: VISTAS.indexOf(vista) < antes ? "atras" : "adelante" });
  else cambio();
  if (vista === "indicadores") cargarResumen();
});

function textoRevisor() {
  if (!configGithub()) return { tono: "apagado", texto: "Conecta la app con GitHub para que el revisor pueda leer lo que vigilas." };
  if (pedido) return { tono: "trabajando", texto: pedido.id ? "Revisando ahora…" : "Pidiendo la revisión…" };
  if (!rondas.cargado) return { tono: "apagado", texto: "Consultando el revisor…" };
  if (rondas.noEncontrado) return { tono: "alerta", texto: `No encuentro el revisor en ${configGithub().owner}/${repoApp()}. ¿Ya está subido el repo de la app?` };
  if (rondas.fallo) return { tono: "apagado", texto: "No pude consultar el revisor ahora." };
  const u = rondas.ultima;
  if (!u) return { tono: "alerta", texto: "El revisor aún no ha corrido. Activa los secretos en Ajustes → Revisor automático." };
  if (u.estado !== "completed") return { tono: "trabajando", texto: "Revisando ahora…" };
  if (u.resultado !== "success") {
    return { tono: "alerta", texto: `La última ronda falló (${hace(u.t)}). Revisa los secretos VIGIA_TOKEN y VIGIA_CLAVE en Ajustes → Revisor automático.` };
  }
  return { tono: "bien", texto: `Pasa cada 5 minutos · última ronda ${hace(u.t)}` };
}

function pintarRevisor() {
  const t = textoRevisor();
  const sinAvisos = !datos.ajustes.ntfyTema;
  $("#revisor").innerHTML = `
    <div class="revisor-fila">
      <span class="revisor-punto" data-tono="${t.tono}"></span>
      <div class="revisor-texto"><b>Revisor automático</b><span>${escapar(t.texto)}</span></div>
      <button type="button" class="boton mv-presiona" id="boton-revisar" ${pedido ? "disabled" : ""}>${pedido ? "Revisando…" : "Revisar ahora"}</button>
    </div>
    ${sinAvisos ? `<p class="revisor-aviso">Aún no configuras los avisos al celular. <button type="button" class="enlace" data-accion-app="ajustes-ntfy">Configurarlos</button></p>` : ""}`;
}

function situacion(v) {
  const e = datos.estados[v.id];
  if (!v.activo) return { clase: "pausada", texto: "Pausada" };
  if (e?.error) return { clase: "alerta", texto: "No puedo revisarla" };
  if (!e?.desde) return { clase: "espera", texto: "Esperando revisión" };
  if (e.cumple) return { clase: "cumple", texto: v.regla === REGLAS.aparece ? "¡Apareció!" : "¡Ya no está!" };
  if (v.regla === REGLAS.cambia && e.cumpleDesde && e.cumpleDesde > (v.visto || 0)) return { clase: "cumple", texto: "Cambió" };
  return { clase: "bien", texto: "Vigilando" };
}

// Cuándo se revisó de verdad: el estado guarda la hora como mucho cada hora, pero si la última
// ronda del revisor salió bien y la vigía no tiene errores, se revisó en esa ronda.
function revisadaEn(v) {
  const e = datos.estados[v.id];
  if (!e?.desde) return null;
  const ronda = v.activo && !e.error && rondas.ultimaOk ? rondas.ultimaOk : 0;
  return Math.max(e.revisadaEn || 0, ronda);
}

const hayNovedad = (v) => {
  const e = datos.estados[v.id];
  return !!e?.eventos?.some((x) => x.tipo === "cumple" && x.t > (v.visto || 0));
};

const paginas = () => datos.vigias.filter((v) => v.regla !== REGLAS.precio);
const preciosVigias = () => datos.vigias.filter((v) => v.regla === REGLAS.precio);

function pintarLista() {
  const lista = $("#lista");
  if (!paginas().length) {
    lista._html = null;
    lista.innerHTML = `<div class="vacio-grande">
      <p><b>Aún no vigilas ninguna página.</b></p>
      <p>Pega el enlace de una página y dime qué esperar: que aparezca o desaparezca un texto, o que cambie. Te aviso al celular.</p>
    </div>`;
    return;
  }
  ponerHTML(lista, paginas().map((v, i) => {
    const e = datos.estados[v.id];
    const s = situacion(v);
    const ultimo = e?.eventos?.[0];
    const rev = revisadaEn(v);
    return `<button type="button" class="tarjeta-vigia mv-vivo${claseEntrada(i)}" data-id="${escapar(v.id)}" data-clase="${s.clase}">
      <span class="tv-cabeza">
        <span class="tv-nombre">${escapar(nombreDe(v))}</span>
        ${hayNovedad(v) ? `<span class="insignia">Nuevo</span>` : ""}
        <span class="pildora" data-clase="${s.clase}">${escapar(s.texto)}</span>
      </span>
      <span class="tv-dominio">${escapar(dominio(v.url))}${v.urgente ? ` · <span class="urgente">urgente</span>` : ""}</span>
      <span class="tv-regla">${escapar(describirRegla(v))}</span>
      ${ultimo ? `<span class="tv-ultimo">${escapar(ultimo.texto)} <span class="sutil">· ${escapar(hace(ultimo.t))}</span></span>` : ""}
      <span class="tv-pie">${!v.activo ? "En pausa: no se revisa." : rev ? `Revisada ${escapar(hace(rev))}` : e?.error ? "Lo intento de nuevo en cada ronda." : "La revisaré en los próximos minutos."}</span>
    </button>`;
  }).join(""));
}


// ---------- Mis apps (las revisa el revisor en cada ronda) ----------
function problemasMisApps() {
  const m = datos.misapps;
  if (!m || datos.ajustes.misAppsActivo === false) return [];
  const out = [];
  for (const a of Object.values(m.apps || {})) if (a.fallos >= 2) out.push(a.nombre);
  for (const r of Object.values(m.acciones || {})) for (const w of r.workflows || []) if (["failure", "timed_out", "startup_failure"].includes(w.conclusion) || w.atrasado) out.push(w.nombre);
  return out;
}

function pintarMisApps() {
  const caja = $("#lista-apps");
  const m = datos.misapps;
  const lista = listaDeApps(datos.ajustes);
  if (datos.ajustes.misAppsActivo === false) {
    caja._html = null;
    caja.innerHTML = `<div class="vacio-grande"><p><b>Mis apps está en pausa.</b></p><p>Actívalo en Ajustes → Mis apps.</p></div>`;
    $("#resumen-apps").textContent = "";
    return;
  }
  if (!m) {
    caja._html = null;
    caja.innerHTML = `<div class="vacio-grande"><p><b>Aún no hay revisión.</b></p><p>El revisor mira tus ${lista.length} apps en su próxima ronda (cada 5 minutos).</p></div>`;
    $("#resumen-apps").textContent = "";
    return;
  }
  const owner = configGithub()?.owner || "";
  const caidas = lista.filter((a) => (m.apps?.[a.carpeta]?.fallos || 0) >= 2).length;
  $("#resumen-apps").textContent = (caidas ? `${caidas} sin responder` : "Todas responden") + (m.revisadaEn ? ` · revisadas ${hace(Math.max(m.revisadaEn, rondas.ultimaOk || 0))}` : "");
  ponerHTML(caja, lista.map((a, i) => {
    const e = m.apps?.[a.carpeta];
    const acc = m.acciones?.[a.carpeta];
    let clase = "espera", texto = "Esperando revisión";
    if (e) {
      if (e.ok) { clase = "bien"; texto = "En línea"; }
      else if (e.fallos >= 2) { clase = "alerta"; texto = "Caída"; }
      else { clase = "espera"; texto = "No respondió, reviso otra vez"; }
    }
    const malos = (acc?.workflows || []).filter((w) => ["failure", "timed_out", "startup_failure"].includes(w.conclusion) || w.atrasado);
    if (e?.ok && malos.length) { clase = "alerta"; texto = "Revisa sus Actions"; }
    const filasAcc = !acc ? "" : !acc.acceso
      ? `<span class="tv-pie">Sus Actions no se ven: es privado (agrega el secreto VIGIA_MONITOR_TOKEN para verlas).</span>`
      : (acc.workflows || []).map((w) => {
          const mal = ["failure", "timed_out", "startup_failure"].includes(w.conclusion);
          const estadoW = mal ? "falló" : w.apagado ? "GitHub apagó su horario" : w.atrasado ? "atrasado" : w.conclusion === "success" ? "bien" : w.conclusion || "—";
          return `<span class="tv-regla">${mal || w.atrasado ? "⚠︎ " : ""}${escapar(w.nombre)}: ${escapar(estadoW)} <span class="sutil">· ${escapar(hace(w.t))}</span>${w.url && (mal || w.atrasado) ? ` · <a href="${escapar(w.url)}" target="_blank" rel="noopener">ver</a>` : ""}</span>`;
        }).join("");
    const url = owner ? `https://${owner.toLowerCase()}.github.io/${a.carpeta}/` : "";
    return `<div class="tarjeta-vigia${claseEntrada(i)}" data-clase="${clase}">
      <span class="tv-cabeza">
        <span class="tv-nombre">${escapar(a.nombre)}</span>
        <span class="pildora" data-clase="${clase}">${escapar(texto)}</span>
      </span>
      <span class="tv-dominio">${url ? `<a href="${escapar(url)}" target="_blank" rel="noopener">${escapar(a.carpeta)}</a>` : escapar(a.carpeta)}${e?.caidaDesde ? ` · caída ${escapar(hace(e.caidaDesde))}` : ""}${e && !e.ok && e.status ? ` · error ${e.status}` : ""}</span>
      ${filasAcc}
    </div>`;
  }).join(""));
}

// --- ajustes: Mis apps ---
function pintarAjustesMisApps() {
  const f = $("#form-misapps");
  f.activo.checked = datos.ajustes.misAppsActivo !== false;
  const lista = Array.isArray(datos.ajustes.misApps) && datos.ajustes.misApps.length ? datos.ajustes.misApps : APPS_POR_DEFECTO;
  f.lista.value = lista.filter((a) => a.activo !== false).map((a) => `${a.carpeta}, ${a.nombre}`).join("\n");
}
let temporizadorApps;
$("#form-misapps").addEventListener("input", () => {
  clearTimeout(temporizadorApps);
  temporizadorApps = setTimeout(() => {
    const f = $("#form-misapps");
    datos.ajustes.misAppsActivo = f.activo.checked;
    datos.ajustes.misApps = f.lista.value.split("\n").map((l) => l.trim()).filter(Boolean).map((l) => {
      const [carpeta, ...resto] = l.split(",");
      const c = carpeta.trim();
      return { carpeta: c, nombre: resto.join(",").trim() || c.replace(/-app$/, "") };
    });
    guardar();
    pintarMisApps();
    pintarVista();
  }, 700);
});
$("#form-misapps").addEventListener("submit", (e) => e.preventDefault());

// ---------- detalle ----------
let detalleId = null;

function resaltar(fragmento, texto) {
  let html = escapar(fragmento);
  for (const op of opciones(texto)) {
    const re = new RegExp(escapar(op).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
    html = html.replace(re, (m) => `<mark>${m}</mark>`);
  }
  return html;
}

const ICONO_EVENTO = { inicio: "●", cumple: "★", vuelve: "↺", error: "!", recupera: "✓" };

function pintarDetalle() {
  const v = datos.vigias.find((x) => x.id === detalleId);
  if (!v) { $("#dialogo-detalle").close(); return; }
  if (v.regla === REGLAS.precio) { pintarDetallePrecio(v); return; }
  const e = datos.estados[v.id];
  const s = situacion(v);
  const rev = revisadaEn(v);
  let encontrado = "";
  if (v.regla !== REGLAS.cambia && e?.desde && !e.error) {
    encontrado = e.fragmento
      ? `<h3>Dónde lo encontré${e.veces > 1 ? ` (${e.veces} veces)` : ""}</h3><pre class="fragmento">${resaltar(e.fragmento, v.texto)}</pre>`
      : `<h3>Dónde lo encontré</h3><p class="sutil">${v.regla === REGLAS.aparece ? "Todavía no está en la página." : "Ya no está en la página."}</p>`;
  }
  const eventos = e?.eventos || [];
  $("#detalle").innerHTML = `
    <div class="detalle-cabeza">
      <h2>${escapar(nombreDe(v))}</h2>
      <span class="pildora" data-clase="${s.clase}">${escapar(s.texto)}</span>
    </div>
    <a class="enlace-pagina" href="${escapar(v.url)}" target="_blank" rel="noopener noreferrer">${escapar(e?.titulo || dominio(v.url))} ↗</a>
    <p class="detalle-regla">${escapar(describirRegla(v))}${v.urgente ? " · aviso urgente" : ""}</p>
    <p class="sutil detalle-revisada">${!v.activo ? "En pausa." : rev ? `Revisada ${escapar(hace(rev))}.` : "Aún no la he revisado. El revisor pasa cada 5 minutos, o toca «Revisar ahora»."}
      ${e?.error ? `<br><span class="texto-alerta">${escapar(e.error)} (desde ${escapar(cuando(e.errorDesde))})</span>` : ""}</p>
    <div class="botones-fila"><button type="button" class="boton mv-presiona" data-accion-app="revisar" ${pedido ? "disabled" : ""}>${pedido ? "Revisando…" : "Revisar ahora"}</button></div>
    ${encontrado}
    <h3>Historial</h3>
    ${eventos.length ? `<ol class="historial">${eventos.map((x) => `
      <li data-tipo="${escapar(x.tipo)}">
        <span class="ev-icono" aria-hidden="true">${ICONO_EVENTO[x.tipo] || "·"}</span>
        <div class="ev-cuerpo">
          <span class="ev-texto">${escapar(x.texto)}</span>
          ${x.detalle?.length ? `<pre class="ev-detalle">${x.detalle.map(escapar).join("\n")}</pre>` : ""}
          <span class="ev-fecha">${escapar(cuando(x.t))}${x.avisado === true ? " · te avisé al celular" : x.avisado === false ? ` · <span class="texto-alerta">no pude avisarte al celular</span>` : ""}</span>
        </div>
      </li>`).join("")}</ol>` : `<p class="sutil">Todavía no hay nada.</p>`}`;
  $("#boton-pausar").textContent = v.activo ? "Pausar" : "Reanudar";
}

function abrirDetalle(id) {
  detalleId = id;
  const v = datos.vigias.find((x) => x.id === id);
  if (!v) return;
  pintarDetalle();
  $("#dialogo-detalle").showModal();
  // Al verla, deja de ser "nuevo" (solo se guarda si había algo nuevo).
  if (hayNovedad(v) || (v.regla === REGLAS.cambia && datos.estados[v.id]?.cumpleDesde > (v.visto || 0))) {
    v.visto = Date.now();
    guardar();
    pintarLista();
    pintarPrecios();
    pintarVista();
  }
}

$("#lista").addEventListener("click", (e) => {
  const t = e.target.closest(".tarjeta-vigia");
  if (t) abrirDetalle(t.dataset.id);
});

$("#boton-pausar").addEventListener("click", () => {
  const v = datos.vigias.find((x) => x.id === detalleId);
  if (!v) return;
  v.activo = !v.activo;
  guardar();
  pintar();
  mostrarToast(v.activo ? "Reanudada" : "En pausa");
});

$("#boton-borrar").addEventListener("click", () => {
  const v = datos.vigias.find((x) => x.id === detalleId);
  if (!v || !confirm(`¿Dejar de vigilar «${nombreDe(v)}»? Se borra también su historial.`)) return;
  datos.vigias = datos.vigias.filter((x) => x.id !== v.id);
  guardar();
  $("#dialogo-detalle").close();
  pintar();
  mostrarToast("Borrada");
});

$("#boton-editar").addEventListener("click", () => {
  $("#dialogo-detalle").close();
  abrirVigia(detalleId);
});

// ---------- precios ----------
const GRUPOS = { carrito: "Carrito", guardado: "Guardados" };
let filtroPrecios = preferencia("filtroPrecios", "todos");
let ordenPrecios = preferencia("ordenPrecios", "reciente");

const cambioPct = (e) => (e?.inicial && e?.precio != null ? Math.round(((e.precio - e.inicial) / e.inicial) * 100) : 0);
// Sin precio en la página: para Buscalibre lo anota la Estación (suele ser que el libro se agotó).
// El 403 que dejó el revisor antes de pasar Buscalibre a la Estación no cuenta.
const sinPrecio = (v, e) => !!e?.error && !(esSoloPC(v, e) && /\(403\)/.test(e.error));
const ultimaBaja = (e) => e?.eventos?.find((x) => x.tipo === "cumple")?.t || 0;

// Línea escalonada del historial de precios (hasta hoy).
function trazo(e, ancho, alto, margen = 2) {
  const h = (e?.historial || []).filter((p) => p[1] > 0);
  if (!h.length) return null;
  const pts = [...h, [Math.max(Date.now(), h.at(-1)[0] + 1), h.at(-1)[1]]];
  const t0 = pts[0][0];
  const t1 = pts.at(-1)[0];
  const precios = pts.map((p) => p[1]);
  let min = Math.min(...precios);
  let max = Math.max(...precios);
  if (max === min) { max += 1; min -= 1; }
  const x = (t) => margen + ((t - t0) / (t1 - t0 || 1)) * (ancho - 2 * margen);
  const y = (p) => margen + (1 - (p - min) / (max - min)) * (alto - 2 * margen);
  let d = `M${x(pts[0][0]).toFixed(1)} ${y(pts[0][1]).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) d += ` H${x(pts[i][0]).toFixed(1)} V${y(pts[i][1]).toFixed(1)}`;
  return { d, x, y, min, max, t0, t1, cambios: h };
}

function miniGrafica(e) {
  const t = trazo(e, 72, 26);
  if (!t || t.cambios.length < 2) return `<svg class="mini-grafica" viewBox="0 0 72 26" aria-hidden="true"><path d="M2 13 H70" class="plana"/></svg>`;
  return `<svg class="mini-grafica" viewBox="0 0 72 26" aria-hidden="true"><path d="${t.d}"/></svg>`;
}

function filaPrecio(v, i) {
  const e = datos.estados[v.id];
  const c = cambioPct(e);
  const nombre = v.nombre || e?.nombreProducto || nombreDe(v);
  let precio;
  if (!v.activo) precio = `<span class="sutil">En pausa</span>`;
  else if (e?.precio != null) precio = `<b>${escapar(formatoPrecio(e.precio, e.moneda))}</b>${c ? `<span class="fp-cambio ${c < 0 ? "baja" : "sube"}">${c < 0 ? "▼" : "▲"} ${Math.abs(c)} %</span>` : ""}`;
  else if (sinPrecio(v, e)) precio = `<span class="texto-alerta">Sin precio</span>`;
  else precio = `<span class="sutil">Pendiente</span>`;
  const meta = [
    v.grupo ? GRUPOS[v.grupo] : dominio(v.url),
    e?.disponible === false ? `<span class="texto-alerta">agotado</span>` : sinPrecio(v, e) && e?.precio != null ? `<span class="texto-alerta">sin precio en la página${e.errorDesde ? ` desde ${escapar(cuando(e.errorDesde))}` : ""}</span>` : "",
    e?.minimo && e.precio > e.minimo ? `mínimo <span class="sin-corte">${escapar(formatoPrecio(e.minimo, e.moneda))}</span>` : e?.minimo && e.historial?.length > 1 ? "en su mínimo" : "",
    v.objetivo ? `objetivo <span class="sin-corte">${escapar(formatoPrecio(v.objetivo, e?.moneda))}</span>` : "",
  ].filter(Boolean).join(" · ");
  return `<button type="button" class="fila-precio mv-vivo${claseEntrada(i)}" data-id="${escapar(v.id)}">
    <span class="fp-portada">${e?.imagen ? `<img src="${escapar(e.imagen)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</span>
    <span class="fp-info">
      <span class="fp-nombre">${hayNovedad(v) ? `<span class="insignia">Nuevo</span> ` : ""}${escapar(nombre)}</span>
      <span class="fp-meta">${meta}</span>
    </span>
    ${miniGrafica(e)}
    <span class="fp-precio">${precio}</span>
  </button>`;
}

// Un monto en pesos que cuenta desde 0 la primera vez que se ve (efecto 7). El valor final ya va escrito.
function cifra(pesos) {
  const n = Math.round(pesos);
  return `<span data-mv-cuenta="${n}" data-mv-prefijo="$ " data-mv-decimales="0">${escapar(formatoPrecio(n))}</span>`;
}

function pintarPrecios() {
  const todos = preciosVigias();
  const cuenta = (g) => todos.filter((v) => g === "todos" || v.grupo === g || (g === "otros" && !v.grupo)).length;
  const filtros = [["todos", "Todos"], ["carrito", "Carrito"], ["guardado", "Guardados"], ["otros", "Otros"]].filter(([g]) => g === "todos" || cuenta(g));
  if (!filtros.some(([g]) => g === filtroPrecios)) filtroPrecios = "todos";
  $("#filtros-precios").innerHTML = filtros.map(([g, n]) => `<button type="button" class="chip mv-presiona" data-filtro="${g}" aria-pressed="${g === filtroPrecios}">${n} <span class="sutil">${cuenta(g)}</span></button>`).join("");
  $("#orden-precios").value = ordenPrecios;
  $("#herramientas-precios").classList.toggle("oculto", !todos.length);

  const carrito = todos.filter((v) => v.grupo === "carrito" && datos.estados[v.id]?.precio != null);
  const semana = Date.now() - 7 * 864e5;
  const bajaron = todos.filter((v) => ultimaBaja(datos.estados[v.id]) > semana).length;
  const activos = todos.filter((v) => v.activo !== false);
  const sinPrecioN = activos.filter((v) => sinPrecio(v, datos.estados[v.id])).length;
  const dePC = activos.filter((v) => esSoloPC(v, datos.estados[v.id])).map((v) => datos.estados[v.id] || {});
  const revisoPC = Math.max(0, ...dePC.map((e) => e.revisadaEn || 0));
  const ultimoPC = revisoPC ? 0 : Math.max(0, ...dePC.map((e) => e.eventos?.[0]?.t || 0));
  ponerHTML($("#resumen-precios"), todos.length
    ? [
        `${todos.length} ${todos.length === 1 ? "producto" : "productos"} · ${todos.some((v) => esSoloPC(v, datos.estados[v.id])) ? "Buscalibre lo revisa la Estación en tu PC" : "se revisan cada ~2 horas"}`,
        carrito.length ? `tu carrito suma <b>${cifra(carrito.reduce((s, v) => s + datos.estados[v.id].precio, 0))}</b>` : "",
        bajaron ? `<b>${bajaron}</b> bajaron esta semana` : "",
        sinPrecioN ? `<span class="texto-alerta"><b>${sinPrecioN}</b> sin precio en la página</span>` : "",
        revisoPC ? `la Estación revisó Buscalibre ${escapar(hace(revisoPC))}` : ultimoPC ? `último cambio de Buscalibre ${escapar(hace(ultimoPC))}` : "",
      ].filter(Boolean).join(" · ")
    : "");

  const lista = $("#lista-precios");
  if (!todos.length) {
    lista._html = null;
    lista.innerHTML = `<div class="vacio-grande">
      <p><b>Aún no sigues ningún precio.</b></p>
      <p>Trae los libros de tu carro y de «Guardado para más tarde» de Buscalibre, o pega el enlace de cualquier producto.</p>
      <p><button type="button" class="boton mv-presiona primario" data-accion-app="importar">Importar de Buscalibre</button></p>
    </div>`;
    return;
  }
  const vis = todos.filter((v) => filtroPrecios === "todos" || v.grupo === filtroPrecios || (filtroPrecios === "otros" && !v.grupo));
  const nombre = (v) => (v.nombre || datos.estados[v.id]?.nombreProducto || "").toLocaleLowerCase("es");
  const ord = {
    reciente: (a, b) => ultimaBaja(datos.estados[b.id]) - ultimaBaja(datos.estados[a.id]) || cambioPct(datos.estados[a.id]) - cambioPct(datos.estados[b.id]),
    rebaja: (a, b) => cambioPct(datos.estados[a.id]) - cambioPct(datos.estados[b.id]),
    barato: (a, b) => (datos.estados[a.id]?.precio ?? Infinity) - (datos.estados[b.id]?.precio ?? Infinity),
    nombre: (a, b) => nombre(a).localeCompare(nombre(b), "es"),
  }[ordenPrecios];
  ponerHTML(lista, vis.sort(ord).map(filaPrecio).join(""));
}

$("#filtros-precios").addEventListener("click", (e) => {
  const b = e.target.closest("[data-filtro]");
  if (!b) return;
  filtroPrecios = b.dataset.filtro;
  guardarPreferencia("filtroPrecios", filtroPrecios);
  pintarPrecios();
});
$("#orden-precios").addEventListener("change", (e) => {
  ordenPrecios = e.target.value;
  guardarPreferencia("ordenPrecios", ordenPrecios);
  pintarPrecios();
});
$("#lista-precios").addEventListener("click", (e) => {
  const t = e.target.closest(".fila-precio");
  if (t) abrirDetalle(t.dataset.id);
});

function graficaGrande(e) {
  const W = 560, H = 170, M = 6;
  const t = trazo(e, W, H, M);
  if (!t) return "";
  const f = (p) => formatoPrecio(p, e.moneda);
  const fecha = (ts) => new Date(ts).toLocaleDateString("es-CO", { day: "numeric", month: "short" });
  const puntos = t.cambios.map(([ts, p]) => `<circle cx="${t.x(ts).toFixed(1)}" cy="${t.y(p).toFixed(1)}" r="3.2"><title>${escapar(f(p))} · ${escapar(fecha(ts))}</title></circle>`).join("");
  return `<figure class="grafica-precio">
    <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Historial del precio">
      <line x1="0" x2="${W}" y1="${t.y(t.max).toFixed(1)}" y2="${t.y(t.max).toFixed(1)}" class="guia"/>
      <line x1="0" x2="${W}" y1="${t.y(t.min).toFixed(1)}" y2="${t.y(t.min).toFixed(1)}" class="guia"/>
      <path d="${t.d}"/>${puntos}
    </svg>
    <figcaption><span>${escapar(fecha(t.t0))}</span><span>${t.cambios.length > 1 ? `entre ${escapar(f(e.minimo))} y ${escapar(f(e.maximo))}` : "sin cambios todavía"}</span><span>hoy</span></figcaption>
  </figure>`;
}

function pintarDetallePrecio(v) {
  const e = datos.estados[v.id];
  const f = (p) => formatoPrecio(p, e?.moneda);
  const c = cambioPct(e);
  const nombre = v.nombre || e?.nombreProducto || nombreDe(v);
  const pildora = !v.activo ? ["pausada", "En pausa"] : sinPrecio(v, e) ? ["alerta", "Sin precio"] : e?.disponible === false ? ["alerta", "Agotado"]
    : !e?.precio ? ["espera", "Pendiente"] : c < 0 ? ["cumple", `▼ ${Math.abs(c)} %`] : c > 0 ? ["espera", `▲ ${c} %`] : ["bien", "Igual"];
  const eventos = e?.eventos || [];
  $("#detalle").innerHTML = `
    <div class="detalle-cabeza">
      <h2>${escapar(nombre)}</h2>
      <span class="pildora" data-clase="${pildora[0]}">${escapar(pildora[1])}</span>
    </div>
    <a class="enlace-pagina" href="${escapar(v.url)}" target="_blank" rel="noopener noreferrer">${escapar(dominio(v.url))}${v.grupo ? ` · ${GRUPOS[v.grupo]}` : ""} ↗</a>
    ${e?.precio != null ? `
    <div class="precio-grande">
      ${e.imagen ? `<img src="${escapar(e.imagen)}" alt="" referrerpolicy="no-referrer">` : ""}
      <div>
        <b>${escapar(f(e.precio))}</b>
        ${e.precioLista ? `<s class="sutil">${escapar(f(e.precioLista))}</s>` : ""}
        <div class="datos-precio">
          <span>Al empezar<b>${escapar(f(e.inicial))}</b></span>
          <span>Mínimo<b>${escapar(f(e.minimo))}</b></span>
          <span>Máximo<b>${escapar(f(e.maximo))}</b></span>
        </div>
      </div>
    </div>
    ${graficaGrande(e)}
    <p class="sutil detalle-revisada">Siguiendo desde ${escapar(cuando(e.desde))}${e.revisadaEn ? ` · revisado ${escapar(hace(e.revisadaEn))}` : ""} · ${esSoloPC(v, e) ? "esta tienda bloquea a GitHub, así que lo revisa la Estación en tu PC cada ~2 horas (con el PC prendido) y cada vez que tocas el favorito en tu carro" : "se revisa cada ~2 horas"}.</p>
    ${sinPrecio(v, e) ? `<p class="detalle-revisada"><span class="texto-alerta">${e.errorDesde ? `Desde ${escapar(cuando(e.errorDesde))} la` : "La"} página no muestra el precio.</span> ${esSoloPC(v, e) ? "Casi siempre es que el libro se agotó («Sin Stock») y Buscalibre lo esconde. " : ""}El de arriba es el último precio que vi. Ábrela para mirar; cuando vuelva a tener precio, lo anoto solo.</p>` : ""}` : `<p class="sutil detalle-revisada">${sinPrecio(v, e) ? `<span class="texto-alerta">${escapar(e.error)}</span>` : esSoloPC(v, e) ? "Aún no tengo el precio. Lo trae la Estación en tu PC, o toca el favorito «Vigía · importar» en tu carro." : "Aún no tengo el precio: el revisor lo trae en los próximos minutos."}</p>`}
    <label class="campo campo-objetivo"><span>Precio objetivo <span class="sutil">(te aviso con prioridad máxima si llega)</span></span>
      <input type="number" id="objetivo-detalle" min="0" step="any" inputmode="numeric" value="${v.objetivo || ""}" placeholder="Sin objetivo"></label>
    <h3>Historial</h3>
    ${eventos.length ? `<ol class="historial">${eventos.map((x) => `
      <li data-tipo="${escapar(x.tipo)}">
        <span class="ev-icono" aria-hidden="true">${x.tipo === "cumple" ? "▼" : x.tipo === "sube" ? "▲" : ICONO_EVENTO[x.tipo] || "·"}</span>
        <div class="ev-cuerpo">
          <span class="ev-texto">${escapar(x.texto)}</span>
          <span class="ev-fecha">${escapar(cuando(x.t))}${x.avisado === true ? " · te avisé al celular" : x.avisado === false ? ` · <span class="texto-alerta">no pude avisarte al celular</span>` : ""}</span>
        </div>
      </li>`).join("")}</ol>` : `<p class="sutil">Todavía no hay nada.</p>`}`;
  $("#boton-pausar").textContent = v.activo ? "Pausar" : "Reanudar";
}

$("#detalle").addEventListener("change", (e) => {
  if (e.target.id !== "objetivo-detalle") return;
  const v = datos.vigias.find((x) => x.id === detalleId);
  if (!v) return;
  const n = Number(e.target.value);
  v.objetivo = n > 0 ? n : null;
  guardar();
  pintarPrecios();
  mostrarToast(v.objetivo ? `Objetivo: ${formatoPrecio(v.objetivo)}` : "Sin precio objetivo");
});

// ---------- importar de Buscalibre ----------
// El botón de la barra de favoritos corre en la página del carro (con tu sesión) y abre Vigía con
// #importar=[{id, enlace, título, c|g}]. Solo lee títulos y enlaces; no toca la cuenta.
const APP_URL = new URL("./", location.href).href;
const MARCADOR = `javascript:(()=>{if(!/buscalibre\\./.test(location.host)){alert('Ábrelo en tu carro de Buscalibre.');return}var L=[],V={},c=document.querySelector('.tus-productos');function n(t){t=(t||'').replace(/[^\\d]/g,'');return t?+t:null}function add(a,g){var m=a.href.match(/\\/pb?\\/(\\d+)/);if(!m||V[m[1]])return;var i=a.querySelector('img'),t=(a.title||(i&&i.alt)||a.textContent||'').trim();if(!t)return;V[m[1]]=1;var b=a.closest('.producto')||a.parentElement,ah=b.querySelector('.ahora'),st=b.querySelector('.subtotal'),an=b.querySelector('.antes'),q=b.querySelector('input'),k=q&&+q.value>1?+q.value:1,ag=/agotad/i.test(ah?ah.textContent:''),p=ag?null:ah?n(ah.textContent):st?Math.round(n(st.textContent)/k):null;L.push([m[1],a.href.split('?')[0],t.slice(0,120),g,p,an?n(an.textContent):null,ag?1:0,i?(i.dataset.src||i.src||'').split('?')[0]:''])}if(c)c.querySelectorAll('a[href*="/p"]').forEach(function(a){add(a,'c')});var h=[].find.call(document.querySelectorAll('.cv3-seccion-header'),function(e){return/Guardado/.test(e.textContent)});if(h)h.parentElement.querySelectorAll('a[href*="/p/"]').forEach(function(a){if(!c||!c.contains(a))add(a,'g')});if(!L.length){alert('No encontré libros. Abre tu carro de Buscalibre con la sesión iniciada.');return}window.open('${APP_URL}#importar='+encodeURIComponent(JSON.stringify({s:location.host,t:Date.now(),l:L})))})()`;
$("#enlace-marcador").href = MARCADOR;
$("#enlace-marcador").addEventListener("click", (e) => { e.preventDefault(); mostrarToast("Arrástralo a la barra de favoritos (no lo toques aquí)."); });

let importacion = null;
function leerImportacion() {
  const h = location.hash;
  if (!h.startsWith("#importar=")) return null;
  history.replaceState(null, "", location.pathname + location.search);
  try {
    const j = JSON.parse(decodeURIComponent(h.slice("#importar=".length)));
    const host = String(j.s || "www.buscalibre.com.co");
    const lista = (j.l || []).filter((x) => Array.isArray(x) && /^\d+$/.test(x[0]) && /^https:\/\/[^/]*buscalibre\./.test(x[1]))
      .map(([id, url, titulo, g, precio, antes, agotado, img]) => ({
        id: `bl-${id}`, url, titulo: String(titulo || "").slice(0, 120), grupo: g === "c" ? "carrito" : "guardado",
        precio: Number(precio) > 0 ? Number(precio) : null, antes: Number(antes) > 0 ? Number(antes) : null,
        agotado: !!agotado, imagen: /^https:\/\/[^/]*buscalibre\./.test(img || "") ? img : "",
      }));
    return lista.length ? { host, lista } : null;
  } catch {
    return null;
  }
}

function abrirImportar(imp) {
  importacion = imp;
  const ids = new Set(imp.lista.map((x) => x.id));
  const existentes = new Map(datos.vigias.map((v) => [v.id, v]));
  const nuevos = imp.lista.filter((x) => !existentes.has(x.id));
  const cambian = imp.lista.filter((x) => existentes.has(x.id) && existentes.get(x.id).grupo !== x.grupo);
  const ya = imp.lista.length - nuevos.length;
  const fuera = datos.vigias.filter((v) => v.tienda === "buscalibre" && !ids.has(v.id));
  const nC = imp.lista.filter((x) => x.grupo === "carrito").length;
  const conPrecio = imp.lista.filter((x) => x.precio).length;
  $("#importar-cuerpo").innerHTML = `
    <h2>Importar de Buscalibre</h2>
    <p>Encontré <b>${nC}</b> en tu carro y <b>${imp.lista.length - nC}</b> en «Guardado para más tarde»${conPrecio ? `, con el precio de ${conPrecio === imp.lista.length ? "todos" : conPrecio}` : ""}.</p>
    <ul class="resumen-importar">
      <li><b>${nuevos.length}</b> ${nuevos.length === 1 ? "nuevo" : "nuevos"} para seguir</li>
      ${ya ? `<li><b>${ya}</b> ya los sigo${cambian.length ? ` (${cambian.length} cambiaron de lista)` : ""}</li>` : ""}
    </ul>
    ${fuera.length ? `<label class="casilla"><input type="checkbox" id="quitar-fuera" checked> Dejar de seguir ${fuera.length === 1 ? "el que ya no está" : `los ${fuera.length} que ya no están`} en tu carro ni en guardados</label>
      <details class="detalles-fuera"><summary>Ver cuáles</summary><ul>${fuera.map((v) => `<li>${escapar(v.nombre || nombreDe(v))}</li>`).join("")}</ul></details>` : ""}
    ${nuevos.length ? `<details class="detalles-fuera"><summary>Ver los nuevos</summary><ul>${nuevos.map((x) => `<li>${escapar(x.titulo)} <span class="sutil">· ${GRUPOS[x.grupo]}</span></li>`).join("")}</ul></details>` : ""}
    <p class="ayuda">Te aviso cuando alguno baje al menos 5 % o llegue a su precio más bajo; si bajan varios a la vez, en un solo aviso.</p>`;
  $("#boton-importar-ok").textContent = nuevos.length ? `Seguir ${nuevos.length === 1 ? "su precio" : `${nuevos.length} precios`}` : "Actualizar";
  $("#dialogo-importar").showModal();
}

$("#boton-importar-ok").addEventListener("click", () => {
  if (!importacion) return;
  const ahora = Date.now();
  let nuevos = 0;
  let bajaron = 0;
  const estadosNuevos = {};
  for (const x of importacion.lista) {
    let v = datos.vigias.find((y) => y.id === x.id);
    if (v) { v.grupo = x.grupo; v.tienda = "buscalibre"; if (!v.nombre) v.nombre = x.titulo; }
    else {
      v = { id: x.id, nombre: x.titulo, url: x.url, regla: REGLAS.precio, texto: "", donde: "visible", urgente: false, activo: true, grupo: x.grupo, tienda: "buscalibre", objetivo: null, creada: ahora };
      datos.vigias.push(v);
      nuevos++;
    }
    // El precio que mostraba tu carro queda en el historial, igual que si lo hubiera revisado la Estación.
    if (x.precio || x.agotado) {
      const previo = (sync.datos?.estados || {})[v.id] || null;
      const { estado } = aplicarPrecio(v, { precio: x.precio, moneda: "COP", disponible: x.agotado ? false : true, nombre: x.titulo, imagen: x.imagen, precioLista: x.antes && x.precio && x.antes > x.precio ? x.antes : null }, previo, { ahora });
      if (estado.eventos[0]?.t === ahora && estado.eventos[0].tipo === "cumple") bajaron++;
      estadosNuevos[v.id] = estado;
    }
  }
  let quitados = 0;
  if ($("#quitar-fuera")?.checked) {
    const ids = new Set(importacion.lista.map((x) => x.id));
    const antes = datos.vigias.length;
    datos.vigias = datos.vigias.filter((v) => v.tienda !== "buscalibre" || ids.has(v.id));
    quitados = antes - datos.vigias.length;
  }
  importacion = null;
  guardar(estadosNuevos);
  $("#dialogo-importar").close();
  vista = "precios";
  guardarPreferencia("vista", vista);
  pintar();
  mostrarToast([nuevos ? `Siguiendo ${nuevos} ${nuevos === 1 ? "precio nuevo" : "precios nuevos"}` : "Precios actualizados", bajaron ? `${bajaron} bajaron` : "", quitados ? `${quitados} quitados` : ""].filter(Boolean).join(" · "), { largo: true });
});

$("#boton-importar").addEventListener("click", () => $("#dialogo-marcador").showModal());

// ---------- crear / editar ----------
let editandoId = null;
let dondeElegido = "visible";

function leerFormulario() {
  const f = $("#form-vigia");
  return {
    url: f.url.value.trim(),
    nombre: f.nombre.value.trim(),
    regla: f.regla.value,
    texto: f.texto.value.trim(),
    donde: dondeElegido,
    urgente: f.urgente.checked,
    objetivo: Number(f.objetivo.value) > 0 ? Number(f.objetivo.value) : null,
  };
}

function actualizarFormulario() {
  const v = leerFormulario();
  const cambia = v.regla === REGLAS.cambia;
  const precio = v.regla === REGLAS.precio;
  $("#campos-texto").classList.toggle("oculto", cambia || precio);
  $("#campos-precio").classList.toggle("oculto", !precio);
  $("#ayuda-cambia").classList.toggle("oculto", !cambia);
  $("#form-vigia").texto.required = !cambia && !precio;
  $("#etiqueta-texto").textContent = v.regla === REGLAS.aparece ? "Texto que debe aparecer" : "Texto que debe desaparecer";
  $("#form-vigia").texto.placeholder = v.regla === REGLAS.aparece ? "p. ej. Inscripciones abiertas" : "p. ej. Agenda cerrada";
  for (const b of $("#opciones-donde").children) b.setAttribute("aria-pressed", String(b.dataset.donde === dondeElegido));
  $("#ayuda-donde").innerHTML = dondeElegido === "codigo"
    ? "Busca también en nombres de imágenes, enlaces y textos ocultos. Úsalo cuando lo que ves está dentro de una imagen."
    : "Busca en el texto que se lee en la página. Si lo que ves está dentro de una imagen (como «Agenda cerrada» en el SAP), elige <b>En todo el código</b>.";
  $("#resumen-regla").textContent = !cambia && !precio && !v.texto ? "" : describirRegla(v) + ".";
}

function abrirVigia(id, preset = null) {
  editandoId = id;
  const f = $("#form-vigia");
  f.reset();
  const v = id ? datos.vigias.find((x) => x.id === id) : preset || {};
  $("#titulo-vigia").textContent = id ? "Editar vigía" : preset?.regla === REGLAS.precio ? "Seguir un precio" : "Vigilar una página";
  f.url.value = v.url || "";
  f.nombre.value = v.nombre || "";
  f.regla.value = v.regla || REGLAS.desaparece;
  f.texto.value = v.texto || "";
  f.urgente.checked = !!v.urgente;
  f.objetivo.value = v.objetivo || "";
  dondeElegido = v.donde === "codigo" ? "codigo" : "visible";
  $("#error-vigia").textContent = "";
  actualizarFormulario();
  $("#dialogo-vigia").showModal();
  if (!f.url.value) f.url.focus();
}

$("#form-vigia").addEventListener("input", actualizarFormulario);
$("#opciones-donde").addEventListener("click", (e) => {
  const b = e.target.closest("[data-donde]");
  if (!b) return;
  dondeElegido = b.dataset.donde;
  actualizarFormulario();
});

$("#form-vigia").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = leerFormulario();
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v.url) ? v.url : `https://${v.url}`);
    if (!/^https?:$/.test(url.protocol)) throw new Error();
  } catch {
    $("#error-vigia").textContent = "Ese enlace no parece válido. Cópialo de la barra de direcciones.";
    return;
  }
  if (v.regla !== REGLAS.cambia && v.regla !== REGLAS.precio && !opciones(v.texto).length) {
    $("#error-vigia").textContent = "Escribe el texto que debo buscar.";
    return;
  }
  const nueva = !editandoId;
  const datosVigia = { ...v, url: url.href, texto: v.regla === REGLAS.cambia || v.regla === REGLAS.precio ? "" : v.texto };
  if (v.regla !== REGLAS.precio) delete datosVigia.objetivo;
  if (nueva) {
    datos.vigias.push({ id: nuevoId(), ...datosVigia, activo: true, creada: Date.now() });
  } else {
    const x = datos.vigias.find((y) => y.id === editandoId);
    Object.assign(x, datosVigia);
  }
  guardar();
  $("#dialogo-vigia").close();
  pintar();
  if (configGithub()) revisarAhora({ silencioso: true }).then((ok) => { if (!ok) mostrarToast("Guardada. El revisor la revisará en los próximos minutos."); });
  else mostrarToast("Guardada. Conecta la app con GitHub para que el revisor la vigile.");
});

$("#boton-nueva").addEventListener("click", () => abrirVigia(null));
$("#boton-nuevo-precio").addEventListener("click", () => abrirVigia(null, { regla: REGLAS.precio }));

// Enlace con la vigía ya llenada: #vigilar?url=…&texto=…&regla=…&donde=…&nombre=…&urgente=1
function presetDelEnlace() {
  const h = location.hash;
  if (!h.startsWith("#vigilar")) return null;
  const p = new URLSearchParams(h.slice(h.indexOf("?") + 1));
  history.replaceState(null, "", location.pathname + location.search);
  if (!p.get("url")) return null;
  return {
    url: p.get("url"), nombre: p.get("nombre") || "", regla: p.get("regla") || REGLAS.desaparece,
    texto: p.get("texto") || "", donde: p.get("donde") || "visible", urgente: p.get("urgente") === "1",
  };
}

// ---------- estado de sincronización ----------
const TEXTO_SYNC = {
  [ESTADOS.SIN_CONFIGURAR]: "Sin conectar",
  [ESTADOS.BLOQUEADO]: "Falta contraseña",
  [ESTADOS.SINCRONIZADO]: "Sincronizado",
  [ESTADOS.PENDIENTE]: "Guardando…",
  [ESTADOS.SINCRONIZANDO]: "Sincronizando…",
  [ESTADOS.ERROR]: "Error",
  [ESTADOS.SIN_CONEXION]: "Sin conexión",
};

function pintarEstadoSync(e, mensaje) {
  const b = $("#boton-sync");
  const punto = $(".punto", b);
  if (e === ESTADOS.SINCRONIZADO) {
    // El check se dibuja cada vez que termina de sincronizar (efecto 12).
    if (b.dataset.estado !== e || !punto.firstChild) punto.innerHTML = `<svg viewBox="0 0 12 12" aria-hidden="true"><path class="mv-trazo" pathLength="1" d="M2.4 6.3 4.9 8.7 9.6 3.5"/></svg>`;
  } else punto.textContent = "";
  b.dataset.estado = e;
  $(".texto", b).textContent = TEXTO_SYNC[e] || e;
  b.title = mensaje || TEXTO_SYNC[e] || "";
  const avisos = $("#avisos");
  if (e === ESTADOS.ERROR) {
    ponerHTML(avisos, `<div class="mv-aviso aviso alerta"><p><b>No se pudo sincronizar.</b> ${escapar(mensaje)}</p>
      <button class="boton mv-presiona" data-accion-app="reintentar">Reintentar</button></div>`);
  } else if (e === ESTADOS.BLOQUEADO) {
    ponerHTML(avisos, `<div class="mv-aviso aviso alerta"><p>${escapar(mensaje || "Escribe tu contraseña de cifrado para sincronizar en este dispositivo.")}</p>
      <button class="boton mv-presiona primario" data-accion-app="desbloquear">Escribir contraseña</button></div>`);
  } else if (e === ESTADOS.SIN_CONFIGURAR) {
    ponerHTML(avisos, `<div class="mv-aviso aviso"><p>El revisor automático vive en GitHub: conecta tu repo privado <b>vigia-datos</b> para que pueda leer lo que vigilas (cifrado) y para tenerlo también en el celular.</p>
      <button class="boton mv-presiona primario" data-accion-app="conectar">Conectar</button></div>`);
  } else ponerHTML(avisos, "");
  if ($("#dialogo-ajustes").open) { pintarAjustesSync(); pintarAjustesRevisor(); }
  pintarRevisor();
}

// ---------- toast ----------
let temporizadorToast;
function mostrarToast(texto, { largo = false } = {}) {
  document.querySelector(".toast")?.remove();
  const t = document.createElement("div");
  t.className = "toast mv-aviso";
  t.setAttribute("role", "status");
  t.innerHTML = `<span>${escapar(texto)}</span>`;
  (document.querySelector("dialog[open]") || document.body).append(t);
  clearTimeout(temporizadorToast);
  temporizadorToast = setTimeout(() => (window.Movimiento ? Movimiento.quitar(t) : t.remove()), largo ? 7000 : 3500);
}

// ---------- clics generales ----------
document.addEventListener("click", (e) => {
  if (e.target.closest("#boton-revisar")) { revisarAhora({ precios: vista === "precios" }); return; }
  const b = e.target.closest("[data-accion-app]");
  if (b) {
    switch (b.dataset.accionApp) {
      case "conectar": abrirConectar(); break;
      case "desbloquear": sync.sincronizar({ interactivo: true }); break;
      case "reintentar": case "sincronizar-ya": sync.sincronizar({ interactivo: true }); break;
      case "revisar": revisarAhora({ precios: datos.vigias.find((x) => x.id === detalleId)?.regla === REGLAS.precio && !!$("#dialogo-detalle").open }); break;
      case "revisar-precios": revisarAhora({ precios: true }); break;
      case "importar": $("#dialogo-marcador").showModal(); break;
      case "ajustes-ntfy": abrirAjustes().then(() => $("#form-ntfy").scrollIntoView({ block: "start" })); break;
      case "olvidar-clave":
        if (confirm("¿Olvidar la contraseña en este dispositivo? Se pedirá otra vez al sincronizar.")) sync.olvidarContrasena();
        break;
      case "desconectar":
        if (confirm("¿Desconectar este dispositivo de GitHub? Lo que vigilas sigue en GitHub y el revisor sigue funcionando; solo este dispositivo deja de sincronizar.")) sync.desconectar();
        break;
    }
  }
  if (e.target.matches("[data-cerrar]")) e.target.closest("dialog").close();
});

// Cerrar un diálogo tocando el fondo oscuro.
document.querySelectorAll("dialog").forEach((d) =>
  d.addEventListener("click", (e) => {
    if (e.target !== d) return;
    const r = d.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
  })
);

// ---------- ajustes ----------
$("#boton-ajustes").addEventListener("click", abrirAjustes);
$("#boton-sync").addEventListener("click", () => {
  if (sync.estado === ESTADOS.SIN_CONFIGURAR) abrirConectar();
  else sync.sincronizar({ interactivo: true });
});

async function abrirAjustes() {
  $("#version").textContent = VERSION;
  pintarAjustesApariencia();
  pintarAjustesNtfy();
  pintarAjustesMisApps();
  pintarAjustesIndicadores();
  pintarAjustesRevisor();
  pintarAjustesSync();
  if (!$("#dialogo-ajustes").open) $("#dialogo-ajustes").showModal();
}

function pintarAjustesApariencia() {
  for (const b of $("#opciones-tema").children) b.setAttribute("aria-pressed", String(b.dataset.tema === temaDispositivo()));
  $("#seccion-tono").classList.toggle("oculto", datos.ajustes.estilo !== "sobrio" || !window.Apariencia);
  if (window.Apariencia) {
    Apariencia.pintarTonos($("#opciones-tono"));
    Apariencia.pintarMovimiento($("#opciones-movimiento"));
  }
  $("#opciones-estilo").innerHTML = ESTILOS.map((x) => `<button type="button" class="estilo-opcion" data-estilo="${x.id}" aria-pressed="${x.id === datos.ajustes.estilo}">
    <span class="mini" style="background:${x.muestra[0]}" aria-hidden="true"><i style="background:${x.muestra[1]}"></i><i style="background:${x.muestra[2]}"></i><i style="background:${x.muestra[3]}"></i></span>
    <span class="nombre-estilo" style="font-family:${x.letra};font-weight:${x.peso}">${x.nombre}</span></button>`).join("");
}

// El estilo o modo nuevo se extiende en círculo desde el botón (efecto 11).
function conCirculo(evento, cambio) {
  if (window.Movimiento) Movimiento.cambiarTema(evento, cambio);
  else cambio();
}

$("#opciones-tema").addEventListener("click", (e) => {
  const b = e.target.closest("[data-tema]");
  if (!b) return;
  try { localStorage.setItem(K_TEMA, b.dataset.tema); } catch {}
  conCirculo(e, aplicarApariencia);
  pintarAjustesApariencia();
});

$("#opciones-estilo").addEventListener("click", (e) => {
  const b = e.target.closest("[data-estilo]");
  if (!b) return;
  datos.ajustes.estilo = b.dataset.estilo;
  conCirculo(e, aplicarApariencia);
  pintarAjustesApariencia();
  guardar();
});

// --- ntfy ---
function pintarAjustesNtfy() {
  const f = $("#form-ntfy");
  const a = datos.ajustes;
  f.servidor.value = a.ntfyServidor || "https://ntfy.sh";
  f.tema.value = a.ntfyTema || "";
  f.tema.placeholder = "Toca «Generar un tema nuevo»";
  f.token.value = a.ntfyToken || "";
  $("#boton-generar-tema").textContent = a.ntfyTema ? "Generar un tema nuevo" : "Generar mi tema";
  $("#info-ntfy").textContent = "";
}

let temporizadorNtfy;
$("#form-ntfy").addEventListener("input", () => {
  clearTimeout(temporizadorNtfy);
  temporizadorNtfy = setTimeout(() => {
    const f = $("#form-ntfy");
    datos.ajustes.ntfyServidor = f.servidor.value.trim() || "https://ntfy.sh";
    datos.ajustes.ntfyTema = f.tema.value.trim();
    datos.ajustes.ntfyToken = f.token.value.trim();
    guardar();
    pintarRevisor();
  }, 600);
});
$("#form-ntfy").addEventListener("submit", (e) => e.preventDefault());

$("#boton-generar-tema").addEventListener("click", () => {
  if (datos.ajustes.ntfyTema && !confirm("¿Cambiar de tema? Tendrás que suscribirte al nuevo en el celular.")) return;
  datos.ajustes.ntfyTema = temaAleatorio();
  guardar();
  pintarAjustesNtfy();
  pintarRevisor();
});

$("#boton-copiar-tema").addEventListener("click", async () => {
  const tema = $("#form-ntfy").tema.value.trim();
  if (!tema) return;
  try { await navigator.clipboard.writeText(tema); mostrarToast("Tema copiado"); }
  catch { $("#form-ntfy").tema.select(); }
});

$("#boton-probar-aviso").addEventListener("click", async () => {
  clearTimeout(temporizadorNtfy);
  const f = $("#form-ntfy");
  const servidor = (f.servidor.value.trim() || "https://ntfy.sh").replace(/\/+$/, "");
  const tema = f.tema.value.trim();
  const info = $("#info-ntfy");
  if (!tema) { info.textContent = "Primero genera tu tema."; return; }
  datos.ajustes.ntfyServidor = servidor;
  datos.ajustes.ntfyTema = tema;
  datos.ajustes.ntfyToken = f.token.value.trim();
  guardar();
  info.textContent = "Enviando…";
  try {
    const headers = { "Content-Type": "application/json" };
    if (datos.ajustes.ntfyToken) headers.Authorization = `Bearer ${datos.ajustes.ntfyToken}`;
    const r = await fetch(servidor + "/", {
      method: "POST",
      headers,
      body: JSON.stringify({ topic: tema, title: "Vigía", message: "¡Listo! Así te llegarán los avisos de las páginas que vigilas.", tags: ["eyes"], priority: 4 }),
    });
    info.textContent = r.ok ? "Enviado. Si no te llegó, revisa que estés suscrito a ese mismo tema y servidor." : `El servidor respondió ${r.status}.${r.status === 401 || r.status === 403 ? " Revisa el token de acceso." : ""}`;
  } catch {
    info.textContent = "No pude conectar con el servidor de ntfy.";
  }
});

// --- revisor ---
function pintarAjustesRevisor() {
  const c = configGithub();
  const t = textoRevisor();
  const dueno = c?.owner || "tu-usuario";
  $("#ajustes-revisor").innerHTML = `
    <p class="info-sync"><span class="revisor-punto en-linea" data-tono="${t.tono}"></span> ${escapar(t.texto)}${rondas.ultima?.url ? ` · <a href="${escapar(rondas.ultima.url)}" target="_blank" rel="noopener">ver en GitHub</a>` : ""}</p>
    <ol class="pasos">
      <li>Abre <a href="https://github.com/${encodeURIComponent(dueno)}/${encodeURIComponent(repoApp())}/settings/secrets/actions" target="_blank" rel="noopener">${escapar(repoApp())} → Settings → Secrets and variables → Actions</a>.</li>
      <li>Crea el secreto <code>VIGIA_TOKEN</code> con el mismo token que pusiste en esta app.</li>
      <li>Crea el secreto <code>VIGIA_CLAVE</code> con tu contraseña de cifrado de Vigía.</li>
      <li>Vuelve aquí y toca <b>Revisar ahora</b> para probarlo.</li>
    </ol>
    <p class="ayuda">Los secretos solo los usa el revisor: en GitHub nadie puede volver a verlos, ni siquiera tú. El registro de cada ronda es público, pero el revisor nunca escribe en él tus enlaces ni lo que encuentra; todo lo demás va cifrado a vigia-datos.</p>`;
}

function pintarAjustesSync() {
  const c = sync.config;
  const info = $("#info-sync");
  const botones = $("#botones-sync");
  if (!c) {
    info.textContent = "No está conectada: lo que vigilas vive solo en este dispositivo y el revisor no lo puede ver.";
    botones.innerHTML = `<button class="boton mv-presiona primario" data-accion-app="conectar">Conectar con GitHub</button>`;
    return;
  }
  const cuandoSync = sync.ultimaSincronizacion ? new Date(sync.ultimaSincronizacion).toLocaleString("es-CO") : "aún no";
  info.innerHTML = `Conectada a <code>${escapar(c.usuario)}/${escapar(c.repo)}</code> · ${escapar(TEXTO_SYNC[sync.estado])} · última revisión: ${escapar(cuandoSync)}`;
  botones.innerHTML = `
    <button class="boton mv-presiona" data-accion-app="sincronizar-ya">Sincronizar ahora</button>
    ${sync.estado === ESTADOS.BLOQUEADO ? `<button class="boton mv-presiona" data-accion-app="desbloquear">Escribir contraseña</button>` : ""}
    <button class="boton mv-presiona" data-accion-app="conectar">Cambiar conexión</button>
    <button class="boton mv-presiona" data-accion-app="olvidar-clave">Olvidar contraseña aquí</button>
    <button class="boton mv-presiona peligro" data-accion-app="desconectar">Desconectar</button>`;
}

// ---------- conectar / contraseña ----------
function abrirConectar() {
  const f = $("#form-conectar");
  const c = sync.config;
  if (c) { f.usuario.value = c.usuario; f.repo.value = c.repo; }
  $("#error-conectar").textContent = "";
  $("#dialogo-conectar").showModal();
}

$("#form-conectar").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target;
  const boton = $("#boton-conectar-ok");
  boton.disabled = true;
  boton.textContent = "Probando…";
  $("#error-conectar").textContent = "";
  try {
    $("#dialogo-conectar").close();
    await sync.configurar({ usuario: f.usuario.value, repo: f.repo.value, token: f.token.value });
    f.token.value = "";
    if (sync.estado === ESTADOS.SINCRONIZADO) mostrarToast("Conectado con GitHub");
    consultarRondas();
  } catch (err) {
    $("#error-conectar").textContent = err.message || String(err);
    $("#dialogo-conectar").showModal();
  } finally {
    boton.disabled = false;
    boton.textContent = "Conectar";
  }
});

function pedirContrasena({ isNew }) {
  return new Promise((resolver) => {
    const dlg = $("#dialogo-desbloquear");
    const f = $("#form-desbloquear");
    f.reset();
    $("#titulo-contrasena").textContent = isNew ? "Crea una contraseña de cifrado" : "Escribe tu contraseña de cifrado";
    $("#texto-contrasena").textContent = isNew
      ? "Cifra lo que vigilas antes de subirlo a GitHub. Usa una solo para Vigía (no la de tus otras apps): también la vas a poner como secreto del revisor. Si la pierdes, no se puede recuperar."
      : "Es la contraseña con la que cifraste Vigía en tu otro dispositivo.";
    $("#repetir-contrasena").classList.toggle("oculto", !isNew);
    f.repetir.required = !!isNew;
    $("#error-desbloquear").textContent = "";
    const terminar = (valor) => {
      f.removeEventListener("submit", enviar);
      dlg.removeEventListener("close", cerrar);
      if (dlg.open) dlg.close();
      resolver(valor);
    };
    const enviar = (e) => {
      e.preventDefault();
      if (isNew && f.contrasena.value.length < 8) { $("#error-desbloquear").textContent = "Usa al menos 8 caracteres."; return; }
      if (isNew && f.contrasena.value !== f.repetir.value) { $("#error-desbloquear").textContent = "Las contraseñas no coinciden."; return; }
      terminar(f.contrasena.value);
    };
    const cerrar = () => terminar(null);
    f.addEventListener("submit", enviar);
    dlg.addEventListener("close", cerrar);
    dlg.showModal();
    f.contrasena.focus();
  });
}

// ---------- arranque ----------
aplicarApariencia();
listo = true;
pintar();
pintarEstadoSync(sync.estado, sync.mensaje);
const preset = presetDelEnlace();
const importada = leerImportacion();
sync.iniciar();
consultarRondas();
iniciarIndicadores({
  ajustes: () => datos.ajustes,
  guardarAjustes: (conf) => { datos.ajustes.indicadores = conf; guardar(); mostrarToast("Avisos de indicadores guardados"); },
  toast: (t, op) => mostrarToast(t, op),
  github: () => { const c = configGithub(); return c ? { ...c, repoApp: repoApp() } : null; },
});
if (preset) abrirVigia(null, preset);
if (importada) abrirImportar(importada);
window.addEventListener("hashchange", () => {
  const p = presetDelEnlace();
  if (p) abrirVigia(null, p);
  const imp = leerImportacion();
  if (imp) abrirImportar(imp);
  if (vistaDelHash()) { vista = vistaDelHash(); pintarVista(); }
});

// Mientras la app está abierta: refresca el estado del revisor y lo que encontró.
setInterval(() => {
  if (document.visibilityState !== "visible") return;
  consultarRondas();
  if (!pedido) sync.sincronizar();
}, 90 * 1000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") { consultarRondas(); if (vista === "indicadores") cargarResumen(); }
});
// "hace X min" se mantiene al día.
setInterval(() => { if (document.visibilityState === "visible") pintar(); }, 30 * 1000);

if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
