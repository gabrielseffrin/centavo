import { mesmaNoBanco, vizinhas } from '@/dominio/comprasDoBanco';
import {
  aindaPesam, DIAS_ANTES, DIAS_DEPOIS, DIAS_PARA_COBRAR, faturaPrevista, identidade, mesesSemAparecer, reconhecerPagamentos, saiEm, semResposta, venceEm,
  type ContaConhecida, type Identidade, type Pagamento, type Reconhecida, type Vencimento,
} from '@/dominio/contasFixas';
import { competenciaDoDia, diaNoMes, diasEntre, nomeDoMes, somarMeses, type Competencia, type Dia } from '@/dominio/datas';
import type { Centavos } from '@/dominio/dinheiro';
import { somarDias, type Periodo } from '@/dominio/periodo';
import type { CompraDoBanco, ContaGravada, DadosDoLancamento, GastoAvulso, Ocorrencia, PagamentoDeConta, Repositorio } from './repositorio';

export type Conta = ContaGravada & Identidade;

type Contas = {
  todas: Conta[];
  pagamento: (o: Ocorrencia) => PagamentoDeConta | undefined;
  dispensada: (o: Ocorrencia) => boolean;
  /** Paga ou dispensada. */
  respondida: (o: Ocorrencia) => boolean;
};

const chave = ({ contaId, mes }: Ocorrencia) => `${contaId}/${mes}`;
export const ocorrenciaDe = ({ conta, mes }: Pick<Vencimento, 'conta' | 'mes'>): Ocorrencia => ({ contaId: conta.id, mes });

export async function lerContas(repo: Pick<Repositorio, 'contasFixas' | 'pagamentosDeContas' | 'contasDispensadas'>): Promise<Contas> {
  const [gravadas, pagamentos, dispensadas] = await Promise.all([repo.contasFixas(), repo.pagamentosDeContas(), repo.contasDispensadas()]);
  // A mesma compra pode ter duas versões no banco, a pendente e a final. Basta uma para saber que ele a mostrou.
  const porMes = new Map(pagamentos.map((p) => [chave(p), p]));
  const semTem = new Set(dispensadas.map(chave));
  return {
    todas: gravadas.map((conta) => ({
      ...conta,
      ...identidade(conta.descricao, pagamentos.flatMap(({ contaId, noBanco, documento }) => (contaId === conta.id && noBanco ? [{ descricao: noBanco, documento }] : []))),
    })),
    pagamento: (o) => porMes.get(chave(o)),
    dispensada: (o) => semTem.has(chave(o)),
    respondida: (o) => semTem.has(chave(o)) || porMes.has(chave(o)),
  };
}

export const nomeDaOcorrencia = (descricao: string, mes: Competencia) => `${descricao} de ${nomeDoMes(mes)}`;

/** O que as compras do banco que ninguém viu ainda podem pagar. */
export type PodePagar = {
  /** Uma só, quando ela é certa: ao lançar, a conta do mês fica paga. Senão, as mais prováveis, para a pessoa dizer. */
  contas: Reconhecida<Conta>[];
  /** A pessoa já lançou à mão o pagamento deste mês, e o banco pode estar mostrando o mesmo. */
  jaPagas: PagamentoDeConta[];
};
const QUANTAS_OFERECER = 2;

/** O que foi pago à mão ainda pode aparecer no banco. O que foi em dinheiro, não. */
const jaVisto = (p: PagamentoDeConta) => p.noBanco !== null || p.emDinheiro === 1;

/** `encerrado` diz qual pagamento já não deixa outro gasto ser o daquele mês. */
function oQuePagam<G extends Pagamento>(contas: Contas, gastos: G[], hoje: Dia, encerrado: (p: PagamentoDeConta) => boolean): Map<G, PodePagar> {
  const respondido = (o: Ocorrencia) => { const p = contas.pagamento(o); return !!p && encerrado(p); };
  const vencimentos = contas.todas.flatMap((c) => semResposta(c, respondido, somarDias(hoje, DIAS_ANTES)));
  return new Map([...reconhecerPagamentos(gastos, vencimentos)].map(([gasto, podem]) => {
    const jaPagas = podem.flatMap((r) => contas.pagamento(ocorrenciaDe(r)) ?? []);
    return [gasto, { contas: podem.filter((r) => !contas.pagamento(ocorrenciaDe(r))).slice(0, QUANTAS_OFERECER), jaPagas }];
  }));
}

