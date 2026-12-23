import { competenciaDoDia, diaNoMes, diasEntre, somarMeses, type Competencia, type Dia } from './datas';

export type Ciclo = { diaFechamento: number; diaVencimento: number };

export type SituacaoDaFatura = 'futura' | 'aberta' | 'fechada' | 'vencida' | 'paga';

/**
 * Uma fatura é identificada pelo mês em que VENCE. Quando o cartão fecha dia 28 e vence
 * dia 5, a fatura que fecha em dezembro é a de janeiro.
 */
const mesesEntreFecharEVencer = (ciclo: Ciclo) => (ciclo.diaVencimento > ciclo.diaFechamento ? 0 : 1);

/**
 * Compras no dia do fechamento já entram na próxima fatura (o "melhor dia de compra").
 * Alguns lançamentos chegam ao banco um dia depois; `ajuste` move a compra de fatura.
 */
export function faturaDaCompra(data: Dia, ciclo: Ciclo, ajuste = 0): Competencia {
  const mes = competenciaDoDia(data);
  const fechaEsteMes = diaNoMes(mes, ciclo.diaFechamento);
  const mesDeFechamento = data < fechaEsteMes ? mes : somarMeses(mes, 1);
  return somarMeses(mesDeFechamento, mesesEntreFecharEVencer(ciclo) + ajuste);
}

export function datasDaFatura(fatura: Competencia, ciclo: Ciclo) {
  const mesDeFechamento = somarMeses(fatura, -mesesEntreFecharEVencer(ciclo));
  return {
    abertura: diaNoMes(somarMeses(mesDeFechamento, -1), ciclo.diaFechamento),
    fechamento: diaNoMes(mesDeFechamento, ciclo.diaFechamento),
    vencimento: diaNoMes(fatura, ciclo.diaVencimento),
  };
}

export function situacaoDaFatura(
  fatura: Competencia,
  ciclo: Ciclo,
  hoje: Dia,
  paga: boolean,
): SituacaoDaFatura {
  if (paga) return 'paga';
  const aberta = faturaDaCompra(hoje, ciclo);
  if (fatura > aberta) return 'futura';
  if (fatura === aberta) return 'aberta';
  return hoje > datasDaFatura(fatura, ciclo).vencimento ? 'vencida' : 'fechada';
}

/** Quanto do ciclo já passou, de 0 a 1. */
export function andamentoDoCiclo(fatura: Competencia, ciclo: Ciclo, hoje: Dia): number {
  const { abertura, fechamento } = datasDaFatura(fatura, ciclo);
  const total = diasEntre(abertura, fechamento);
  return Math.min(1, Math.max(0, diasEntre(abertura, hoje) / total));
}
