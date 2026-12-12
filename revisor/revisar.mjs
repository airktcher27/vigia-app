// Vigía · revisor. Lo corre GitHub Actions cada 5 minutos (y cuando tocas "Revisar ahora").
//
// 1. Baja tus datos cifrados de vigia-datos y los descifra con la contraseña (secreto VIGIA_CLAVE).
// 2. Descarga cada página que vigilas y decide si hay algo que avisar (js/motor.js).
// 3. Te avisa al celular por ntfy y guarda el estado de cada vigía, cifrado, en vigia-datos.
//
// Este repositorio es público: el registro de cada ejecución lo puede ver cualquiera, así que aquí
// nunca se imprimen enlaces, textos ni resultados; solo cuántas páginas se revisaron.
import { createGithub } from "../js/comun/github.js";
import { runSync, CAP_GZ } from "../js/comun/sync.js";
import { estable } from "../js/comun/documento.js";
import { pathToFileURL } from "node:url";
import { evaluar, evaluarPrecio, tocaPrecio, esSoloPC, nombreDe, urlDePrecio } from "../js/motor.js";
import { evaluarIndicadores } from "../js/indicadores.js";
import { readFile } from "node:fs/promises";
import { revisarMisApps } from "../js/misapps.js";

export const VERSION = "0.5.1";
const AGENTE = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Vigia/0.1";
const MAX_BYTES = 6 * 1024 * 1024;
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// Almacén en memoria con la misma forma que el de IndexedDB de las apps.
export function memoria() {
  const registros = new Map();
  const meta = new Map();
  return {
    async getAllRecords() { return [...registros.values()].map((r) => ({ ...r })); },
    async putRecords(lista) { for (const r of lista) registros.set(`${r.col}/${r.id}`, { ...r }); },
    async getMeta(k) { return meta.get(k); },
    async setMeta(k, v) { meta.set(k, v); },
    async delMeta(k) { meta.delete(k); },
  };
}

function juegoDeCaracteres(tipo, bytes) {
  const m = /charset=["']?([\w-]+)/i.exec(tipo || "");
  if (m) return m[1];
  const cabeza = new TextDecoder("latin1").decode(bytes.subarray(0, 4096));
  const meta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(cabeza);
  return meta ? meta[1] : "utf-8";
}

// Descarga una página. Nunca lanza: devuelve { ok, status, html } o { error }.
export async function traer(url, { fetchFn = fetch, timeout = 25000 } = {}) {
  let u;
  try {
    u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return { error: "El enlace debe empezar por http:// o https://." };
  } catch {
    return { error: "El enlace no es válido." };
  }
  const ctrl = new AbortController();
  const reloj = setTimeout(() => ctrl.abort(), timeout);
  try {
    const r = await fetchFn(u.href, {
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        "User-Agent": AGENTE,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "es-CO,es;q=0.9,en;q=0.6",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
      },
    });
    const tipo = r.headers.get("content-type") || "";
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) return { error: "La página es demasiado grande para revisarla." };
    let html;
    try { html = new TextDecoder(juegoDeCaracteres(tipo, buf)).decode(buf); } catch { html = new TextDecoder("utf-8").decode(buf); }
    return { ok: r.ok, status: r.status, html };
  } catch (e) {
    if (e?.name === "AbortError") return { error: "La página no respondió a tiempo." };
    return { error: "No pude conectar con la página." };
  } finally {
    clearTimeout(reloj);
  }
}

// Un reintento rápido si falla la red o el servidor (5xx): muchas caídas duran segundos.
async function traerConReintento(url, opciones) {
  const p = await traer(url, opciones);
  if (p.error || p.status >= 500) {
    await espera(opciones.pausaReintento ?? 5000);
    return traer(url, opciones);
  }
  return p;
}

// Aviso al celular. ntfy acepta JSON en la raíz del servidor (así las tildes llegan bien).
export async function avisar(ajustes, aviso, url, { fetchFn = fetch } = {}) {
  const servidor = (ajustes.ntfyServidor || "https://ntfy.sh").replace(/\/+$/, "");
  const tema = (ajustes.ntfyTema || "").trim();
  if (!tema) return false;
  const cuerpo = {
    topic: tema,
    title: aviso.titulo,
    message: aviso.mensaje,
    priority: aviso.prioridad,
    tags: aviso.etiquetas,
  };
  if (url) {
    cuerpo.click = url;
    cuerpo.actions = [{ action: "view", label: "Abrir la página", url }];
  }
  const headers = { "Content-Type": "application/json" };
  if (ajustes.ntfyToken) headers.Authorization = `Bearer ${ajustes.ntfyToken}`;
  try {
    const r = await fetchFn(servidor + "/", { method: "POST", headers, body: JSON.stringify(cuerpo) });
    return r.ok;
  } catch {
    return false;
  }
}

const sinMeta = (r) => {
  if (!r) return null;
  const { col, id, updatedAt, dev, deleted, ...resto } = r;
  return resto;
};