/** À vista, do dono do app e com o valor em reais. A conta de luz também vem como "fatura". */
const podePagar = (c: CompraDoBanco) =>
  c.situacao === 'nova' && c.tipo === 'gasto' && c.parcelas === 1 && !c.donoDoFinal && (c.motivo === null || c.motivo === 'talvez-fatura');

/** O que cada compra do banco pode pagar, pelo código dela. */
export function pagasPeloBanco(contas: Contas, compras: CompraDoBanco[], hoje: Dia): Map<number, PodePagar> {
  if (contas.todas.length === 0) return new Map();
  const pertoDe = vizinhas(compras);
  const gastos = compras.filter(podePagar).map((c) => ({ ...c, emDuvida: c.motivo !== null || mesmaNoBanco(c, pertoDe(c)) !== null }));
  return new Map([...oQuePagam(contas, gastos, hoje, jaVisto)].map(([c, podem]) => [c.id, podem]));
}

export type ContaDoMes = {
  conta: Conta;
  mes: Competencia;
  dia: Dia;
  /** Vencimentos seguidos sem aparecer, do mais novo ao mais antigo. */
  semAparecer: Competencia[];
  /** `esquecida`: dois vencimentos seguidos sem aparecer. `chegou`: o banco mostra algo parecido, ainda por conferir. */
  situacao: 'a-vencer' | 'vencida' | 'esquecida' | 'chegou' | 'dispensada';
  /** Se sai do dinheiro deste período. A que não veio no cartão já é da próxima fatura, e está aqui só para a pessoa responder. */
  soma: boolean;
};
export type ContasAPagar = { itens: ContaDoMes[]; total: Centavos };

const MESES_ATE_PERGUNTAR = 2;

/** As contas fixas que ainda vão sair do dinheiro deste período. As dispensadas aparecem, para dar para voltar atrás, e não somam. */
export async function contasAPagar(repo: Repositorio, { inicio, fim }: Pick<Periodo, 'inicio' | 'fim'>, hoje: Dia): Promise<ContasAPagar> {
  if (fim <= hoje) return { itens: [], total: 0 };
  const [contas, novas] = await Promise.all([lerContas(repo), repo.gastosDoBancoEmAberto()]);
  const chegaram = new Set([...pagasPeloBanco(contas, novas, hoje).values()].flatMap((p) => p.contas).map((r) => chave(ocorrenciaDe(r))));

  function situacaoDe(v: Vencimento<Conta>, semAparecer: Competencia[]): ContaDoMes['situacao'] {
    if (contas.dispensada(ocorrenciaDe(v))) return 'dispensada';
    if (chegaram.has(chave(ocorrenciaDe(v)))) return 'chegou';
    if (diasEntre(v.dia, hoje) <= (v.conta.ciclo ? DIAS_PARA_COBRAR : 0)) return 'a-vencer';
    return semAparecer.length >= MESES_ATE_PERGUNTAR ? 'esquecida' : 'vencida';
  }
  const itens = contas.todas.flatMap((c) => aindaPesam(c, (o) => !!contas.pagamento(o), hoje, somarDias(fim, -1))).flatMap((v): ContaDoMes[] => {
    const sai = saiEm(v, hoje);
    const semAparecer = mesesSemAparecer(v.conta, contas.respondida, hoje);
    const situacao = situacaoDe(v, semAparecer);
    const noPeriodo = sai >= inicio && sai < fim;
    // Quase sempre se olha o período de hoje: sem isto, a assinatura que parou de vir nunca pediria resposta, nem daria para desfazer.
    const passou = precisaDeResposta(situacao) || (situacao === 'dispensada' && v.dia < hoje);
    return noPeriodo || (inicio <= hoje && passou) ? [{ ...v, semAparecer, situacao, soma: noPeriodo && situacao !== 'dispensada' }] : [];
  }).sort((a, b) => (a.dia < b.dia ? -1 : 1));
  return { itens, total: itens.reduce((total, { conta, soma }) => total + (soma ? conta.valor : 0), 0) };
}

/** O que não pode passar batido. A cobrança no cartão continua por vir uns dias depois da data, mas já não é a próxima. */
export const proximoVencimento = (itens: ContaDoMes[], hoje: Dia): ContaDoMes | undefined =>
  itens.find((i) => i.situacao === 'a-vencer' && i.soma && i.dia >= hoje);

