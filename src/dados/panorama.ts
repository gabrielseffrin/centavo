import { diasEntre, somarMeses, type Competencia, type Dia } from '@/dominio/datas';
import type { Centavos } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra, situacaoDaFatura, type SituacaoDaFatura } from '@/dominio/fatura';
import { diaDoPagamento, periodoDoDia, periodoDoMes, somarDias, type Periodo, type RegraDePagamento } from '@/dominio/periodo';
import {
  ehCartao, type Cartao, type DescontoEmFolha, type EntradaFixa, type EntradaRecebida, type MovimentoDoPeriodo, type Repositorio,
  type TotalDaCategoria,
} from './repositorio';

export type Fatura = {
  cartao: Cartao;
  competencia: Competencia;
  total: Centavos;
  situacao: SituacaoDaFatura;
  /** O dia do salário que paga esta fatura, quando há salário cadastrado. */
  salario: Dia | null;
};

export async function fatura(
  repo: Repositorio, cartao: Cartao, competencia: Competencia, hoje: Dia, regra: RegraDePagamento | null,
): Promise<Fatura> {
  const [total, paga] = await Promise.all([
    repo.totalDaFatura(cartao.id, competencia),
    repo.faturaEstaPaga(cartao, competencia),
  ]);
  const { vencimento } = datasDaFatura(competencia, cartao.ciclo);
  return {
    cartao, competencia, total,
    situacao: situacaoDaFatura(competencia, cartao.ciclo, hoje, paga),
    salario: regra && periodoDoDia(vencimento, regra).inicio,
  };
}

/** Primeiro as faturas que já fecharam e falta pagar, depois a aberta de cada cartão. */
export async function faturasDeAgora(repo: Repositorio, hoje: Dia, regra: RegraDePagamento | null): Promise<Fatura[]> {
  const cartoes = (await repo.meios()).filter(ehCartao);
  const pares = await Promise.all(cartoes.map(async (cartao) => {
    const aberta = faturaDaCompra(hoje, cartao.ciclo);
    const [anterior, atual] = await Promise.all([
      fatura(repo, cartao, somarMeses(aberta, -1), hoje, regra),
      fatura(repo, cartao, aberta, hoje, regra),
    ]);
    const faltaPagar = anterior.total > 0 && anterior.situacao !== 'paga';
    return faltaPagar ? [anterior, atual] : [atual];
  }));
  const faturas = pares.flat();
  const faltaPagar = (f: Fatura) => f.situacao !== 'aberta';
  return [...faturas.filter(faltaPagar), ...faturas.filter((f) => !faltaPagar(f))];
}

const somar = (partes: { total: Centavos }[]) => partes.reduce((soma, { total }) => soma + total, 0);

export type EntradaDoPeriodo = {
  entrada: EntradaFixa;
  mes: Competencia;
  dia: Dia;
  valor: Centavos;
  /** O convênio que já saiu de `valor`. Zero depois de confirmada: aí vale o que caiu de verdade. */
  desconto: Centavos;
  /** Null enquanto é só previsão. */
  lancamentoId: number | null;
};

/** As entradas fixas que caem no período: com o valor real se já confirmadas, senão o previsto. */
export function entradasDoPeriodo(
  entradas: EntradaFixa[], recebidas: EntradaRecebida[], descontos: DescontoEmFolha[], { mes, inicio, fim }: Periodo,
): EntradaDoPeriodo[] {
  return entradas.flatMap((entrada) =>
    [-1, 0, 1, 2].flatMap((distancia): EntradaDoPeriodo[] => {
      const mesDaEntrada = somarMeses(mes, distancia);
      const dia = diaDoPagamento(mesDaEntrada, entrada);
      if (dia < inicio || dia >= fim) return [];
      const recebida = recebidas.find((r) => r.entradaId === entrada.id && r.mes === mesDaEntrada);
      if (recebida) return [{ entrada, mes: mesDaEntrada, dia, valor: recebida.valor, desconto: 0, lancamentoId: recebida.lancamentoId }];
      // O pagamento que já estava valendo no dia do cadastro conta; os anteriores a ele, não. No vale,
      // também não conta a recarga de antes dele, que já está no saldo que a pessoa informou.
      const jaPassou = diaDoPagamento(somarMeses(mesDaEntrada, 1), entrada) <= entrada.criadoEm
        || (!caiNaConta(entrada) && dia <= entrada.meioCriadoEm);
      if (jaPassou) return [];
      const desconto = somar(descontos.filter((d) => d.entradaId === entrada.id && d.mes === mesDaEntrada));
      return [{ entrada, mes: mesDaEntrada, dia, valor: entrada.valor - desconto, desconto, lancamentoId: null }];
    }));
}

