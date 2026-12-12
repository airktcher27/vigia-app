// Vigía · utilidades de la app.

export const VERSION = "0.5.0";

export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];
export const nuevoId = () => (crypto.randomUUID ? crypto.randomUUID().slice(0, 13) : Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
export const clonar = (o) => JSON.parse(JSON.stringify(o));

export function escapar(texto) {
  return String(texto ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function preferencia(clave, porDefecto) {
  try {
    const v = localStorage.getItem(`vigia:${clave}`);
    return v === null ? porDefecto : JSON.parse(v);
  } catch {
    return porDefecto;
  }
}
export function guardarPreferencia(clave, valor) {
  try { localStorage.setItem(`vigia:${clave}`, JSON.stringify(valor)); } catch {}
}

// Tema de ntfy difícil de adivinar (cualquiera que lo conozca podría leer tus avisos).
export function temaAleatorio() {
  const letras = "abcdefghijkmnpqrstuvwxyz23456789";
  const b = crypto.getRandomValues(new Uint8Array(12));
  return "vigia-" + [...b].map((x) => letras[x % letras.length]).join("");
}

// ---------- fechas ----------
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const hora = (d) => d.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });

export function hace(ts, ahora = Date.now()) {
  if (!ts) return "";
  const s = Math.round((ahora - ts) / 1000);
  if (s < 60) return "hace un momento";
  const m = Math.round(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 12) return `hace ${h} h`;
  return cuando(ts, ahora);
}

export function cuando(ts, ahora = Date.now()) {
  const d = new Date(ts);
  const hoy = new Date(ahora);
  const ayer = new Date(ahora - 864e5);
  const mismoDia = (a, b) => a.toDateString() === b.toDateString();
  if (mismoDia(d, hoy)) return `hoy ${hora(d)}`;
  if (mismoDia(d, ayer)) return `ayer ${hora(d)}`;
  const anio = d.getFullYear() !== hoy.getFullYear() ? ` ${d.getFullYear()}` : "";
  return `${d.getDate()} ${MESES[d.getMonth()]}${anio} ${hora(d)}`;
}

export function dominio(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; }
}