export const precisaDeResposta = (situacao: ContaDoMes['situacao']) => situacao === 'vencida' || situacao === 'esquecida';

/** Quanto ainda deve entrar nesta fatura até ela fechar. */
export async function previstoNaFatura(repo: Repositorio, meioId: number, fatura: Competencia, fechamento: Dia, hoje: Dia): Promise<Centavos> {
  const contas = await lerContas(repo);
  return contas.todas.filter((c) => c.meioId === meioId).flatMap((c) => aindaPesam(c, contas.respondida, hoje, fechamento))
    .filter((v) => faturaPrevista(v, hoje) === fatura).reduce((soma, { conta }) => soma + conta.valor, 0);
}

/** As contas fixas que ainda vencem neste mês, pela categoria. No crédito, vale o dia da cobrança, como nas compras. */
export async function contasFixasPorVir(repo: Repositorio, hoje: Dia): Promise<{ categoriaId: number | null; valor: Centavos }[]> {
  const contas = await lerContas(repo);
  const mes = competenciaDoDia(hoje);
  return contas.todas.flatMap((c) => aindaPesam(c, contas.respondida, hoje, diaNoMes(mes, 31)))
    .filter((v) => competenciaDoDia(v.dia) === mes).map(({ conta }) => ({ categoriaId: conta.categoriaId, valor: conta.valor }));
}

/** Até onde procurar um gasto já lançado que pague a conta. */
const DIAS_PARA_TRAS = 60;

/** Um gasto já lançado que pode ser o pagamento da conta, e de que mês. */
export type JaLancado = { gasto: GastoAvulso; mes: Competencia };

/** Do mais provável ao menos. `soDe` procura o pagamento de um mês que a pessoa diz que já pagou. */
export async function jaLancadosQuePagam(repo: Repositorio, conta: ContaConhecida, hoje: Dia, soDe?: Competencia): Promise<JaLancado[]> {
  const gastos = await repo.gastosSemConta(somarDias(hoje, -DIAS_PARA_TRAS));
  const procurar = (comoAparece: ContaConhecida) => gastos.flatMap((gasto) => {
    const meses = soDe ? [soDe] : [-1, 0, 1].map((n) => somarMeses(competenciaDoDia(gasto.dia), n));
    const [pode] = reconhecerPagamentos([gasto], meses.map((mes) => ({ conta: comoAparece, mes, dia: venceEm(conta, mes) }))).get(gasto) ?? [];
    return pode ? [{ gasto, mes: pode.mes, certa: pode.certa, diferenca: Math.abs(gasto.valor - conta.valor) }] : [];
  }).sort((a, b) => Number(b.certa) - Number(a.certa) || a.diferenca - b.diferenca);
  const achados = procurar(conta);
  // Quem cobra pode ter mudado de nome no banco. Se ela diz que pagou, valem também o valor e o dia parecidos.
  return soDe && achados.length === 0 ? procurar({ ...conta, ...identidade(conta.descricao, []) }) : achados;
}

/**
 * A conta em aberto que um gasto digitado à mão parece pagar. Ele pode ser lançado antes do dia. `repete` é a pessoa dizendo
 * que ele é de todo mês: se nada serve, vale também o mês de antes do cadastro, para não criar a mesma conta duas vezes.
 */
export async function contaDoGasto(repo: Repositorio, gasto: Pagamento, hoje: Dia, repete = false): Promise<Reconhecida<Conta> | null> {
  const contas = await lerContas(repo);
  const procurar = (todas: Conta[]) => oQuePagam({ ...contas, todas }, [gasto], gasto.dia > hoje ? gasto.dia : hoje, () => true).get(gasto)?.contas[0] ?? null;
  const desde = somarDias(gasto.dia, -DIAS_DEPOIS);
  return procurar(contas.todas) ?? (repete ? procurar(contas.todas.map((c) => (c.criadaEm > desde ? { ...c, criadaEm: desde } : c))) : null);
}

/** O lançamento que paga a conta leva o nome e a categoria dela. */
export const comoPagamentoDe = <D extends DadosDoLancamento>(dados: D, { conta, mes }: Pick<Vencimento<Conta>, 'conta' | 'mes'>): D =>
  ({ ...dados, descricao: conta.descricao, categoriaId: conta.categoriaId ?? dados.categoriaId, contaFixa: ocorrenciaDe({ conta, mes }) });
