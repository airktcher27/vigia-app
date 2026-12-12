// Vigía · Mis apps: revisa que tus páginas de GitHub Pages respondan y que sus GitHub Actions
// no estén fallando ni atrasadas. Lo llama el revisor en cada ronda (cada 5 minutos).
//
// El registro misapps/estado (cifrado en vigia-datos) guarda lo que encontró. Para no escribir
// en vigia-datos a cada ronda, solo cambia cuando algo cambia (o como mucho una vez por hora).

import { horarioEsperado, cronsDelWorkflow } from "./cron.js";

export const APPS_POR_DEFECTO = [
  { carpeta: "inicio-app", nombre: "Inicio" },
  { carpeta: "finanzas-app", nombre: "Finanzas" },
  { carpeta: "semestre-app", nombre: "Semestre" },
  { carpeta: "gym-app", nombre: "Gym" },
  { carpeta: "biblioteca-app", nombre: "Biblioteca" },
  { carpeta: "notas-app", nombre: "Notas" },
  { carpeta: "vigia-app", nombre: "Vigía" },
  { carpeta: "viaje-app", nombre: "Viaje" },
  { carpeta: "paideia-app", nombre: "Paideia" },
  { carpeta: "periodico-app", nombre: "Periódico" },
];

const HORA = 3600e3;
const CADA_ACCIONES = 30 * 60e3; // las Actions se miran cada 30 minutos
const CADA_HORARIOS = 12 * HORA; // los archivos de los workflows (su cron) se releen cada 12 horas
const FALLOS_PARA_CAIDA = 2; // dos rondas seguidas sin responder (unos 10 minutos)

export function listaDeApps(ajustes = {}) {
  const lista = Array.isArray(ajustes.misApps) && ajustes.misApps.length ? ajustes.misApps : APPS_POR_DEFECTO;
  return lista
    .filter((a) => a && a.carpeta && a.activo !== false)
    .map((a) => ({ carpeta: String(a.carpeta).trim().replace(/^\/+|\/+$/g, ""), nombre: a.nombre || a.carpeta }));
}

// ¿La página está viva? GitHub Pages responde 404 con su propia página cuando el sitio no existe.
export function paginaViva(p) {
  if (!p || p.error) return false;
  if (p.status !== 200) return false;
  const html = p.html || "";
  return /<title/i.test(html) && !/site not found/i.test(html);
}

// Margen antes de dar por atrasada una Action programada. GitHub retrasa los horarios a veces
// varias horas (un domingo se retrasó unas 8 h), así que el margen crece con la frecuencia:
// un cuarto del intervalo, entre 3 y 12 horas. Un workflow semanal avisa ~180 h después del anterior.
export function margenAtraso(cada) {
  return Math.min(Math.max(cada * 0.25, 3 * HORA), 12 * HORA);
}

// Si no se pudo leer el horario del workflow: se deduce de las corridas, con mucho margen.
function limiteSinHorario(programadas) {
  if (programadas.length < 2) return 8 * 24 * HORA;
  let hueco = 0;
  for (let i = 1; i < programadas.length; i++) hueco = Math.max(hueco, programadas[i - 1].t - programadas[i].t);
  return Math.max(hueco * 1.1 + 12 * HORA, 26 * HORA);
}

