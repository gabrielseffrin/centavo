const QUANTAS_A_VISTA = 3;

/** As fixas nunca ficam escondidas. Uma só também não: o aviso de que ela existe ocuparia o mesmo lugar. */
export function separarPerguntas<P extends { fixa?: boolean }>(perguntas: P[]): { aVista: P[]; resto: P[] } {
  let vagas = QUANTAS_A_VISTA - perguntas.filter((p) => p.fixa).length;
  const visiveis = new Set(perguntas.filter((p) => p.fixa || vagas-- > 0));
  const resto = perguntas.filter((p) => !visiveis.has(p));
  return resto.length > 1 ? { aVista: perguntas.filter((p) => visiveis.has(p)), resto } : { aVista: perguntas, resto: [] };
}
