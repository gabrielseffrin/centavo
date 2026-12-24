import { diasEntre, type Dia } from './datas';
import type { Centavos } from './dinheiro';

/** Uma aplicação, ou o saldo reservado de uma conta, como o banco a mostra hoje. */
export type PosicaoLida = {
  id: string;
  /** Só no saldo reservado. */
  contaId: string | null;
  classe: string | null;
  subtipo: string | null;
  situacao: string | null;
  nome: string;
  liquido: Centavos | null;
  bruto: Centavos | null;
  aplicado: Centavos | null;
  aplicadoEm: Dia | null;
  vencimento: Dia | null;
  /** O dia a que o valor se refere, se o banco disse. */
  dia: Dia | null;
  /** O banco diz que foi resgatada, e não sobrou valor. */
  encerrada: boolean;
};
export type PosicaoDoBanco = Omit<PosicaoLida, 'dia' | 'encerrada'> & { conexaoId: number; dia: Dia; contar: boolean | null };

export type MotivoDeFicarFora = 'resgatada' | 'venceu' | 'parada';

type Origem = Pick<PosicaoLida, 'contaId' | 'classe' | 'subtipo'>;
/** No Open Finance, a renda fixa vem de três consultas, e uma pode parar sem as outras: a do banco, a de crédito e a do Tesouro. */
const CONSULTAS: Record<string, string> = { TREASURY: 'tesouro', CRI: 'credito', CRA: 'credito', DEBENTURES: 'credito', CORPORATE_DEBT: 'credito' };
const consulta = ({ contaId, classe, subtipo }: Origem) =>
  (contaId ? 'reserva' : classe === 'FIXED_INCOME' ? CONSULTAS[subtipo ?? ''] ?? 'renda-fixa' : classe);
/** Só o que vem junto serve para dizer que uma aplicação parou sozinha. */
const veioJunto = (a: Origem) => (b: Origem) => consulta(a) === consulta(b);

const maisNovo = (dias: Dia[]): Dia | null => dias.reduce<Dia | null>((maior, dia) => (maior && maior >= dia ? maior : dia), null);

/**
 * Sem data, ou com uma no futuro, vale a da mais nova entre as que vieram junto: qualquer outra faria as vizinhas
 * parecerem paradas. Sem vizinhas, vale a mais nova do banco. A que já acabou não conta, porque a data dela parou.
 * `dadosDe` é o dia dos dados da Pluggy, e `investimentosDe`, o da última leitura deles sem erro.
 */
export function diaDoValor(p: PosicaoLida, lista: PosicaoLida[], investimentosDe: Dia | null, dadosDe: Dia): Dia {
  const serve = (dia: Dia | null): dia is Dia => dia !== null && dia <= dadosDe;
  const diasDe = (outras: PosicaoLida[]) => outras.filter((o) => !o.encerrada && o.situacao !== 'TOTAL_WITHDRAWAL').map((o) => o.dia).filter(serve);
  return serve(p.dia) ? p.dia : maisNovo(diasDe(lista.filter(veioJunto(p)))) ?? maisNovo([...diasDe(lista), investimentosDe ?? dadosDe])!;
}

/** O Itaú deixa de atualizar alguns CDBs já resgatados, e continua mandando os outros em dia. */
const DIAS_ATRAS_DAS_OUTRAS = 10;
/** Sem outras da mesma consulta para comparar, e nos fundos, que podem ter cota mensal. */
const DIAS_SEM_ATUALIZAR = 45;

export const valorDaPosicao = ({ liquido, bruto }: PosicaoDoBanco): Centavos => liquido ?? bruto ?? 0;

/**
 * Null: entra no total, se a pessoa não disse outra coisa. `investimentosDe` fica para trás quando alguma aplicação falha
 * sempre, mesmo que as outras cheguem em dia: por isso vale também a data das que vieram junto.
 */
export function porQueFicaFora(p: PosicaoDoBanco, doBanco: PosicaoDoBanco[], investimentosDe: Dia | null): MotivoDeFicarFora | null {
  if (p.situacao === 'TOTAL_WITHDRAWAL') return 'resgatada';
  const outras = doBanco.filter((o) => o.situacao !== 'TOTAL_WITHDRAWAL' && (o.contaId === null) === (p.contaId === null));
  const juntas = maisNovo(outras.filter(veioJunto(p)).map((o) => o.dia)) ?? p.dia;
  if (p.vencimento && p.vencimento < maisNovo([juntas, investimentosDe ?? juntas])!) return 'venceu';
  if (p.classe === 'FIXED_INCOME' && diasEntre(p.dia, juntas) > DIAS_ATRAS_DAS_OUTRAS) return 'parada';
  const todas = maisNovo([p.dia, investimentosDe ?? p.dia, ...outras.map((o) => o.dia)])!;
  return diasEntre(p.dia, todas) > DIAS_SEM_ATUALIZAR ? 'parada' : null;
}

/** Null quando não dá para saber: o banco não disse o aplicado, ou vale menos que ele, o que quase sempre é um resgate parcial. */
export const rendimentoDaPosicao = ({ liquido, aplicado }: PosicaoDoBanco): Centavos | null =>
  (liquido !== null && aplicado !== null && liquido >= aplicado ? liquido - aplicado : null);

/** O que sairia de imposto resgatando hoje. */
export const impostoDaPosicao = ({ liquido, bruto }: PosicaoDoBanco): Centavos =>
  (liquido !== null && bruto !== null ? Math.max(0, bruto - liquido) : 0);

/** A partir de tantas com o mesmo nome no mesmo banco, viram uma linha só. O cofrinho de alguns bancos é um CDB por depósito. */
const JUNTAR_A_PARTIR_DE = 4;

/** Só para mostrar: cada aplicação continua sendo uma. Primeiro a linha de maior valor e, dentro dela, a que vence antes. */
export function juntarIguais<T extends { nome: string; valor: Centavos; vencimento: Dia | null }>(posicoes: T[]): T[][] {
  const porNome = new Map<string, T[]>();
  for (const p of posicoes) porNome.set(p.nome, [...(porNome.get(p.nome) ?? []), p]);
  const soma = (linha: T[]) => linha.reduce((total, p) => total + p.valor, 0);
  // Sem vencimento, por último.
  const porVencimento = (a: T, b: T) => (a.vencimento ?? '9999').localeCompare(b.vencimento ?? '9999');
  return [...porNome.values()].flatMap((iguais) => (iguais.length < JUNTAR_A_PARTIR_DE ? iguais.map((p) => [p]) : [iguais.sort(porVencimento)]))
    .sort((a, b) => soma(b) - soma(a));
}
