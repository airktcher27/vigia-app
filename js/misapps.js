// Vigía · Mis apps: revisa que tus páginas de GitHub Pages respondan y que sus GitHub Actions
// no estén fallando ni atrasadas. Lo llama el revisor en cada ronda (cada 5 minutos).
//
// El registro misapps/estado (cifrado en vigia-datos) guarda lo que encontró. Para no escribir
// en vigia-datos a cada ronda, solo cambia cuando algo cambia (o como mucho una vez por hora).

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

// Para las Actions programadas: cada cuánto corren, según las dos últimas corridas por horario.
function limiteAtraso(programadas) {
  if (programadas.length < 2) return 26 * HORA;
  const hueco = programadas[0].t - programadas[1].t;
  return Math.max(hueco * 1.1 + 2 * HORA, 3 * HORA);
}

// Resume las corridas de un repo por workflow (las más nuevas primero).
export function resumirCorridas(corridas, ahora) {
  const porWorkflow = new Map();
  for (const c of corridas) {
    if (!porWorkflow.has(c.workflow_id)) porWorkflow.set(c.workflow_id, []);
    porWorkflow.get(c.workflow_id).push(c);
  }
  const out = [];
  for (const lista of porWorkflow.values()) {
    lista.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
    const terminadas = lista.filter((c) => c.status === "completed");
    const ultima = terminadas[0];
    if (!ultima) continue;
    const programadas = lista.filter((c) => c.event === "schedule").map((c) => ({ t: Date.parse(c.created_at), c }));
    const okProgramada = programadas.find((x) => x.c.conclusion === "success");
    let atrasado = false;
    if (programadas.length) {
      const desde = okProgramada ? okProgramada.t : programadas[programadas.length - 1].t;
      atrasado = ahora - Math.max(desde, programadas[0].t) > limiteAtraso(programadas);
    }
    out.push({
      id: ultima.workflow_id,
      nombre: ultima.name || "Workflow",
      conclusion: ultima.conclusion || "",
      corrida: ultima.id,
      t: Date.parse(ultima.updated_at || ultima.created_at),
      url: ultima.html_url || "",
      programado: programadas.length > 0,
      ultimaProgramadaOk: okProgramada ? okProgramada.t : 0,
      atrasado,
    });
  }
  return out;
}

const FALLA = new Set(["failure", "timed_out", "startup_failure"]);

async function corridasDe(owner, repo, token, fetchFn) {
  const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "vigia-revisor" };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const r = await fetchFn(`https://api.github.com/repos/${owner}/${repo}/actions/runs?per_page=40&exclude_pull_requests=true`, { headers });
    if (r.status === 404 || r.status === 403) return { acceso: false };
    if (!r.ok) return { error: true };
    const j = await r.json();
    return { acceso: true, corridas: j.workflow_runs || [] };
  } catch {
    return { error: true };
  }
}

// Una ronda de Mis apps. Devuelve { estado, cambio, avisos, revisadas }.
export async function revisarMisApps({
  ajustes = {}, previo = null, owner, ahora = Date.now(), fetchFn = fetch, traer, avisar,
  tokens = [], repoPropio = "vigia-app", pausaReintento = 5000,
}) {
  const p = previo || {};
  const estado = { apps: {}, acciones: { ...(p.acciones || {}) }, avisadas: [...(p.avisadas || [])], tAcciones: p.tAcciones || 0, revisadaEn: p.revisadaEn || 0 };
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
      for (const token of [...tokens.filter(Boolean), ""]) {
        res = await corridasDe(owner, repo, token, fetchFn);
        if (res.acceso || res.error) break;
      }
      if (res.error) continue; // GitHub no respondió: se queda lo de la vez anterior
      if (!res.acceso) { estado.acciones[repo] = { acceso: false, workflows: [] }; continue; }
      const workflows = resumirCorridas(res.corridas, ahora)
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
          const cuando = w.ultimaProgramadaOk ? `La última vez que salió bien fue hace ${Math.round((ahora - w.ultimaProgramadaOk) / HORA)} h.` : "Aún no ha salido bien ninguna vez por horario.";
          if (await mandar({ titulo: `«${w.nombre}» de ${nombreApp} está atrasado`, mensaje: `No ha corrido a su hora. ${cuando} GitHub apaga los horarios de los repos sin actividad en 60 días.`, prioridad: 3, etiquetas: ["hourglass"] }, w.url)) {
            w.avisadoAtraso = ahora;
          }
        }
        if (!w.atrasado) w.avisadoAtraso = 0;
      }
      estado.acciones[repo] = { acceso: true, workflows };
    }
    for (const k of Object.keys(estado.acciones)) if (!repos.includes(k)) delete estado.acciones[k];
    estado.avisadas = estado.avisadas.slice(-60);
  }

  if (ahora - estado.revisadaEn >= HORA) cambio = true;
  if (cambio) estado.revisadaEn = ahora;
  return { estado: cambio ? estado : p, cambio, avisos, revisadas: lista.length };
}
