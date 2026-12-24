import type { Carteira, DoBanco } from '@/dados/panorama';
import { diaCompleto, diaCurto, diasEntre, type Dia } from '@/dominio/datas';
import { formatarReais, type Centavos } from '@/dominio/dinheiro';
import { descreverVencimento, type TipoDeInvestimento, type TipoDeRegistro } from '@/dominio/investimento';
import { semAcento } from '@/dominio/nota/palavras';

export const ICONE_DO_INVESTIMENTO: Record<TipoDeInvestimento, string> = {
  cofrinho: 'wallet-outline',
  cdb: 'trending-up-outline',
};

export const NOME_DO_REGISTRO: Record<TipoDeRegistro, string> = {
  inicial: 'Já estava aplicado',
  aplicacao: 'Aplicação',
  resgate: 'Resgate',
  atualizacao: 'Valor atualizado',
};

export const comMaiuscula = (frase: string) => `${frase.charAt(0).toUpperCase()}${frase.slice(1)}`;

/** Pode cair: o valor líquido desconta imposto, e um resgate antecipado pode render menos. */
export function frasesDeRendimento(valor: Centavos): { curta: string; ateAgora: string } {
  if (valor === 0) return { curta: 'sem rendimento ainda', ateAgora: 'Sem rendimento registrado ainda.' };
  const curta = `${valor > 0 ? 'rendeu' : 'perdeu'} ${formatarReais(Math.abs(valor))}`;
  return { curta, ateAgora: `${comMaiuscula(curta)} até agora.` };
}

export function fraseDaCarteira({ rendeu, semRendimento, imposto }: Pick<Carteira, 'rendeu' | 'semRendimento' | 'imposto'>): string {
  if (rendeu === 0 && semRendimento > 0) return 'O banco não diz quanto rendeu.';
  const { curta, ateAgora } = frasesDeRendimento(rendeu);
  const frase = rendeu !== 0 && imposto > 0 ? `${comMaiuscula(curta)} até agora, já sem ${formatarReais(imposto)} de imposto.` : ateAgora;
  return semRendimento > 0 ? `${frase} Sem contar ${semRendimento} em que o banco não deixa saber.` : frase;
}

// O que vem do banco. A Pluggy cria tipos sem avisar: o que não está aqui cai na classe, e depois em "Outro investimento".
const SUBTIPOS: Record<string, string> = {
  CDB: 'CDB', LCI: 'LCI', LCA: 'LCA', LC: 'LC', LF: 'LF', CRI: 'CRI', CRA: 'CRA',
  DEBENTURES: 'Debênture', CORPORATE_DEBT: 'Debênture', TREASURY: 'Tesouro Direto',
  FIXED_INCOME_FUND: 'Fundo de renda fixa', MULTIMARKET_FUND: 'Fundo multimercado', STOCK_FUND: 'Fundo de ações',
  EXCHANGE_FUND: 'Fundo cambial', REAL_ESTATE_FUND: 'Fundo imobiliário', INVESTMENT_FUND: 'Fundo',
  STOCK: 'Ação', BDR: 'BDR', ETF: 'ETF', STRUCTURED_NOTE: 'COE', RETIREMENT: 'Previdência',
};
const CLASSES: Record<string, string> = {
  FIXED_INCOME: 'Renda fixa', MUTUAL_FUND: 'Fundo', EQUITY: 'Renda variável', ETF: 'ETF', COE: 'COE', SECURITY: 'Previdência',
};

export const tipoDaPosicao = ({ contaId, classe, subtipo }: Pick<DoBanco, 'contaId' | 'classe' | 'subtipo'>): string =>
  (contaId ? 'Reservado na conta' : SUBTIPOS[subtipo ?? ''] ?? CLASSES[classe ?? ''] ?? 'Outro investimento');

export const iconeDaPosicao = ({ contaId }: Pick<DoBanco, 'contaId'>) => (contaId ? ICONE_DO_INVESTIMENTO.cofrinho : ICONE_DO_INVESTIMENTO.cdb);

/** O nome que o banco dá costuma começar pelo tipo: "CDB - ITAU UNIBANCO S.A.". */
const nomeJaDiz = (nome: string, tipo: string) => semAcento(nome).split(/[^A-Z0-9]+/).includes(semAcento(tipo).split(' ')[0]!);

const DIAS_ATE_MOSTRAR_O_DIA = 5;

/** `diaDoBanco` é o da posição mais nova, que já aparece no título. Com `noGrupo`, o nome, o tipo e o vencimento estão ao lado. */
export function detalheDaPosicao(p: DoBanco, { diaDoBanco, hoje, noGrupo = false }: { diaDoBanco: Dia; hoje: Dia; noGrupo?: boolean }): string {
  if (p.valor === 0) return 'O banco não informou o valor em reais';
  const tipo = tipoDaPosicao(p);
  const partes = [
    p.situacao === 'PENDING' && 'em liquidação',
    !noGrupo && !nomeJaDiz(p.nome, tipo) && tipo,
    !noGrupo && p.vencimento && descreverVencimento(p.vencimento, hoje),
    noGrupo && p.vencimento && p.aplicadoEm && `aplicado em ${diaCompleto(p.aplicadoEm)}`,
    p.rendeu !== null ? frasesDeRendimento(p.rendeu).curta : p.liquido !== null && p.aplicado !== null && `de ${formatarReais(p.aplicado)} aplicados`,
    p.liquido === null && 'valor bruto',
    diasEntre(p.dia, diaDoBanco) > DIAS_ATE_MOSTRAR_O_DIA && `valor de ${diaCurto(p.dia)}`,
  ].filter((parte) => typeof parte === 'string');
  // Só a primeira começa com maiúscula, a não ser nas siglas.
  return comMaiuscula(partes.map((parte, i) => (i > 0 && /^[A-Z][a-zà-ú]/.test(parte) ? `${parte.charAt(0).toLowerCase()}${parte.slice(1)}` : parte)).join(', '));
}

export const tituloNoGrupo = (p: DoBanco, hoje: Dia): string =>
  (p.vencimento ? descreverVencimento(p.vencimento, hoje) : p.aplicadoEm ? `Aplicado em ${diaCompleto(p.aplicadoEm)}` : p.nome);

/** Null quando está no total pela regra do app. */
export function porQueEstaFora({ contar, fora, dia, vencimento }: DoBanco): { curto: string; inteiro: string } | null {
  if (contar === false) return { curto: 'Você tirou do total', inteiro: 'Você tirou do total.' };
  if (fora === 'parada') {
    return { curto: `O banco parou de atualizar em ${diaCompleto(dia)}`, inteiro: `O banco parou de atualizar em ${diaCompleto(dia)}. Pode já ter sido resgatada.` };
  }
  if (fora === 'venceu') return { curto: `Venceu em ${diaCompleto(vencimento!)}`, inteiro: `Venceu em ${diaCompleto(vencimento!)}, e o banco ainda a mostra.` };
  if (fora === 'resgatada') return { curto: 'O banco diz que foi resgatada', inteiro: 'O banco diz que foi resgatada, mas ainda informa um valor.' };
  return null;
}
