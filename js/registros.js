// Cómo se parten los datos de Vigía en registros para sincronizar (módulo común).
//   ajustes/general   estilo y avisos (ntfy)                  → los escribe la app
//   vigias/<id>       cada página que vigilas                  → los escribe la app
//   estado/<id>       lo que encontró el revisor en cada una   → los escribe el revisor
//   revisor/ultimo    el último "Revisar ahora" atendido       → lo escribe el revisor
//   misapps/estado    si tus apps responden y sus Actions      → lo escribe el revisor
//   indicadores/avisos qué te avisé del dólar, gasolina, canasta → lo escribe el revisor
// Al estar separados, la app y el revisor nunca se pisan.

export function aRegistros(d) {
  return [
    { col: "ajustes", id: "general", ...d.ajustes },
    ...d.vigias.map((v, i) => ({ col: "vigias", ...v, orden: i })),
    ...Object.entries(d.estados || {}).map(([id, e]) => ({ col: "estado", id, ...e })),
    ...(d.revisor ? [{ col: "revisor", id: "ultimo", ...d.revisor }] : []),
    ...(d.misapps ? [{ col: "misapps", id: "estado", ...d.misapps }] : []),
    ...(d.indicadores ? [{ col: "indicadores", id: "avisos", ...d.indicadores }] : []),
  ];
}

const sin = (r) => {
  const { col, id, updatedAt, dev, deleted, ...resto } = r;
  return resto;
};

export function desdeRegistros(regs) {
  const aj = regs.find((r) => r.col === "ajustes" && r.id === "general");
  const vigias = regs
    .filter((r) => r.col === "vigias")
    .sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0))
    .map((r) => {
      const { col, updatedAt, dev, deleted, orden, ...v } = r;
      return v;
    });
  const estados = {};
  for (const r of regs.filter((x) => x.col === "estado")) estados[r.id] = sin(r);
  const rev = regs.find((r) => r.col === "revisor" && r.id === "ultimo");
  const ma = regs.find((r) => r.col === "misapps" && r.id === "estado");
  const ind = regs.find((r) => r.col === "indicadores" && r.id === "avisos");
  return { ajustes: aj ? sin(aj) : {}, vigias, estados, revisor: rev ? sin(rev) : null, misapps: ma ? sin(ma) : null, indicadores: ind ? sin(ind) : null };
}
