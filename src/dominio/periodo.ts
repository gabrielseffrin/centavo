import { competenciaDoDia, dateDeDia, diaDeDate, diaNoMes, somarMeses, type Competencia, type Dia } from './datas';
import { faturaDaCompra } from './fatura';

export type FimDeSemana = 'antecipa' | 'mantem' | 'adia';
export type RegraDePagamento = { dia: number; fimDeSemana: FimDeSemana };

/** `fim` é exclusivo: já é o primeiro dia do período seguinte. */
export type Periodo = { mes: Competencia; inicio: Dia; fim: Dia };

export function somarDias(dia: Dia, quantidade: number): Dia {
  const data = dateDeDia(dia);
  data.setDate(data.getDate() + quantidade);
  return diaDeDate(data);
}

/** Feriados não entram na conta; quem recebe perto deles ajusta a data ao confirmar. */
export function diaDoPagamento(mes: Competencia, { dia, fimDeSemana }: RegraDePagamento): Dia {
  const previsto = diaNoMes(mes, dia);
  const diaDaSemana = dateDeDia(previsto).getDay();
  const sabado = diaDaSemana === 6;
  if (fimDeSemana === 'mantem' || (!sabado && diaDaSemana !== 0)) return previsto;
  if (fimDeSemana === 'antecipa') return somarDias(previsto, sabado ? -1 : -2);
  return somarDias(previsto, sabado ? 2 : 1);
}

/** Com salário cadastrado, o período vai de um pagamento ao seguinte. Sem ele, é o mês civil. */
export function periodoDoMes(mes: Competencia, regra: RegraDePagamento | null): Periodo {
  const inicioDe = (m: Competencia) => (regra ? diaDoPagamento(m, regra) : `${m}-01`);
  return { mes, inicio: inicioDe(mes), fim: inicioDe(somarMeses(mes, 1)) };
}

export function periodoDoDia(dia: Dia, regra: RegraDePagamento | null): Periodo {
  const mes = competenciaDoDia(dia);
  // O fim de semana pode levar o dia 1º para o mês anterior, ou o dia 31 para o seguinte.
  for (const distancia of [1, 0, -1]) {
    const periodo = periodoDoMes(somarMeses(mes, distancia), regra);
    if (periodo.inicio <= dia) return periodo;
  }
  return periodoDoMes(somarMeses(mes, -2), regra);
}

export function proximoPagamento(hoje: Dia, regra: RegraDePagamento): Dia {
  return periodoDoDia(hoje, regra).fim;
}

/** Um salário confirmado: o mês a que se refere e o dia em que caiu de verdade. */
export type Recebido = { mes: Competencia; data: Dia };

/**
 * O mês do pagamento que desconta uma compra no convênio. A folha fecha como uma fatura; sem saber
 * o dia, vale o primeiro pagamento depois da compra.
 */
export function mesDoDesconto(
  data: Dia, salario: RegraDePagamento, diaFechamento: number | null, ajuste = 0, recebidos: Recebido[] = [],
): Competencia {
  const mes = diaFechamento === null
    ? somarMeses(periodoDoDia(data, salario).mes, 1)
    : faturaDaCompra(data, { diaFechamento, diaVencimento: salario.dia });
  // O salário pode cair adiantado, e o que já está na conta não desconta uma compra feita depois.
  const jaTinhaCaido = recebidos.some((r) => r.mes === mes && r.data <= data);
  return somarMeses(mes, ajuste + (jaTinhaCaido ? 1 : 0));
}
