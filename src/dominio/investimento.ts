import { diaCompleto, diasEntre, type Dia } from './datas';
import type { Centavos } from './dinheiro';

export type TipoDeInvestimento = 'cofrinho' | 'cdb';

/**
 * - `inicial`: o que já estava aplicado quando o investimento foi cadastrado. Não passa pelo Resumo.
 * - `aplicacao` e `resgate`: dinheiro que saiu da conta ou voltou para ela.
 * - `atualizacao`: quanto o banco diz que vale naquele dia.
 */
export type TipoDeRegistro = 'inicial' | 'aplicacao' | 'resgate' | 'atualizacao';

export type DadosDoRegistro = {
  tipo: TipoDeRegistro;
  data: Dia;
  valor: Centavos;
  /** Só no resgate: não sobrou nada, mesmo que o valor recebido não bata com o último conhecido. */
  total: boolean;
};
export type Registro = DadosDoRegistro & { id: number };

export type Passo = Registro & { depois: Centavos; rendeu: Centavos };

export type Posicao = {
  valor: Centavos;
  aplicado: Centavos;
  resgatado: Centavos;
  rendimento: Centavos;
  /** O dia da última vez em que o valor foi informado, e não só calculado. */
  informadoEm: Dia | null;
  passos: Passo[];
};

/** Um registro novo entra depois dos outros do mesmo dia. */
export const AINDA_SEM_ID = Number.MAX_SAFE_INTEGER;

/**
 * Refaz a história na ordem dos dias. O app não sabe quanto o banco paga: o rendimento é a
 * diferença entre o que o banco informa e o que a pessoa pôs e tirou.
 */
export function acompanhar(registros: Registro[]): Posicao {
  let valor = 0;
  let aplicado = 0;
  let resgatado = 0;
  let informadoEm: Dia | null = null;
  const passos: Passo[] = [];

  for (const r of ordenar(registros)) {
    const esperado = r.tipo === 'atualizacao' ? valor : valor + (r.tipo === 'resgate' ? -r.valor : r.valor);
    // Resgatar mais do que o último valor conhecido só é possível porque rendeu nesse meio-tempo.
    const depois = r.tipo === 'atualizacao' ? r.valor : r.total ? 0 : Math.max(0, esperado);
    if (r.tipo === 'inicial' || r.tipo === 'aplicacao') aplicado += r.valor;
    if (r.tipo === 'resgate') resgatado += r.valor;
    if (r.tipo === 'inicial' || r.tipo === 'atualizacao') informadoEm = r.data;
    passos.push({ ...r, depois, rendeu: depois - esperado });
    valor = depois;
  }
  return { valor, aplicado, resgatado, rendimento: valor + resgatado - aplicado, informadoEm, passos };
}

function ordenar(registros: Registro[]): Registro[] {
  return [...registros].sort((a, b) => (a.data === b.data ? a.id - b.id : a.data < b.data ? -1 : 1));
}

const DIAS_DE_AVISO = 7;

/** Vence logo ou já venceu, e ainda consta dinheiro lá. */
export function pedeAtencao(vencimento: Dia | null, valor: Centavos, hoje: Dia): boolean {
  return vencimento !== null && valor > 0 && diasEntre(hoje, vencimento) <= DIAS_DE_AVISO;
}

export function descreverVencimento(vencimento: Dia, hoje: Dia): string {
  const faltam = diasEntre(hoje, vencimento);
  if (faltam < 0) return `Venceu em ${diaCompleto(vencimento)}`;
  if (faltam === 0) return 'Vence hoje';
  if (faltam === 1) return 'Vence amanhã';
  return faltam <= DIAS_DE_AVISO ? `Vence em ${faltam} dias` : `Vence em ${diaCompleto(vencimento)}`;
}
