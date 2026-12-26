import { competenciaDoDia, diaNoMes, diasEntre, somarMeses, type Competencia, type Dia } from './datas';
import type { Centavos } from './dinheiro';
import { datasDaFatura, faturaDaCompra, type Ciclo } from './fatura';
import { chaveDeQuemCobra } from './textosDoBanco';

/** Aluguel, internet, assinatura: o que se paga todo mês. */
export type ContaFixa = {
  id: number;
  descricao: string;
  /** O último valor pago ou, antes do primeiro pagamento, o que a pessoa informou. */
  valor: Centavos;
  dia: number;
  /** Null fora do crédito. */
  ciclo: Ciclo | null;
  criadaEm: Dia;
  encerradaEm: Dia | null;
};
/** Um vencimento que ainda não teve resposta. */
export type Vencimento<C extends ContaFixa = ContaFixa> = { conta: C; mes: Competencia; dia: Dia };
/** Se o mês já foi pago ou dispensado. */
type Respondido = (ocorrencia: { contaId: number; mes: Competencia }) => boolean;

export const venceEm = (conta: ContaFixa, mes: Competencia) => diaNoMes(mes, conta.dia);

/** Os vencimentos sem resposta, do cadastro até `ate`. */
export function semResposta<C extends ContaFixa>(conta: C, respondido: Respondido, ate: Dia): Vencimento<C>[] {
  const faltam: Vencimento<C>[] = [];
  if (conta.encerradaEm) return faltam;
  for (let mes = competenciaDoDia(conta.criadaEm); mes <= competenciaDoDia(ate); mes = somarMeses(mes, 1)) {
    const dia = venceEm(conta, mes);
    if (dia >= conta.criadaEm && dia <= ate && !respondido({ contaId: conta.id, mes })) faltam.push({ conta, mes, dia });
  }
  return faltam;
}

/**
 * Os que ainda pesam na sobra. O que passou sem resposta vale até vencer o do mês seguinte: nunca há mais de um atrasado
 * por conta, e uma conta esquecida não vira uma dívida que só cresce.
 */
export const aindaPesam = <C extends ContaFixa>(conta: C, respondido: Respondido, hoje: Dia, ate: Dia): Vencimento<C>[] =>
  semResposta(conta, respondido, ate).filter(({ mes }) => venceEm(conta, somarMeses(mes, 1)) > hoje);

/** O primeiro vencimento de hoje em diante que ainda falta pagar. */
export function proximoVencimento(conta: ContaFixa, respondido: Respondido, hoje: Dia): Dia {
  // A conta lançada com data futura só começa nela.
  const desde = conta.criadaEm > hoje ? conta.criadaEm : hoje;
  let mes = competenciaDoDia(desde);
  while (venceEm(conta, mes) < desde || respondido({ contaId: conta.id, mes })) mes = somarMeses(mes, 1);
  return venceEm(conta, mes);
}

/** Os meses seguidos em que a conta não aparece, do último vencimento para trás. */
export function mesesSemAparecer(conta: ContaFixa, respondido: Respondido, hoje: Dia): Competencia[] {
  const meses: Competencia[] = [];
  let mes = competenciaDoDia(hoje);
  if (venceEm(conta, mes) >= hoje) mes = somarMeses(mes, -1);
  for (; venceEm(conta, mes) >= conta.criadaEm && !respondido({ contaId: conta.id, mes }); mes = somarMeses(mes, -1)) meses.push(mes);
  return meses;
}

/** A loja pode levar alguns dias para cobrar. Depois disso, a cobrança que não veio já é da fatura aberta. */
export const DIAS_PARA_COBRAR = 5;

/** Em que fatura a cobrança deve vir. Null fora do crédito. */
export const faturaPrevista = ({ conta: { ciclo }, dia }: Vencimento, hoje: Dia): Competencia | null =>
  ciclo && faturaDaCompra(diasEntre(dia, hoje) > DIAS_PARA_COBRAR ? hoje : dia, ciclo);

/** O dia em que o dinheiro sai da conta: no crédito, o do vencimento da fatura. */
export function saiEm(vencimento: Vencimento, hoje: Dia): Dia {
  const { conta: { ciclo }, dia } = vencimento;
  const sai = ciclo ? datasDaFatura(faturaPrevista(vencimento, hoje)!, ciclo).vencimento : dia;
  return sai < hoje ? hoje : sai;
}

/** Como a conta já apareceu no banco. */
export type Identidade = {
  chaves: Set<string>;
  documentos: Set<string>;
  /** Textos que servem para qualquer um, como "PIX ENVIADO". */
  genericos: Set<string>;
};
export type Pagamento = {
  descricao: string; documento: string | null; valor: Centavos; dia: Dia; noCredito: boolean;
  /** Pode não ser um gasto, ou ser a versão antiga de outro. Só fica com o mês que ninguém mais quis. */
  emDuvida?: boolean;
};
export type ContaConhecida = ContaFixa & Identidade;

const semNumeros = (texto: string) => texto.toUpperCase().replace(/[^\p{L}]+/gu, ' ').trim();