// Revisa todas las vigías activas. Separado de la red de GitHub para poder probarlo.
// Lo que armó el flujo «Indicadores» en este mismo repo (indicadores/resumen.json).
async function leerResumenLocal() {
  try { return JSON.parse(await readFile(new URL("../indicadores/resumen.json", import.meta.url), "utf8")); } catch { return null; }
}

export async function revisarTodo({ store, leerResumen = leerResumenLocal, ahora = () => Date.now(), fetchFn = fetch, pedido = "", pausaConfirmar = 20000, pausaReintento = 5000, pausaPrecios = 800, urlApp = "", owner = "", tokensLectura = [], repoApp = "vigia-app", log = () => {} }) {
  const vivos = (await store.getAllRecords()).filter((r) => !r.deleted);
  const ajustes = vivos.find((r) => r.col === "ajustes" && r.id === "general") || {};
  const vigias = vivos.filter((r) => r.col === "vigias");
  const estados = new Map(vivos.filter((r) => r.col === "estado").map((r) => [r.id, r]));
  const cambios = [];
  const marca = (r) => ({ deleted: false, ...r, updatedAt: ahora(), dev: "revisor" });
  let revisadas = 0;
  let avisos = 0;
  const forzarLatido = !!pedido;
  const todosLosPrecios = pedido.startsWith("p:"); // "Revisar precios ahora" en la app
  const nuevos = new Map(); // id → estado nuevo
  const preciosConAviso = []; // [{ v, estado, aviso }]

  for (const v of vigias) {
    if (v.activo === false || !v.url) continue;
    const previo = sinMeta(estados.get(v.id));
    let r;
    if (v.regla === "precio") {
      // Los precios no cambian a cada rato: cada uno se revisa en su turno (~cada 2 h), salvo
      // los nuevos, los que tienen un aviso pendiente y cuando pides "Revisar ahora".
      // Las tiendas que bloquean a GitHub las revisa la Estación en el PC.
      if (esSoloPC(v, previo)) continue;
      const toca = todosLosPrecios || !previo || previo.avisoPendiente || tocaPrecio(v.id, ahora());
      if (!toca) continue;
      if (revisadas) await espera(pausaPrecios);
      const pagina = await traerConReintento(urlDePrecio(v.url), { fetchFn, pausaReintento });
      r = evaluarPrecio(v, pagina, previo, { ahora: ahora() });
      const pendiente = r.estado.avisoPendiente || null;
      if (r.aviso || pendiente) preciosConAviso.push({ v, estado: r.estado, aviso: r.aviso || pendiente, nuevo: !!r.aviso });
    } else {
      let pagina = await traerConReintento(v.url, { fetchFn, pausaReintento });
      r = evaluar(v, pagina, previo, { ahora: ahora(), forzarLatido });
      if (r.confirmar) {
        await espera(pausaConfirmar);
        pagina = await traerConReintento(v.url, { fetchFn, pausaReintento });
        r = evaluar(v, pagina, previo, { ahora: ahora(), confirmacion: true, forzarLatido });
      }
      // Un aviso que no se pudo mandar la vez anterior se reintenta.
      const pendiente = r.estado.avisoPendiente || null;
      const porMandar = r.aviso || pendiente;
      if (porMandar) {
        const ok = await avisar(ajustes, porMandar, v.url, { fetchFn });
        if (ok) avisos++;
        r.estado.avisoPendiente = ok || !ajustes.ntfyTema ? null : porMandar;
        if (r.aviso && r.estado.eventos?.[0]) r.estado.eventos[0].avisado = ok;
      }
    }
    revisadas++;
    nuevos.set(v.id, { previo, estado: r.estado });
  }

  // Las bajadas de precio de una ronda van en un solo aviso (en una oferta pueden bajar muchos a la vez).
  if (preciosConAviso.length) {
    let aviso;
    let url;
    if (preciosConAviso.length === 1) {
      aviso = preciosConAviso[0].aviso;
      url = preciosConAviso[0].v.url;
    } else {
      const lineas = preciosConAviso.map((x) => x.aviso.linea || x.aviso.titulo);
      aviso = {
        titulo: `Bajaron ${preciosConAviso.length} precios`,
        mensaje: lineas.slice(0, 12).join("\n") + (lineas.length > 12 ? `\n…y ${lineas.length - 12} más` : ""),
        prioridad: Math.max(...preciosConAviso.map((x) => x.aviso.prioridad || 4)),
        etiquetas: ["chart_with_downwards_trend"],
      };
      url = urlApp ? `${urlApp}#precios` : "";
    }
    const ok = await avisar(ajustes, aviso, url, { fetchFn });
    if (ok) avisos++;
    for (const x of preciosConAviso) {
      x.estado.avisoPendiente = ok || !ajustes.ntfyTema ? null : x.aviso;
      if (x.nuevo && x.estado.eventos?.[0]) x.estado.eventos[0].avisado = ok;
    }
  }

  for (const [id, { previo, estado }] of nuevos) {
    if (!previo || estable(estado) !== estable(previo)) cambios.push(marca({ col: "estado", id, ...estado }));
  }

  // Mis apps: que tus páginas respondan y sus Actions no fallen.
  let appsRevisadas = 0;
  if (owner) {
    const regPrevio = vivos.find((r) => r.col === "misapps" && r.id === "estado");
    const m = await revisarMisApps({ ajustes, previo: sinMeta(regPrevio), owner, ahora: ahora(), fetchFn, traer, avisar, tokens: tokensLectura, repoPropio: repoApp, pausaReintento });
    avisos += m.avisos;
    appsRevisadas = m.revisadas;
    if (m.cambio) cambios.push(marca({ col: "misapps", id: "estado", ...m.estado }));
  }

  // Indicadores: avisos del dólar, la gasolina y la canasta (según tus ajustes).
  const resumen = await leerResumen();
  if (resumen) {
    const regInd = vivos.find((r) => r.col === "indicadores" && r.id === "avisos");
    const previoInd = sinMeta(regInd);
    const { estado: estInd, avisos: porAvisar } = evaluarIndicadores(resumen, ajustes.indicadores, previoInd);
    for (const a of porAvisar) if (await avisar(ajustes, a, urlApp ? `${urlApp}#indicadores` : "", { fetchFn })) avisos++;
    if (!previoInd || estable(estInd) !== estable(previoInd)) cambios.push(marca({ col: "indicadores", id: "avisos", ...estInd }));
  }

  // Estados de vigías que ya no existen.
  const ids = new Set(vigias.map((v) => v.id));
  for (const id of estados.keys()) if (!ids.has(id)) cambios.push(marca({ col: "estado", id, deleted: true }));

  // "Revisar ahora" desde la app: deja constancia de que este pedido ya se atendió.
  if (pedido) cambios.push(marca({ col: "revisor", id: "ultimo", pedido, t: ahora(), revisadas }));

  // El revisor escribe en los datos: se registra como dispositivo que entiende el formato comprimido.
  const yo = vivos.find((r) => r.col === "dispositivos" && r.id === "revisor");
  if (cambios.length && (!yo || yo.version !== VERSION || ahora() - (yo.seenAt || 0) > 7 * 864e5)) {
    cambios.push(marca({ col: "dispositivos", id: "revisor", caps: [CAP_GZ], version: VERSION, name: "GitHub Actions", seenAt: ahora() }));
  }

  // Lápidas: el registro borrado conserva solo lo mínimo.
  for (const c of cambios) if (c.deleted) for (const k of Object.keys(c)) if (!["col", "id", "updatedAt", "dev", "deleted"].includes(k)) delete c[k];

  log(`Revisadas: ${revisadas} · apps: ${appsRevisadas} · cambios guardados: ${cambios.filter((c) => c.col === "estado" || c.col === "misapps").length} · avisos: ${avisos}`);
  return { cambios, revisadas, avisos };
}

