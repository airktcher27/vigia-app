// Vigía · motor de revisión. Funciones puras (sin navegador ni red): las usa el revisor de
// GitHub Actions (Node) y las pruebas. Decide, a partir del HTML de una página y de lo que se
// sabía antes, si hay algo que avisar.

import { leerVTEX, urlCatalogoVTEX } from "./indicadores.js";

export const MAX_EVENTOS = 30;
export const ERROR_AVISAR_MS = 30 * 60 * 1000; // si la página lleva media hora fallando, te aviso
export const ACEPTAR_CORTA_MS = 60 * 60 * 1000; // una página más corta durante una hora ya es la nueva normal
export const LATIDO_MS = 55 * 60 * 1000; // "revisada hace…" se guarda como mucho cada hora

export const REGLAS = {
  desaparece: "desaparece",
  aparece: "aparece",
  cambia: "cambia",
  precio: "precio",
};

// ---------- texto ----------
const ENTIDADES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
  ntilde: "ñ", Ntilde: "Ñ", uuml: "ü", Uuml: "Ü", ccedil: "ç", Ccedil: "Ç", agrave: "à", egrave: "è", ograve: "ò",
  atilde: "ã", otilde: "õ", Atilde: "Ã", Otilde: "Õ", acirc: "â", ecirc: "ê", ocirc: "ô",
  iexcl: "¡", iquest: "¿", laquo: "«", raquo: "»", ndash: "–", mdash: "—", hellip: "…", middot: "·", bull: "•",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", copy: "©", reg: "®", deg: "°", euro: "€", times: "×", ordm: "º", ordf: "ª",
};

export function decodificarEntidades(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (m, e) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(n); } catch { return m; }
    }
    return ENTIDADES[e] ?? ENTIDADES[e.toLowerCase()] ?? m;
  });
}

// Minúsculas, sin tildes y con los espacios juntados. `mapa[i]` dice de qué posición del texto
// original viene el carácter i del resultado (para mostrar el fragmento original).
export function normalizarConMapa(s) {
  let texto = "";
  const mapa = [];
  let enEspacio = true;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (/\s/.test(c)) {
      if (!enEspacio) { texto += " "; mapa.push(i); }
      enEspacio = true;
      continue;
    }
    enEspacio = false;
    const base = c.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    for (const b of base) { texto += b; mapa.push(i); }
  }
  if (texto.endsWith(" ")) { texto = texto.slice(0, -1); mapa.pop(); }
  return { texto, mapa };
}

export const normalizar = (s) => normalizarConMapa(String(s ?? "")).texto;

export function tituloDePagina(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return m ? decodificarEntidades(m[1]).replace(/\s+/g, " ").trim().slice(0, 140) : "";
}