// Resume las corridas de un repo por workflow (las más nuevas primero).
// horarios: { [workflow_id]: { crons, estado, creado } } leído de los archivos del repo.
// programadasPorId: { [workflow_id]: corridas por horario } (para que no las tapen otras más frecuentes).
export function resumirCorridas(corridas, ahora, horarios = null, programadasPorId = {}) {
  const porWorkflow = new Map();
  const vistasYa = new Set();
  for (const c of [...corridas, ...Object.values(programadasPorId).filter(Boolean).flat()]) {
    if (vistasYa.has(c.id)) continue; // las corridas por horario pueden venir en las dos listas
    vistasYa.add(c.id);
    if (!porWorkflow.has(c.workflow_id)) porWorkflow.set(c.workflow_id, []);
    porWorkflow.get(c.workflow_id).push(c);
  }
  const out = [];
  for (const [id, lista] of porWorkflow) {
    lista.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const terminadas = lista.filter((c) => c.status === "completed");
    const ultima = terminadas[0];
    if (!ultima) continue;
    const programadas = lista.filter((c) => c.event === "schedule").map((c) => ({ t: Date.parse(c.created_at), c }));
    const okProgramada = programadas.find((x) => x.c.conclusion === "success");
    const h = horarios ? horarios[id] : undefined;
    let atrasado = false;
    let apagado = false;
    let tocaba = 0;
    let programado = programadas.length > 0;
    if (h) {
      // Horario leído del archivo: es lo que manda.
      programado = h.crons.length > 0;
      if (h.estado === "disabled_inactivity" && programado) apagado = true;
      else if (h.estado === "active" && programado && programadasPorId[id] !== null) {
        const he = horarioEsperado(h.crons, ahora);
        if (he) {
          const ultimaProg = programadas.length ? programadas[0].t : 0;
          const corrioDespues = ultimaProg >= he.esperado - 10 * 60e3;
          // Un horario puesto o cambiado después de la hora que le tocaba aún no ha tenido su primera vez
          const existia = Math.max(h.creado || 0, h.cambiado || 0) < he.esperado;
          if (!corrioDespues && existia && ahora - he.esperado > margenAtraso(he.cada)) { atrasado = true; tocaba = he.esperado; }
        }
      }
    } else if (horarios === null && programadas.length) {
      const desde = okProgramada ? okProgramada.t : programadas[programadas.length - 1].t;
      atrasado = ahora - Math.max(desde, programadas[0].t) > limiteSinHorario(programadas);
    }
    out.push({
      id: ultima.workflow_id,
      nombre: ultima.name || "Workflow",
      conclusion: ultima.conclusion || "",
      corrida: ultima.id,
      t: Date.parse(ultima.updated_at || ultima.created_at),
      url: ultima.html_url || "",
      programado,
      ultimaProgramadaOk: okProgramada ? okProgramada.t : 0,
      atrasado: atrasado || apagado,
      apagado,
      tocaba,
    });
  }
  return out;
}

const FALLA = new Set(["failure", "timed_out", "startup_failure"]);

