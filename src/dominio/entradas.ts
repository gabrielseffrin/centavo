import type { CompraGravada, Lancado } from './comprasDoBanco';
import { diasEntre, type Competencia } from './datas';
import type { Centavos } from './dinheiro';
import { ehCpf, levouOSalario, sinalDaEntrada, type SinalDaEntrada } from './textosDoBanco';

/** O salário adianta, atrasa e emenda feriado. */
export const FOLGA_DO_SALARIO = 10;

/** Vale perguntar se é o salário previsto. Férias e horas extras aumentam muito o valor, e dois depósitos o dividem. */
export function podeSerSalario(valor: Centavos, previsto: Centavos, sinal: SinalDaEntrada['salario']): boolean {
  if (sinal === 'do-mes') return true;
  return valor >= previsto * (sinal === 'extra' ? 0.7 : 1 / 3);
}

/** O salário que a pessoa confirmou antes de o banco mostrar. Só liga quando não há outro possível, dos dois lados. */
export function ligarSalarios(compras: CompraGravada[], lancados: Lancado[]): Map<number, number> {
  const entradas = compras.filter((c) => c.situacao === 'nova' && c.tipo === 'receita' && !c.noCredito);
  const salarios = lancados.filter((l) => l.entradaFixaId);
  const serve = (c: CompraGravada, l: Lancado) =>
    c.meioId === l.meioId && c.valor === l.valor && Math.abs(diasEntre(c.dia, l.data)) <= FOLGA_DO_SALARIO;
  return new Map(entradas.flatMap((c) => {
    const possiveis = salarios.filter((l) => serve(c, l));
    return possiveis.length === 1 && entradas.filter((e) => serve(e, possiveis[0]!)).length === 1 ? [[c.id, possiveis[0]!.id] as const] : [];
  }));
}

/** Um TED de sexta pode cair na segunda. */
const DIAS_NO_CAMINHO = 3;

const provada = (c: CompraGravada) => c.motivo === 'transferencia' || c.motivo === 'propria';
/** O salário levado para outra conta chega lá com o documento da empresa. */
const levado = (saida: CompraGravada, entrada: CompraGravada) => levouOSalario(saida.descricao, saida.operacao)
  && sinalDaEntrada(entrada.descricao, entrada.operacao).salario !== null && !ehCpf(entrada.documento);

/**
 * O dinheiro que só passou de uma conta da pessoa para outra: a saída em uma e a entrada em outra. Basta um lado provar que
 * é dela, se o outro não disser que é de mais alguém. Com um lado só de fora, a sobra erraria pelo valor inteiro. Traz os
 * dois lados, até os que já estão de fora.
 */
export function entreContasProprias(compras: CompraGravada[]): Set<number> {
  const serve = compras.filter((c) => !c.noCredito && (provada(c) ? c.situacao !== 'lancada' : c.situacao === 'nova'));
  const deOutro = (c: CompraGravada, par: CompraGravada) => !provada(c) && c.documento !== null && c.documento !== par.documento;
  const pares = serve.filter((c) => c.tipo === 'gasto').flatMap((saida) => serve.flatMap((entrada) => {
    if (entrada.tipo !== 'receita' || entrada.contaId === saida.contaId || entrada.valor !== saida.valor) return [];
    if (deOutro(saida, entrada) || (deOutro(entrada, saida) && !levado(saida, entrada))) return [];
    const dias = diasEntre(saida.dia, entrada.dia);
    const provas = Number(provada(saida)) + Number(provada(entrada));
    return dias >= 0 && dias <= DIAS_NO_CAMINHO && provas > 0 ? [{ saida: saida.id, entrada: entrada.id, dias, provas }] : [];
  })).sort((a, b) => b.provas - a.provas || a.dias - b.dias);

  const usadas = new Set<number>();
  for (const { saida, entrada } of pares) {
    if (usadas.has(saida) || usadas.has(entrada)) continue;
    usadas.add(saida).add(entrada);
  }
  return usadas;
}

export type Fatura = { meioId: number; competencia: Competencia };
/** Quanto de uma entrada do banco vai para cada fatura. */
export type Destino = Fatura & { valor: Centavos };

/** Quem deve 412,37 manda 412. A diferença não pode ficar para sempre como falta. */
const ARREDONDADO: Centavos = 100;
export const quaseIgual = (a: Centavos, b: Centavos) => Math.abs(a - b) <= ARREDONDADO;

/** Primeiro a fatura do mesmo valor. Senão, da mais antiga para a mais nova, e o que passar fica adiantado em `aberta`. */
export function dividirParte(valor: Centavos, faltas: Destino[], aberta: Fatura | null): Destino[] {
  const igual = faltas.find((f) => quaseIgual(f.valor, valor));
  if (igual) return [igual];
  const destinos: Destino[] = [];
  let resto = valor;
  for (const falta of faltas) {
    if (resto <= 0) break;
    const paga = resto >= falta.valor - ARREDONDADO ? falta.valor : resto;
    destinos.push({ ...falta, valor: paga });
    resto -= paga;
  }
  if (!aberta || resto <= (destinos.length > 0 ? ARREDONDADO : 0)) return destinos;
  const dela = destinos.find((d) => d.meioId === aberta.meioId && d.competencia === aberta.competencia);
  if (dela) dela.valor += resto; else destinos.push({ ...aberta, valor: resto });
  return destinos;
}