// Lo que se lee en la página: sin scripts, estilos ni etiquetas; una línea por bloque.
export function textoVisible(html) {
  const s = String(html)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template|svg|head|iframe)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(br|hr)\b[^>]*>/gi, "\n")
    .replace(/<\/?(p|div|li|h[1-6]|tr|td|th|section|article|header|footer|nav|aside|main|ul|ol|table|blockquote|dd|dt|figcaption|option|button|label|form)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " ");
  return decodificarEntidades(s)
    .split("\n")
    .map((l) => l.replace(/[\s ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

// Todo el código de la página, para encontrar también nombres de imágenes, enlaces y textos
// alternativos (p. ej. "Terapia_cerrada.png"). Sin comentarios, scripts ni estilos: ahí suelen
// quedar restos viejos que harían creer que algo sigue en la página.
export function codigoBuscable(html) {
  const limpio = String(html)
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, " ");
  return decodificarEntidades(limpio).replace(/%[0-9a-f]{2}(?:%[0-9a-f]{2})*/gi, (m) => {
    try { return decodeURIComponent(m); } catch { return m; }
  });
}

// Varias opciones separadas por "|" (basta con que esté una).
export function opciones(texto) {
  return String(texto ?? "").split("|").map((t) => t.trim()).filter(Boolean);
}

function recortarFragmento(original, desde, hasta, margen = 90) {
  const a = Math.max(0, desde - margen);
  const b = Math.min(original.length, hasta + margen);
  let f = original.slice(a, b).replace(/\s+/g, " ").trim();
  if (a > 0) f = "…" + f;
  if (b < original.length) f += "…";
  return f.slice(0, 320);
}

// ¿Está alguno de los textos? Devuelve también un fragmento de alrededor, para la app.
export function buscar(pajar, texto) {
  const { texto: norm, mapa } = normalizarConMapa(pajar);
  for (const op of opciones(texto)) {
    const aguja = normalizar(op);
    if (!aguja) continue;
    const i = norm.indexOf(aguja);
    if (i >= 0) {
      let veces = 0;
      for (let j = i; j >= 0; j = norm.indexOf(aguja, j + aguja.length)) veces++;
      const fin = mapa[i + aguja.length - 1] + 1;
      return { encontrado: true, opcion: op, veces, fragmento: recortarFragmento(pajar, mapa[i], fin) };
    }
  }
  return { encontrado: false, opcion: null, veces: 0, fragmento: null };
}

// Huella corta (FNV-1a de 32 bits) para notar cambios sin guardar la página entera.
export function huella(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

const LINEAS_MAX = 300;
function lineasDe(texto) {
  return texto.split("\n").map((l) => l.slice(0, 200)).slice(0, LINEAS_MAX);
}

export function diferenciasDeLineas(antes = [], despues = []) {
  const a = new Set(antes.map(normalizar));
  const d = new Set(despues.map(normalizar));
  return {
    nuevas: despues.filter((l) => !a.has(normalizar(l))),
    quitadas: antes.filter((l) => !d.has(normalizar(l))),
  };
}

// ---------- configuración de una vigía ----------
export const configDe = (v) => [v.url, v.regla, v.regla === REGLAS.cambia ? "" : v.texto, v.donde].map((x) => String(x ?? "").trim()).join("␟");

const comillas = (t) => `«${t}»`;
const listaOpciones = (t) => opciones(t).map(comillas).join(" o ");

export function describirRegla(v) {
  if (v.regla === REGLAS.precio) {
    const obj = Number(v.objetivo) > 0 ? ` (y con prioridad máxima si llega a ${formatoPrecio(Number(v.objetivo))})` : "";
    return `Te aviso cuando baje el precio${obj}`;
  }
  if (v.regla === REGLAS.cambia) return "Te aviso cuando cambie el texto de la página";
  const donde = v.donde === "codigo" ? " del código" : "";
  if (v.regla === REGLAS.aparece) return `Te aviso cuando aparezca ${listaOpciones(v.texto)}${donde ? " en el código" : ""}`;
  return `Te aviso cuando desaparezca ${listaOpciones(v.texto)}${donde}`;
}

export function nombreDe(v) {
  if (v.nombre?.trim()) return v.nombre.trim();
  try { return new URL(v.url).hostname.replace(/^www\./, ""); } catch { return v.url || "Página"; }
}

// ---------- evaluar ----------
// pagina: { ok, status, html } (lo que devolvió la red) o { error: "texto" }.
// previo: el estado guardado de esta vigía (o null). Devuelve:
//   { estado, aviso: { titulo, mensaje, prioridad, etiquetas } | null, confirmar: bool }
// `confirmar: true` pide volver a descargar la página en unos segundos antes de avisar (para
// que una página caída o a medio cargar no dé una falsa alarma); con `confirmacion: true` se
// acepta el resultado.
export function evaluar(v, pagina, previo, { ahora = Date.now(), confirmacion = false, forzarLatido = false } = {}) {
  const config = configDe(v);
  const base = previo && previo.config === config ? previo : null;
  const e = {
    ...(base || {}),
    config,
    eventos: [...(base?.eventos || [])],
  };
  delete e.col; delete e.id; delete e.updatedAt; delete e.dev; delete e.deleted;
  let aviso = null;
  let huboEvento = false;
  const nombre = nombreDe(v);
  const evento = (tipo, texto, extra = {}) => {
    e.eventos.unshift({ t: ahora, tipo, texto, ...extra });
    e.eventos = e.eventos.slice(0, MAX_EVENTOS);
    huboEvento = true;
  };
  const urgente = !!v.urgente;

  // --- la página no respondió bien ---
  const fallo = pagina.error || (!pagina.ok ? `La página respondió con un error (${pagina.status}).` : null);
  let textoPagina = null;
  if (!fallo) textoPagina = textoVisible(pagina.html);
  const largo = textoPagina ? textoPagina.length : 0;
  // Una página mucho más corta que de costumbre probablemente cargó a medias o es una página de error.
  // Si sigue así durante una hora, se acepta como su nuevo tamaño.
  const corta = !fallo && base?.largo > 600 && largo < base.largo * 0.35;
  const aceptarCorta = corta && e.errorTipo === "incompleta" && ahora - (e.errorDesde || ahora) >= ACEPTAR_CORTA_MS;
  const problema = fallo || (corta && !aceptarCorta ? "La página cargó incompleta (mucho más corta que de costumbre)." : null);

  if (problema) {
    // Solo se guarda cuando empieza el problema y cuando se avisa: no un cambio cada 5 minutos.
    if (!e.error) {
      e.errorDesde = ahora;
      evento("error", problema);
    }
    e.error = problema;
    e.errorTipo = fallo ? "red" : "incompleta";
    if (ahora - e.errorDesde >= ERROR_AVISAR_MS && !e.avisoError) {
      e.avisoError = true;
      aviso = {
        titulo: `Vigía: ${nombre}`,
        mensaje: `Llevo media hora sin poder revisar esta página. ${problema}`,
        prioridad: 3,
        etiquetas: ["warning"],
      };
    }
    return { estado: e, aviso, confirmar: false };
  }

  // --- la página respondió ---
  if (e.error) {
    evento("recupera", "Volví a poder revisarla.");
    if (e.avisoError) {
      aviso = { titulo: `Vigía: ${nombre}`, mensaje: "Ya puedo revisar la página otra vez.", prioridad: 2, etiquetas: ["white_check_mark"] };
    }
  }
  e.error = null;
  e.errorDesde = null;
  e.errorTipo = null;
  e.avisoError = false;
  e.largo = largo;
  e.titulo = tituloDePagina(pagina.html);

  // La primera revisión que sale bien marca el punto de partida (si la primera falló, es la siguiente).
  const primera = !e.desde;
  if (primera) e.desde = ahora;

  if (v.regla === REGLAS.cambia) {
    const lineas = lineasDe(textoPagina);
    const h = huella(lineas.join("\n"));
    if (primera) {
      evento("inicio", "Empecé a vigilar. Te aviso cuando cambie el texto de la página.");
    } else if (h !== e.huella) {
      const { nuevas, quitadas } = diferenciasDeLineas(e.lineas, lineas);
      const detalle = [...nuevas.slice(0, 4).map((l) => `+ ${l}`), ...quitadas.slice(0, 3).map((l) => `− ${l}`)];
      evento("cumple", "Cambió la página.", { detalle });
      aviso = {
        titulo: `Vigía: ${nombre}`,
        mensaje: `Cambió la página.${detalle.length ? "\n" + detalle.join("\n") : ""}`,
        prioridad: urgente ? 5 : 4,
        etiquetas: [urgente ? "rotating_light" : "eyes"],
      };
      e.cumpleDesde = ahora;
    }
    e.huella = h;
    e.lineas = lineas;
    e.fragmento = null;
    e.cumple = false;
  } else {
    const pajar = v.donde === "codigo" ? codigoBuscable(pagina.html) : textoPagina;
    const r = buscar(pajar, v.texto);
    const cumple = v.regla === REGLAS.aparece ? r.encontrado : !r.encontrado;
    const lista = listaOpciones(v.texto);

    if (primera) {
      if (cumple) {
        const texto = v.regla === REGLAS.aparece
          ? `Ya aparece ${comillas(r.opcion)} en la página.`
          : `${lista} no está en la página ahora mismo. Revisa que esté bien escrito, o puede que ya haya pasado lo que esperas.`;
        evento("cumple", texto);
        aviso = { titulo: `Vigía: ${nombre}`, mensaje: texto, prioridad: urgente ? 5 : 4, etiquetas: [urgente ? "rotating_light" : "eyes"] };
        e.cumpleDesde = ahora;
      } else {
        evento("inicio", v.regla === REGLAS.aparece
          ? `Empecé a vigilar. ${lista} todavía no está; te aviso cuando aparezca.`
          : `Empecé a vigilar. ${comillas(r.opcion)} está en la página; te aviso cuando desaparezca.`);
      }
    } else if (cumple && !e.cumple) {
      // Antes de avisar que algo desapareció, se confirma con una segunda descarga.
      if (v.regla === REGLAS.desaparece && !confirmacion) return { estado: previo, aviso: null, confirmar: true };
      const texto = v.regla === REGLAS.aparece
        ? `Apareció ${comillas(r.opcion)} en la página.`
        : `Ya no aparece ${lista} en la página.`;
      evento("cumple", texto);
      aviso = { titulo: `Vigía: ${nombre}`, mensaje: `${texto} Ábrela para ver qué cambió.`, prioridad: urgente ? 5 : 4, etiquetas: [urgente ? "rotating_light" : "eyes"] };
      e.cumpleDesde = ahora;
    } else if (!cumple && e.cumple) {
      evento("vuelve", v.regla === REGLAS.aparece
        ? `${lista} ya no está en la página. Sigo vigilando.`
        : `${comillas(r.opcion)} volvió a la página. Sigo vigilando.`);
      e.cumpleDesde = null;
    }
    e.cumple = cumple;
    e.fragmento = r.fragmento;
    e.veces = r.veces;
    delete e.huella;
    delete e.lineas;
  }

  // "Revisada hace…": se guarda si pasó algo o como mucho cada hora (para no escribir en GitHub cada 5 min).
  const algoCambio = !!aviso || primera || huboEvento || e.fragmento !== base?.fragmento || e.titulo !== base?.titulo;
  if (algoCambio || forzarLatido || !base?.revisadaEn || ahora - base.revisadaEn >= LATIDO_MS) e.revisadaEn = ahora;
  else e.revisadaEn = base.revisadaEn;
  // El largo cambia un poco en muchas páginas: se guarda solo junto con lo demás.
  if (e.revisadaEn === base?.revisadaEn && base?.largo) e.largo = base.largo;

  return { estado: e, aviso, confirmar: false };
}

// =====================================================================
// Precios
// =====================================================================
export const UMBRAL_BAJA = 0.05; // avisa si baja al menos 5 %
export const CICLO_PRECIOS = 24; // un libro se revisa cada 24 rondas de 5 min (~2 h)
const MAX_HISTORIAL = 80;

function recorrerJson(nodo, visitar) {
  if (Array.isArray(nodo)) { for (const x of nodo) recorrerJson(x, visitar); return; }
  if (nodo && typeof nodo === "object") {
    visitar(nodo);
    for (const k of Object.keys(nodo)) recorrerJson(nodo[k], visitar);
  }
}

const numero = (v) => {
  if (v == null) return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^\d.,-]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};

// Precio de un producto, del formato estándar que publican la mayoría de tiendas (schema.org en JSON-LD
// o en meta etiquetas). Devuelve { precio, moneda, disponible, nombre, imagen, precioLista } o null.
export function extraerPrecio(html) {
  // Supermercados VTEX (Jumbo, Olímpica, Carulla, Metro): el revisor lee su catálogo en JSON.
  if (/^\s*\[/.test(String(html))) {
    const v = leerVTEX(String(html));
    if (v) return v.precio ? v : { ...v, precio: null };
  }
  let r = null;
  const bloques = String(html).match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) || [];
  for (const b of bloques) {
    let j;
    try { j = JSON.parse(b.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "").trim()); } catch { continue; }
    recorrerJson(j, (o) => {
      if (r) return;
      const tipos = [].concat(o["@type"] || []);
      if (!tipos.some((t) => /Product|Book/i.test(t)) || !o.offers) return;
      const ofertas = [].concat(o.offers);
      for (const of of ofertas) {
        const precio = numero(of.price ?? of.lowPrice);
        if (!precio) continue;
        const disp = of.availability ? !/OutOfStock|SoldOut|Discontinued/i.test(of.availability) : null;
        r = { precio, moneda: of.priceCurrency || "", disponible: disp, nombre: o.name || "", imagen: [].concat(o.image || [])[0] || "" };
        if (typeof r.imagen === "object") r.imagen = r.imagen.url || "";
        break;
      }
    });
    if (r) break;
  }
  if (!r) {
    const meta = (re) => { const m = re.exec(html); return m ? decodificarEntidades(m[1]) : null; };
    const precio = numero(meta(/<meta[^>]+(?:itemprop=["']price["']|property=["'](?:product|og):price:amount["'])[^>]+content=["']([^"']+)/i)
      ?? meta(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:itemprop=["']price["']|property=["'](?:product|og):price:amount["'])/i));
    if (!precio) return null;
    r = {
      precio,
      moneda: meta(/<meta[^>]+(?:itemprop=["']priceCurrency["']|property=["'](?:product|og):price:currency["'])[^>]+content=["']([^"']+)/i) || "",
      disponible: null,
      nombre: meta(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) || "",
      imagen: meta(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i) || "",
    };
  }
  // Buscalibre: el precio "antes" (tachado).
  const tachado = /precio_tachado_moneda_raw(?:&quot;|")\s*:\s*(?:&quot;|")([\d.]+)/.exec(html);
  r.precioLista = tachado ? numero(tachado[1]) : null;
  if (r.precioLista && r.precioLista <= r.precio) r.precioLista = null;
  return r;
}

export function formatoPrecio(p, moneda = "") {
  if (p == null) return "—";
  const cop = !moneda || /COP/i.test(moneda);
  const n = cop ? Math.round(p).toLocaleString("es-CO") : p.toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return cop ? `$ ${n}` : `${n} ${moneda}`;
}

const pct = (a, b) => Math.round(((b - a) / a) * 100);

// ¿Le toca a esta vigía de precio en esta ronda? Sin guardar nada: cada libro tiene su turno fijo
// dentro de un ciclo de ~2 h (y el turno anterior, por si GitHub se saltó una ronda).
export function tocaPrecio(id, ahora) {
  const ronda = Math.floor(ahora / (5 * 60 * 1000));
  const turno = parseInt(huella(String(id)), 36) % CICLO_PRECIOS;
  return turno === ronda % CICLO_PRECIOS || turno === (ronda - 1) % CICLO_PRECIOS;
}

// Tiendas que no dejan entrar a los servidores de GitHub (responden 403): sus precios los revisa la
// Estación en el PC. Si otra tienda responde 403 al revisor, se marca sola con `soloPC`.
export const HOSTS_SOLO_PC = ["buscalibre."];
// Enlace que el revisor descarga para leer el precio: el catálogo JSON en las tiendas VTEX.
export const urlDePrecio = (url) => urlCatalogoVTEX(url) || url;
export const esSoloPC = (v, e) => !!e?.soloPC || HOSTS_SOLO_PC.some((h) => { try { return new URL(v.url).hostname.includes(h); } catch { return false; } });

// Igual que evaluar(), para vigías de precio. Solo cambia el estado (y se escribe en GitHub) cuando
// cambia el precio, la disponibilidad o hay un error nuevo.
export function evaluarPrecio(v, pagina, previo, { ahora = Date.now() } = {}) {
  const config = configDe({ ...v, texto: "" });
  const base = previo && previo.config === config ? previo : null;
  const fallo = pagina.error || (!pagina.ok ? `La página respondió con un error (${pagina.status}).` : null);
  const datos = fallo ? null : extraerPrecio(pagina.html);
  const problema = fallo || (!datos ? "No encontré el precio en la página." : null);
  if (problema) {
    const e = { ...(base || {}), config, eventos: [...(base?.eventos || [])] };
    delete e.col; delete e.id; delete e.updatedAt; delete e.dev; delete e.deleted;
    if (pagina.status === 403) {
      e.soloPC = true;
      e.error = null;
      return { estado: e, aviso: null };
    }
    if (!e.error) {
      e.errorDesde = ahora;
      e.eventos.unshift({ t: ahora, tipo: "error", texto: problema });
      e.eventos = e.eventos.slice(0, 20);
    }
    e.error = problema;
    return { estado: e, aviso: null };
  }
  return aplicarPrecio(v, datos, previo, { ahora });
}

// Registra un precio leído (de la página del producto, del carro de Buscalibre o de la Estación).
// datos: { precio, moneda, disponible (true/false/null), nombre, imagen, precioLista }.
export function aplicarPrecio(v, datos, previo, { ahora = Date.now() } = {}) {
  const config = configDe({ ...v, texto: "" });
  const base = previo && previo.config === config ? previo : null;
  const e = { ...(base || {}), config, eventos: [...(base?.eventos || [])], historial: [...(base?.historial || [])] };
  delete e.col; delete e.id; delete e.updatedAt; delete e.dev; delete e.deleted;
  const evento = (tipo, texto) => {
    e.eventos.unshift({ t: ahora, tipo, texto });
    e.eventos = e.eventos.slice(0, 20);
  };
  const nombre = nombreDe({ ...v, nombre: v.nombre || e.nombreProducto });
  let aviso = null;
  if (e.error) evento("recupera", "Volví a poder leer el precio.");
  e.error = null;
  e.errorDesde = null;

  const { precio, moneda = "COP", disponible = null } = datos;
  // Agotado y sin precio a la vista (pasa en el carro de Buscalibre): solo se anota que se agotó.
  if (precio == null) {
    if (disponible === false && e.disponible !== false) {
      if (e.desde) evento("vuelve", "Se agotó.");
      e.disponible = false;
    }
    if (datos.nombre) e.nombreProducto = datos.nombre;
    if (datos.imagen) e.imagen = datos.imagen;
    return { estado: e, aviso: null };
  }
  const fp = (p) => formatoPrecio(p, moneda);
  e.moneda = moneda;
  e.nombreProducto = datos.nombre || e.nombreProducto || "";
  if (datos.imagen) e.imagen = datos.imagen;
  e.precioLista = datos.precioLista ?? null;

  if (!e.desde) {
    e.desde = ahora;
    e.inicial = precio;
    e.minimo = precio;
    e.minimoEn = ahora;
    e.maximo = precio;
    e.historial = [[ahora, precio]];
    evento("inicio", `Empecé a seguir el precio: ${fp(precio)}.`);
  } else if (precio !== e.precio) {
    const antes = e.precio;
    const cambio = pct(antes, precio);
    const nuevoMinimo = precio < e.minimo;
    if (precio < antes) {
      evento("cumple", `Bajó de ${fp(antes)} a ${fp(precio)} (${cambio} %)${nuevoMinimo ? " · el más bajo desde que lo sigo" : ""}.`);
      const objetivo = numero(v.objetivo);
      const llegoObjetivo = objetivo && precio <= objetivo && antes > objetivo;
      if ((antes - precio) / antes >= UMBRAL_BAJA || nuevoMinimo || llegoObjetivo) {
        aviso = {
          titulo: `Bajó: ${nombre}`,
          mensaje: `${fp(antes)} → ${fp(precio)} (${cambio} %)${llegoObjetivo ? " · ¡llegó a tu precio objetivo!" : nuevoMinimo ? " · el más bajo desde que lo sigo" : ""}`,
          prioridad: llegoObjetivo || v.urgente ? 5 : 4,
          etiquetas: ["chart_with_downwards_trend"],
          linea: `${nombre}: ${fp(precio)} (${cambio} %)`,
        };
      }
    } else {
      evento("sube", `Subió de ${fp(antes)} a ${fp(precio)} (+${cambio} %).`);
    }
    if (nuevoMinimo) { e.minimo = precio; e.minimoEn = ahora; }
    if (precio > e.maximo) e.maximo = precio;
    e.historial.push([ahora, precio]);
    e.historial = e.historial.slice(-MAX_HISTORIAL);
  }
  if (e.desde !== ahora && disponible !== null && e.disponible !== undefined && e.disponible !== null && disponible !== e.disponible) {
    if (disponible) {
      evento("cumple", "Volvió a estar disponible.");
      aviso ??= { titulo: `Disponible: ${nombre}`, mensaje: `Volvió a estar disponible a ${fp(precio)}.`, prioridad: 4, etiquetas: ["package"], linea: `${nombre}: disponible otra vez` };
    } else {
      evento("vuelve", "Se agotó.");
    }
  }
  e.precio = precio;
  e.disponible = disponible;
  return { estado: e, aviso };
}