function cabeceras(token, accept = "application/vnd.github+json") {
  const headers = { Accept: accept, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "vigia-revisor" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function pedirJson(url, token, fetchFn) {
  try {
    const r = await fetchFn(url, { headers: cabeceras(token) });
    if (r.status === 404 || r.status === 403) return { acceso: false };
    if (!r.ok) return { error: true };
    return { acceso: true, json: await r.json() };
  } catch {
    return { error: true };
  }
}

async function corridasDe(owner, repo, token, fetchFn) {
  const r = await pedirJson(`https://api.github.com/repos/${owner}/${repo}/actions/runs?per_page=40&exclude_pull_requests=true`, token, fetchFn);
  return r.acceso ? { acceso: true, corridas: r.json.workflow_runs || [] } : r;
}

// Cuándo se cambió por última vez el archivo del workflow (un horario recién puesto aún no ha tenido su primera hora).
async function cambiadoEn(owner, repo, path, token, fetchFn) {
  const r = await pedirJson(`https://api.github.com/repos/${owner}/${repo}/commits?path=${encodeURIComponent(path)}&per_page=1`, token, fetchFn);
  const c = r.acceso && Array.isArray(r.json) ? r.json[0] : null;
  return c ? Date.parse(c.commit?.committer?.date || c.commit?.author?.date || "") || null : null;
}

// Lee la lista de workflows del repo y el cron de cada uno. Devuelve { [id]: { crons, estado, creado, cambiado } } o null.
async function horariosDe(owner, repo, token, fetchFn, anterior = null, ahora = Date.now()) {
  const lista = await pedirJson(`https://api.github.com/repos/${owner}/${repo}/actions/workflows?per_page=100`, token, fetchFn);
  if (!lista.acceso) return null;
  const out = {};
  for (const w of lista.json.workflows || []) {
    if (!w.path || !/^\.github\/workflows\//.test(w.path)) continue; // los de GitHub Pages, Dependabot, etc. no tienen archivo
    let texto = null;
    try {
      const r = await fetchFn(`https://api.github.com/repos/${owner}/${repo}/contents/${w.path}`, { headers: cabeceras(token, "application/vnd.github.raw") });
      if (r.ok) texto = await r.text();
    } catch { /* sin archivo: queda sin horario */ }
    if (texto === null) return null; // si un archivo no se pudo leer, mejor no adivinar ninguno
    const crons = cronsDelWorkflow(texto);
    let cambiado = crons.length ? await cambiadoEn(owner, repo, w.path, token, fetchFn) : 0;
    if (cambiado === null) {
      // Sin la fecha del último cambio: si el horario es el mismo de antes, se guarda la fecha de antes; si es nuevo, cuenta desde ahora
      const prev = anterior && anterior[w.id];
      cambiado = prev && prev.crons.join("|") === crons.join("|") ? prev.cambiado || 0 : ahora;
    }
    out[w.id] = { crons, estado: w.state || "active", creado: Date.parse(w.created_at) || 0, cambiado };
  }
  return out;
}

async function programadasDe(owner, repo, id, token, fetchFn) {
  const r = await pedirJson(`https://api.github.com/repos/${owner}/${repo}/actions/workflows/${id}/runs?event=schedule&per_page=5&exclude_pull_requests=true`, token, fetchFn);
  return r.acceso ? r.json.workflow_runs || [] : null; // null: no se supo (no se adivina atraso)
}

// «dom 13 de dic a las 6:41 a. m.», en hora de Colombia
function cuandoTocaba(t) {
  const z = { timeZone: "America/Bogota" };
  const f = (op) => new Intl.DateTimeFormat("es-CO", { ...z, ...op }).format(t);
  const sinPunto = (x) => x.replace(/\.$/, "");
  return `${sinPunto(f({ weekday: "short" }))} ${f({ day: "numeric" })} de ${sinPunto(f({ month: "short" }))} a las ${f({ hour: "numeric", minute: "2-digit" })}`;
}

// Una ronda de Mis apps. Devuelve { estado, cambio, avisos, revisadas }.
export async function revisarMisApps({
  ajustes = {}, previo = null, owner, ahora = Date.now(), fetchFn = fetch, traer, avisar,
  tokens = [], repoPropio = "vigia-app", pausaReintento = 5000,
}) {
  const p = previo || {};
  const estado = { apps: {}, acciones: { ...(p.acciones || {}) }, horarios: { ...(p.horarios || {}) }, avisadas: [...(p.avisadas || [])], tAcciones: p.tAcciones || 0, revisadaEn: p.revisadaEn || 0 };
  if (ajustes.misAppsActivo === false || !owner) return { estado: p, cambio: false, avisos: 0, revisadas: 0 };
  const lista = listaDeApps(ajustes);
  const base = `https://${owner.toLowerCase()}.github.io/`;
  let avisos = 0;
  let cambio = false;
  const mandar = async (aviso, url) => {
    const ok = await avisar(ajustes, aviso, url, { fetchFn });
    if (ok) avisos++;
    return ok;
  };

  // 1. Páginas
  const resultados = await Promise.all(lista.map(async (a) => {
    const url = base + a.carpeta + "/";
    let pag = await traer(url, { fetchFn, timeout: 20000 });
    if (!paginaViva(pag)) {
      await new Promise((r) => setTimeout(r, pausaReintento));
      pag = await traer(url, { fetchFn, timeout: 20000 });
    }
    return { a, url, pag };
  }));
  for (const { a, url, pag } of resultados) {
    const antes = (p.apps || {})[a.carpeta] || {};
    const viva = paginaViva(pag);
    const e = { nombre: a.nombre, ok: viva, status: pag.status || 0, fallos: viva ? 0 : (antes.fallos || 0) + 1, caidaDesde: null, avisadaCaida: false };
    if (!viva && e.fallos >= FALLOS_PARA_CAIDA) {
      e.caidaDesde = antes.caidaDesde || ahora;
      e.avisadaCaida = !!antes.avisadaCaida;
      if (!e.avisadaCaida) {
        const detalle = pag.status ? `responde con error ${pag.status}` : "no responde";
        e.avisadaCaida = await mandar({ titulo: `Se cayó ${a.nombre}`, mensaje: `Tu app ${a.nombre} ${detalle} desde hace unos minutos.`, prioridad: 4, etiquetas: ["rotating_light"] }, url);
      }
    } else if (viva && antes.avisadaCaida) {
      const min = Math.max(1, Math.round((ahora - (antes.caidaDesde || ahora)) / 60e3));
      await mandar({ titulo: `Volvió ${a.nombre}`, mensaje: `${a.nombre} responde de nuevo (estuvo caída unos ${min} min).`, prioridad: 3, etiquetas: ["white_check_mark"] }, url);
    }
    estado.apps[a.carpeta] = e;
    const resumen = (x) => `${x.ok}|${x.fallos >= FALLOS_PARA_CAIDA}|${x.avisadaCaida}|${x.status}`;
    if (resumen(e) !== resumen(antes) || (e.fallos > 0) !== ((antes.fallos || 0) > 0)) cambio = true;
  }
  if (Object.keys(p.apps || {}).some((k) => !estado.apps[k])) cambio = true;

  // 2. GitHub Actions (cada 30 minutos)
  if (ahora - estado.tAcciones >= CADA_ACCIONES) {
    estado.tAcciones = ahora;
    cambio = true;
    const repos = lista.map((a) => a.carpeta).filter((r) => !r.includes("/"));
    for (const repo of repos) {
      let res = { acceso: false };
      let token = "";
      for (const tk of [...tokens.filter(Boolean), ""]) {
        res = await corridasDe(owner, repo, tk, fetchFn);
        token = tk;
        if (res.acceso || res.error) break;
      }
      if (res.error) continue; // GitHub no respondió: se queda lo de la vez anterior
      if (!res.acceso) { estado.acciones[repo] = { acceso: false, workflows: [] }; delete estado.horarios[repo]; continue; }
      // El horario de cada workflow sale de su archivo (se relee cada 12 h)
      let hor = estado.horarios[repo];
      if (!hor || ahora - hor.t >= CADA_HORARIOS) {
        const leidos = await horariosDe(owner, repo, token, fetchFn, hor ? hor.wf : null, ahora);
        // Si no se pudo leer, se guarda la vez anterior (o nada) y se reintenta en 12 h
        hor = estado.horarios[repo] = leidos ? { t: ahora, wf: leidos } : { t: ahora, wf: hor ? hor.wf : null };
      }
      const programadasPorId = {};
      if (hor.wf) {
        for (const [id, h] of Object.entries(hor.wf)) {
          if (h.crons.length && h.estado === "active") programadasPorId[id] = await programadasDe(owner, repo, id, token, fetchFn);
        }
      }
      const workflows = resumirCorridas(res.corridas, ahora, hor.wf, programadasPorId)
        .filter((w) => !(repo === repoPropio && /revisar/i.test(w.nombre))); // el propio revisor: si corre, no está atrasado
      const previos = new Map(((p.acciones || {})[repo]?.workflows || []).map((w) => [w.id, w]));
      for (const w of workflows) {
        const antes = previos.get(w.id) || {};
        const nombreApp = lista.find((a) => a.carpeta === repo)?.nombre || repo;
        if (FALLA.has(w.conclusion) && !estado.avisadas.includes(w.corrida)) {
          if (await mandar({ titulo: `Falló «${w.nombre}» en ${nombreApp}`, mensaje: `La última corrida de «${w.nombre}» terminó con error. Ábrela para ver el detalle.`, prioridad: 4, etiquetas: ["x"] }, w.url)) {
            estado.avisadas.push(w.corrida);
          }
        }
        w.avisadoAtraso = antes.avisadoAtraso || 0;
        if (w.atrasado && ahora - w.avisadoAtraso > 24 * HORA) {
          const aviso = w.apagado
            ? { titulo: `GitHub apagó el horario de «${w.nombre}» en ${nombreApp}`, mensaje: "GitHub lo desactivó porque el repo lleva 60 días sin cambios. Se vuelve a encender en la pestaña Actions del repo." }
            : { titulo: `«${w.nombre}» de ${nombreApp} está atrasado`, mensaje: `Le tocaba correr el ${cuandoTocaba(w.tocaba || ahora)} y aún no ha corrido.` };
          if (await mandar({ ...aviso, prioridad: 3, etiquetas: ["hourglass"] }, w.url)) {
            w.avisadoAtraso = ahora;
          }
        }
        if (!w.atrasado) w.avisadoAtraso = 0;
      }
      estado.acciones[repo] = { acceso: true, workflows };
    }
    for (const k of Object.keys(estado.acciones)) if (!repos.includes(k)) delete estado.acciones[k];
    for (const k of Object.keys(estado.horarios)) if (!repos.includes(k)) delete estado.horarios[k];
    estado.avisadas = estado.avisadas.slice(-60);
  }

  if (ahora - estado.revisadaEn >= HORA) cambio = true;
  if (cambio) estado.revisadaEn = ahora;
  return { estado: cambio ? estado : p, cambio, avisos, revisadas: lista.length };
}