/** O que os pagamentos já ligados ensinam. O nome que a pessoa deu à conta também vale. */
export function identidade(descricao: string, pagamentos: Pick<Pagamento, 'descricao' | 'documento'>[]): Identidade {
  const chaves = pagamentos.map((p) => chaveDeQuemCobra(p.descricao));
  const presentes = <T,>(itens: (T | null)[]) => new Set(itens.filter((i): i is T => i !== null));
  return {
    chaves: presentes([chaveDeQuemCobra(descricao), ...chaves]),
    documentos: presentes(pagamentos.map((p) => p.documento)),
    genericos: new Set(pagamentos.filter((_, i) => chaves[i] === null).map((p) => semNumeros(p.descricao))),
  };
}

/** A conta pode ser paga antes do dia, ou muito atrasada. */
export const DIAS_ANTES = 20;
export const DIAS_DEPOIS = 28;
/** Mais longe do vencimento do que isto, só a pessoa sabe de que mês é. */
const DIAS_DO_MES_CERTO = 10;
const DIAS_PARECIDOS = 5;
/** Reajuste, multa e câmbio. */
const FOLGA = 0.1;
export const valorPerto = (valor: Centavos, conta: ContaFixa) => Math.abs(valor - conta.valor) <= conta.valor * FOLGA;

/** `chave` é a do texto do gasto: limpar o texto é o que mais pesa, e cada gasto é comparado com todas as contas. */
function comparar(gasto: Pagamento, chave: string | null, conta: ContaConhecida, dias: number): 'certa' | 'talvez' | null {
  const vezes = gasto.valor / conta.valor;
  const perto = valorPerto(gasto.valor, conta);
  const mesmaChave = chave !== null && conta.chaves.has(chave);
  const mesmoDocumento = gasto.documento !== null && conta.documentos.has(gasto.documento);
  // O banco corta os nomes: com outro documento, "MARIA D" é outra Maria.
  const outroDocumento = gasto.documento !== null && conta.documentos.size > 0 && !mesmoDocumento;
  // A luz muda todo mês, mas o dobro exato são dois meses juntos. No cartão, a mesma loja também vende outras coisas.
  const valorServe = mesmaChave ? (gasto.noCredito ? perto : vezes > 0.5 && vezes < 2)
    : chave === null && (mesmoDocumento ? perto : conta.genericos.has(semNumeros(gasto.descricao)) && gasto.valor === conta.valor);
  if (valorServe && !outroDocumento && Math.abs(dias) <= DIAS_DO_MES_CERTO && gasto.noCredito === (conta.ciclo !== null)) return 'certa';
  // Dois meses juntos, ou um reajuste grande. Bem mais longe que isso, é outra compra no mesmo lugar.
  if ((mesmaChave || mesmoDocumento) && vezes >= 1 / 3 && vezes <= 3) return 'talvez';
  // Quem nunca foi paga pelo banco ainda não tem nome lá. Depois disso, só um nome cortado, ou nenhum, deixa dúvida.
  const jaVista = conta.genericos.size + conta.documentos.size > 0 || conta.chaves.size > 1;
  const nomeCortado = chave !== null && [...conta.chaves].some((c) => c.startsWith(chave) || chave.startsWith(c));
  return (chave === null || !jaVista || nomeCortado) && perto && Math.abs(dias) <= DIAS_PARECIDOS ? 'talvez' : null;
}

export type Reconhecida<C extends ContaConhecida = ContaConhecida> = Vencimento<C> & { certa: boolean };

/** De quais vencimentos cada gasto pode ser o pagamento, o mais provável primeiro. Um vencimento tem um pagamento certo só. */
export function reconhecerPagamentos<G extends Pagamento, C extends ContaConhecida>(gastos: G[], vencimentos: Vencimento<C>[]): Map<G, Reconhecida<C>[]> {
  const pares = gastos.flatMap((gasto) => {
    const perto = vencimentos.map((vencimento) => ({ vencimento, dias: diasEntre(vencimento.dia, gasto.dia) })).filter(({ dias }) => dias >= -DIAS_ANTES && dias <= DIAS_DEPOIS);
    const chave = perto.length > 0 ? chaveDeQuemCobra(gasto.descricao) : null;
    return perto.flatMap(({ vencimento, dias }) => {
      const serve = comparar(gasto, chave, vencimento.conta, dias);
      return serve ? [{ gasto, vencimento, certa: serve === 'certa', longe: Math.abs(dias), diferenca: Math.abs(gasto.valor - vencimento.conta.valor) }] : [];
    });
    // O valor exato vale mais que o dia. Fora isso, quem decide é o dia: a luz de um mês nunca é igual à do outro.
  }).sort((a, b) => Number(a.gasto.emDuvida ?? false) - Number(b.gasto.emDuvida ?? false) || Number(b.certa) - Number(a.certa)
    || Number(a.diferenca > 0) - Number(b.diferenca > 0) || a.longe - b.longe || a.diferenca - b.diferenca);
  const [resposta, tomados] = [new Map<G, Reconhecida<C>[]>(), new Set<Vencimento<C>>()];
  for (const { gasto, vencimento, certa } of pares) {
    const dele = resposta.get(gasto) ?? [];
    if (dele[0]?.certa || tomados.has(vencimento) || dele.some((r) => r.conta === vencimento.conta)) continue;
    if (certa) tomados.add(vencimento);
    resposta.set(gasto, [...dele, { ...vencimento, certa }]);
  }
  return resposta;
}