// Un ciclo completo: bajar y descifrar → revisar → subir lo que cambió.
export async function ejecutar({ gh, clave, pedido = "", log = () => {}, ...opciones }) {
  if (!(await gh.get())) {
    log("Todavía no hay datos: abre la app y conéctala con GitHub.");
    return { cambios: [] };
  }
  const store = memoria();
  const getPassphrase = async () => clave;
  await runSync({ store, gh, getPassphrase });
  const res = await revisarTodo({ store, pedido, log, ...opciones });
  if (res.cambios.length) {
    await store.putRecords(res.cambios);
    await runSync({ store, gh, getPassphrase });
  }
  return res;
}

export async function principal(env = process.env) {
  const token = env.VIGIA_TOKEN;
  const clave = env.VIGIA_CLAVE;
  if (!token || !clave) {
    console.log("::notice::Falta configurar los secretos VIGIA_TOKEN y VIGIA_CLAVE (ver README). No se revisó nada.");
    return 0;
  }
  const [owner, repo] = (env.VIGIA_DATOS || "").split("/");
  const gh = createGithub({ owner, repo: repo || "vigia-datos", branch: "main", path: "datos.enc.json", token, fetchFn: fetch });
  const urlApp = owner ? `https://${owner.toLowerCase()}.github.io/${env.VIGIA_REPO_APP || "vigia-app"}/` : "";
  const tokensLectura = [env.VIGIA_MONITOR_TOKEN, env.GH_LECTURA].filter(Boolean);
  await ejecutar({ gh, clave, pedido: env.VIGIA_PEDIDO || "", urlApp, owner, tokensLectura, repoApp: env.VIGIA_REPO_APP || "vigia-app", log: (m) => console.log(m) });
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().then(
    (c) => process.exit(c),
    (e) => {
      // Sin detalles: el registro es público. Los códigos dicen qué revisar.
      const pistas = {
        WRONG_KEY: "La contraseña (VIGIA_CLAVE) no abre los datos.",
        BAD_TOKEN: "El token (VIGIA_TOKEN) no es válido o venció.",
        FORBIDDEN: "El token no tiene permiso sobre vigia-datos.",
        REPO_NOT_FOUND: "No encuentro vigia-datos con ese token.",
      };
      console.log(`::error::${pistas[e?.code] || `Falló la revisión (${e?.code || e?.name || "error"}).`}`);
      process.exit(1);
    }
  );
}
