import { diasEntre, somarMeses, type Competencia, type Dia } from '@/dominio/datas';
import type { Centavos } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra, situacaoDaFatura, type SituacaoDaFatura } from '@/dominio/fatura';
import { diaDoPagamento, periodoDoDia, periodoDoMes, somarDias, type Periodo, type RegraDePagamento } from '@/dominio/periodo';
import {
  ehCartao, type Cartao, type DescontoEmFolha, type EntradaFixa, type EntradaRecebida, type FinalDoCartao, type MovimentoDoPeriodo,
  type ParteDaFatura, type Repositorio, type TotalDaCategoria,
} from './repositorio';

export type Fatura = {
  cartao: Cartao;
  competencia: Competencia;
  total: Centavos;
  /** O que sobra do total sem a parte de quem mais usa o cartão. */
  meu: Centavos;
  situacao: SituacaoDaFatura;
  /** O dia do salário que paga esta fatura, quando há salário cadastrado. */
  salario: Dia | null;
};

export async function fatura(
  repo: Repositorio, cartao: Cartao, competencia: Competencia, hoje: Dia, regra: RegraDePagamento | null,
): Promise<Fatura> {
  const [total, dosOutros, paga] = await Promise.all([
    repo.totalDaFatura(cartao.id, competencia),
    repo.parteDosOutros(cartao.id, competencia),
    repo.faturaEstaPaga(cartao, competencia),
  ]);
  const { vencimento } = datasDaFatura(competencia, cartao.ciclo);
  return {
    cartao, competencia, total, meu: total - dosOutros,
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

/** Quem foi cadastrado agora não aparece devendo os meses de antes, que já foram acertados fora do app. */
const FOLGA_DO_CADASTRO = 31;

export type Parte = ParteDaFatura & {
  /** Null quando a fatura é de antes do cadastro: não há o que acertar. Negativo é o que a pessoa mandou a mais. */
  falta: Centavos | null;
  fechada: boolean;
};

/** O que cada pessoa gastou nos cartões, fatura por fatura, e quanto falta mandar. */
export async function partes(repo: Repositorio, hoje: Dia): Promise<Parte[]> {
  return (await repo.partesDasFaturas()).map((parte) => {
    const { fechamento, vencimento } = datasDaFatura(parte.competencia, parte.cartao.ciclo);
    const antiga = vencimento < parte.cartao.criadoEm || vencimento < somarDias(parte.pessoaDesde, -FOLGA_DO_CADASTRO);
    return { ...parte, falta: antiga ? null : parte.valor - parte.recebido, fechada: hoje >= fechamento };
  });
}

export type FinaisSemDono = { cartao: Cartao; finais: FinalDoCartao[]; temOutraPessoa: boolean };

/**
 * Cartões com um final que ninguém disse de quem é. Um final só, ou um virtual novo no cartão de quem já respondeu que usa
 * sozinho, não muda conta nenhuma: não há o que perguntar.
 */
export async function finaisSemDono(repo: Repositorio): Promise<FinaisSemDono[]> {
  const cartoes = (await repo.meios()).filter(ehCartao);
  const lidos = await Promise.all(cartoes.map(async (cartao) => ({ cartao, todos: await repo.finaisDoCartao(cartao.id) })));
  return lidos.flatMap(({ cartao, todos }) => {
    const finais = todos.filter((f) => f.donoId === undefined);
    const temOutraPessoa = todos.some((f) => f.donoId);
    const respondeu = finais.length < todos.length;
    return finais.length > 0 && (respondeu ? temOutraPessoa : todos.length > 1) ? [{ cartao, finais, temOutraPessoa }] : [];
  });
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
    dosOutros: movimento.dosOutros,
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
