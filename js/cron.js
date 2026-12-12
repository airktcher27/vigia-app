// Vigía · lee el horario (cron) de un workflow de GitHub Actions y calcula cuándo le tocaba correr.
// GitHub usa cron de 5 campos en UTC: minuto hora día-del-mes mes día-de-la-semana.

const NOMBRES_MES = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const NOMBRES_DIA = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
const MIN = 60e3;

function campo(txt, min, max, nombres = {}) {
  const valores = new Set();
  const num = (s) => {
    const k = s.toUpperCase();
    if (k in nombres) return nombres[k];
    const n = Number(s);
    if (!Number.isInteger(n)) throw new Error("cron");
    return n;
  };
  for (const parte of txt.split(",")) {
    const [rango, pasoTxt] = parte.split("/");
    const paso = pasoTxt === undefined ? 1 : Number(pasoTxt);
    if (!Number.isInteger(paso) || paso < 1) throw new Error("cron");
    let a, b;
    if (rango === "*") { a = min; b = max; }
    else if (rango.includes("-")) { const [x, y] = rango.split("-"); a = num(x); b = num(y); }
    else { a = num(rango); b = pasoTxt === undefined ? a : max; }
    if (a < min || b > max + (max === 6 ? 1 : 0) || a > b) throw new Error("cron");
    for (let v = a; v <= b; v += paso) valores.add(max === 6 && v === 7 ? 0 : v);
  }
  return { valores, todos: txt === "*" || txt.startsWith("*/") };
}

export function leerCron(expr) {
  const p = String(expr || "").trim().split(/\s+/);
  if (p.length !== 5) return null;
  try {
    return {
      minuto: campo(p[0], 0, 59), hora: campo(p[1], 0, 23), dia: campo(p[2], 1, 31),
      mes: campo(p[3], 1, 12, NOMBRES_MES), semana: campo(p[4], 0, 6, NOMBRES_DIA),
    };
  } catch {
    return null;
  }
}

function coincideDia(c, f) {
  const dm = c.dia.valores.has(f.getUTCDate());
  const ds = c.semana.valores.has(f.getUTCDay());
  if (c.dia.todos && c.semana.todos) return true;
  if (c.dia.todos) return ds;
  if (c.semana.todos) return dm;
  return dm || ds; // si los dos están restringidos, basta uno (como cron)
}

// La última vez que le tocaba correr, en o antes de `hasta` (ms). Busca hasta ~400 días atrás.
export function ultimaHora(c, hasta) {
  const f = new Date(Math.floor(hasta / MIN) * MIN);
  f.setUTCSeconds(0, 0);
  const minutos = [...c.minuto.valores].sort((a, b) => b - a);
  const horas = [...c.hora.valores].sort((a, b) => b - a);
  for (let d = 0; d < 400; d++) {
    const dia = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth(), f.getUTCDate() - d));
    if (!c.mes.valores.has(dia.getUTCMonth() + 1) || !coincideDia(c, dia)) continue;
    for (const h of horas) {
      for (const m of minutos) {
        const t = dia.getTime() + h * 3600e3 + m * MIN;
        if (t <= hasta) return t;
      }
    }
  }
  return null;
}

// Saca los cron de un archivo de workflow (sin leer todo el YAML).
export function cronsDelWorkflow(texto) {
  const out = [];
  const re = /^\s*-?\s*cron\s*:\s*(['"]?)([^'"#\r\n]+?)\1\s*(?:#.*)?$/gm;
  let m;
  while ((m = re.exec(texto || ""))) if (leerCron(m[2])) out.push(m[2].trim());
  return out;
}

// Para varios cron: cuándo le tocaba por última vez y cada cuánto corre (el hueco entre las dos últimas).
export function horarioEsperado(crons, ahora) {
  const leidos = crons.map(leerCron).filter(Boolean);
  if (!leidos.length) return null;
  const ultimaDe = (hasta) => Math.max(...leidos.map((c) => ultimaHora(c, hasta) ?? -Infinity));
  const esperado = ultimaDe(ahora);
  if (!Number.isFinite(esperado)) return null;
  const anterior = ultimaDe(esperado - MIN);
  const cada = Number.isFinite(anterior) ? esperado - anterior : 24 * 3600e3;
  return { esperado, cada };
}