export type Resumo = Omit<MovimentoDoPeriodo, 'entraAvulsa'> & {
  regra: RegraDePagamento | null;
  periodo: Periodo;
  entra: Centavos;
  /** Foi para investimentos, menos o que voltou. Negativo quando voltou mais do que foi. */
  guardado: Centavos;
  sobra: Centavos;
  /** Compras que o salário deste período paga antes de cair na conta. */
  noConvenio: Centavos;
  /** Parte do que entra ainda não foi confirmada. */
  temPrevisao: boolean;
  proximos: { mes: Competencia; total: Centavos }[];
};

const PERIODOS_A_FRENTE = 6;

/** A recarga do vale também se repete todo mês, mas não é dinheiro que paga contas. */
export const caiNaConta = (entrada: EntradaFixa) => entrada.meioTipo !== 'vale';

/** A primeira entrada cadastrada, normalmente o salário, define onde cada período começa. */
export const regraDoCiclo = (entradas: EntradaFixa[]): RegraDePagamento | null => entradas.find(caiNaConta) ?? null;

function juntarCategorias(partes: TotalDaCategoria[]): TotalDaCategoria[] {
  const juntas = new Map<number | null, TotalDaCategoria>();
  for (const { id, nome, icone, total } of partes) {
    juntas.set(id, { id, nome, icone, total: total + (juntas.get(id)?.total ?? 0) });
  }
  return [...juntas.values()].sort((a, b) => b.total - a.total);
}

/** `mes` nulo é o período em que estamos hoje. */
export async function resumo(repo: Repositorio, mes: Competencia | null, hoje: Dia): Promise<Resumo> {
  const [todas, recebidas, descontos] = await Promise.all([
    repo.entradasFixas(), repo.entradasRecebidas(), repo.descontosEmFolha(),
  ]);
  const entradas = todas.filter(caiNaConta);
  const regra = regraDoCiclo(entradas);
  const periodo = mes ? periodoDoMes(mes, regra) : periodoDoDia(hoje, regra);
  const [movimento, guardado, saidas] = await Promise.all([
    repo.movimentoDoPeriodo(periodo), repo.guardadoNoPeriodo(periodo), repo.saidasDesde(periodo.fim),
  ]);

  const emFolha = descontos.flatMap((desconto) => {
    const salario = entradas.find((e) => e.id === desconto.entradaId);
    const dia = desconto.descontadaEm ?? (salario && diaDoPagamento(desconto.mes, salario));
    return dia ? [{ ...desconto, dia }] : [];
  });
  const agora = emFolha.filter(({ dia }) => dia >= periodo.inicio && dia < periodo.fim);

  const fixas = entradasDoPeriodo(entradas, recebidas, descontos, periodo);
  const entra = fixas.reduce((soma, e) => soma + e.valor, movimento.entraAvulsa);
  const proximos = new Map<Competencia, Centavos>();
  for (const { dia, total } of [...saidas, ...emFolha.filter((d) => d.dia >= periodo.fim)]) {
    const { mes: destino } = periodoDoDia(dia, regra);
    proximos.set(destino, (proximos.get(destino) ?? 0) + total);
  }
  return {
    regra, periodo,
    sai: movimento.sai,
    noVale: movimento.noVale,
    noConvenio: somar(agora),
    porCategoria: juntarCategorias([...movimento.porCategoria, ...agora]),
    entra, guardado,
    sobra: entra - movimento.sai - guardado,
    temPrevisao: fixas.some((e) => e.lancamentoId === null),
    proximos: [...proximos].sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, PERIODOS_A_FRENTE).map(([m, total]) => ({ mes: m, total })),
  };
}

const DIAS_DE_ANTECEDENCIA = 5;

/** Entradas que já deviam ter caído, ou que podem cair adiantadas nos próximos dias. */
export async function entradasAConfirmar(repo: Repositorio, hoje: Dia): Promise<EntradaDoPeriodo[]> {
  const [entradas, recebidas, descontos] = await Promise.all([
    repo.entradasFixas(), repo.entradasRecebidas(), repo.descontosEmFolha(),
  ]);
  const regra = regraDoCiclo(entradas);
  const atual = periodoDoDia(hoje, regra);
  const seguinte = periodoDoDia(atual.fim, regra);
  // A recarga esquecida continua na lista quando o período vira, porque sem ela o saldo do vale fica errado.
  const anterior = periodoDoDia(somarDias(atual.inicio, -1), regra);
  const recargas = entradas.filter((e) => !caiNaConta(e));
  return [...entradasDoPeriodo(recargas, recebidas, descontos, anterior),
    ...[atual, seguinte].flatMap((periodo) => entradasDoPeriodo(entradas, recebidas, descontos, periodo))]
    .filter((e) => e.lancamentoId === null && diasEntre(hoje, e.dia) <= DIAS_DE_ANTECEDENCIA);
}
