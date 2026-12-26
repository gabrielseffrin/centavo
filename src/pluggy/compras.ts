import { comoPagamentoDe, lerContas, nomeDaOcorrencia, pagasPeloBanco, type Conta } from '@/dados/contas';
import { emAberto, entrouNaConta, lerCandidatos, type Candidato } from '@/dados/entradas';
import type { CompraDoBanco, DadosDoLancamento, Pessoa, Repositorio } from '@/dados/repositorio';
import { chaveDoNome, mesmaNoBanco, nomeDaLoja, parecidos, vizinhas, type FaltaConferir, type Lancado } from '@/dominio/comprasDoBanco';
import type { Reconhecida } from '@/dominio/contasFixas';
import { diasEntre, hoje } from '@/dominio/datas';
import { comprasDevolvidas } from '@/dominio/devolucoes';
import { formatarReais } from '@/dominio/dinheiro';
import { entreContasProprias, FOLGA_DO_SALARIO, podeSerSalario } from '@/dominio/entradas';
import { somarDias } from '@/dominio/periodo';
import { categoriaDoRamo } from '@/dominio/ramo';
import { chaveDeQuemCobra, ehEstorno, nomeDaEntrada, quemPagou, sinalDaEntrada } from '@/dominio/textosDoBanco';
import type { AConferir } from '@/nota/preencher';

export type CompraParaLancar = CompraDoBanco & {
  dados: DadosDoLancamento;
  /** O nome e a categoria que ela teria se não fosse o pagamento de uma conta fixa. */
  semConta: Pick<DadosDoLancamento, 'descricao' | 'categoriaId'>;
  /** De quem é, pelo lançamento ou pelo que o app sugere: null é o dono do app. */
  donoId: number | null;
  donoNome: string | null;
  /** De quem ela seria se fosse lançada agora, sem ninguém escolher. */
  sugerido: Pessoa | null;
  /** Null se o banco não deixou dúvida e nada do que já foi lançado se parece com ela. */
  duvida: string | null;
  parecidos: Lancado[];
  /** O salário previsto, ou a parte de alguém no cartão. */
  candidatos: Candidato[];
  /** A conta fixa que ela paga ao ser lançada. */
  paga: Reconhecida<Conta> | null;
  /** As contas fixas que ela pode pagar, para a pessoa dizer. */
  contas: Reconhecida<Conta>[];
  parteDeNome: string | null;
};

const DUVIDAS: Record<FaltaConferir, string> = {
  moeda: 'O banco só mandou o valor em outra moeda.',
  parcelas: 'O banco deixou dúvida sobre as parcelas. Confira também o valor e o dia.',
  dia: 'O banco não disse o dia da compra.',
  pagamento: 'Tem o mesmo valor de um pagamento da fatura. Se for ele, deixe de fora.',
  'talvez-fatura': 'Pode ser o pagamento da fatura de um cartão. Se o cartão já está no Centavo, deixe de fora.',
  'talvez-guardado': 'Pode ser dinheiro que você guardou. Se for, deixe de fora.',
  propria: 'Veio de outra conta sua. Se é o seu salário, toque em Conferir. Se só mudou de lugar, deixe de fora.',
  emprestimo: 'Parece empréstimo, que você ainda vai pagar. Para não contar como ganho, deixe de fora.',
};
/** As mesmas dúvidas, no dinheiro que entrou. */
const DUVIDAS_DA_ENTRADA: Partial<typeof DUVIDAS> = {
  'talvez-fatura': 'Pode ser o pagamento de uma fatura que voltou para a conta. Se for, deixe de fora.',
  'talvez-guardado': 'Pode ser dinheiro seu voltando de um investimento. Se for, deixe de fora.',
};

/** O nome no banco, já limpo. O dinheiro que entrou vem com outros títulos na frente. */
export const nomeNoBanco = (c: CompraDoBanco) => (entrouNaConta(c) ? nomeDaEntrada : nomeDaLoja)(c.descricao);

function categoriaDaEntrada({ descricao, operacao }: CompraDoBanco): string {
  if (sinalDaEntrada(descricao, operacao).salario) return 'Salário';
  return ehEstorno(descricao) ? 'Estorno' : 'Outras receitas';
}

function duvidaDosCandidatos(candidatos: Candidato[]): string {
  const [um, ...outros] = candidatos;
  if (outros.length > 0) return 'Pode ser um destes. Se for, toque em É este.';
  return um!.tipo === 'salario' ? `Pode ser ${um!.entrada.descricao}, que o app já espera. Se for, toque em É este.`
    : `Pode ser a parte de ${um!.nome} no cartão. Se for, toque em É este.`;
}

function duvidaDaMesma(compra: CompraDoBanco, { outra, versao }: { outra: CompraDoBanco; versao: boolean }, meio = 'outro cartão'): string {
  const outroFinal = compra.final && outra.final && compra.final !== outra.final && outra.meioId === compra.meioId;
  const cartoes = outroFinal ? ` Uma é do cartão final ${compra.final} e a outra, do ${outra.final}.` : '';
  return `${semCartoes({ outra, versao }, meio)}${cartoes}`;
}

function semCartoes({ outra, versao }: { outra: CompraDoBanco; versao: boolean }, meio: string): string {
  if (versao && outra.lancamentoId) return 'Pode ser uma que você já lançou, com o valor final.';
  const quem = outra.situacao === 'fora' ? 'você deixou de fora' : outra.situacao === 'lancada' && !outra.lancamentoId ? 'você apagou' : 'o banco também mostrou';
  const como = !versao ? `em ${meio}` : outra.motivo === 'moeda' ? 'em outra moeda' : `por ${formatarReais(outra.valor)}`;
  return `Parece a mesma que ${quem} ${como}. Se for, deixe de fora.`;
}

/** Limpar um nome custa caro no celular, e as lojas se repetem. */
function umaVezPorNome<T>(calcular: (nome: string) => T): (nome: string) => T {
  const prontos = new Map<string, T>();
  return (nome) => {
    if (!prontos.has(nome)) prontos.set(nome, calcular(nome));
    return prontos.get(nome)!;
  };
}

/** As compras do banco, com o que o app sugere para cada uma. Nada aqui é gravado. */
export async function comprasParaLancar(repo: Repositorio): Promise<CompraParaLancar[]> {
  const [compras, nomes, categorias, meios, pessoas, categoriasDadas] = await Promise.all(
    [repo.comprasDoBanco(), repo.nomesDados(), repo.categorias(), repo.meios(), repo.nomesDasPessoas(), repo.categoriasDoQueVeioDoBanco()]);
  const devolucoes = comprasDevolvidas(compras);
  const [chave, loja, entrada] = [umaVezPorNome(chaveDoNome), umaVezPorNome(nomeDaLoja), umaVezPorNome(nomeDaEntrada)];
  const diz = umaVezPorNome((descricao) => chaveDeQuemCobra(descricao) !== null);
  /** "PIX RECEBIDO" e "PAG BOLETO" podem ser de qualquer um: o nome que a pessoa deu ao de ontem não serve para o de hoje. */
  function comoSeChama(tipo: string, noCartao: boolean, descricao: string): string | null {
    if (noCartao || (tipo === 'gasto' && diz(descricao))) return `${tipo} ${chave(descricao)}`;
    return tipo === 'gasto' || quemPagou(descricao) === '' ? null : `entrada ${chaveDoNome(entrada(descricao))}`;
  }
  const conhecidas = new Map(nomes.filter((n) => !n.daConta).reverse().map((n) => [comoSeChama(n.tipo, n.noCartao === 1, n.doBanco), n]));
  conhecidas.delete(null);
  /** Para o estorno, só a categoria interessa, e a da conta fixa também serve. */
  const categoriaDaLoja = new Map([...nomes].reverse().filter((n) => n.tipo === 'gasto' && n.categoriaId !== null).map((n) => [comoSeChama(n.tipo, n.noCartao === 1, n.doBanco), n.categoriaId]));
  const idDe = (tipo: string, nome: string | null) => categorias.find((c) => c.tipo === tipo && c.nome === nome)?.id ?? null;
  const pertoDe = vizinhas(compras);
  const primeiro = compras.filter((c) => c.situacao === 'nova').at(-1)?.dia;
  const [livres, candidatos, fixas] = await Promise.all([primeiro ? repo.lancamentosLivres(somarDias(primeiro, -60)) : [], lerCandidatos(repo, compras, hoje()), lerContas(repo)]);
  const pagam = pagasPeloBanco(fixas, compras, hoje());

  return Promise.all(compras.map(async (compra) => {
    const conhecida = conhecidas.get(comoSeChama(compra.tipo, compra.noCredito, compra.descricao));
    const estorno = compra.tipo === 'receita' && !entrouNaConta(compra);
    const devolvida = devolucoes.get(compra.id);
    // O estorno abate a categoria da compra devolvida ou, sem ela, a das outras compras da mesma loja.
    const daCompraDevolvida = !estorno ? null : categoriasDadas.get(devolvida?.lancamentoId ?? 0)
      ?? categoriaDaLoja.get(comoSeChama('gasto', compra.noCredito, compra.descricao)) ?? null;
    const doRamo = estorno ? idDe('gasto', categoriaDoRamo(compra.ramo)) : null;
    const sugerida = entrouNaConta(compra) ? categoriaDaEntrada(compra) : estorno ? 'Estorno' : categoriaDoRamo(compra.ramo);
    const dados: DadosDoLancamento = {
      tipo: compra.tipo, valor: compra.motivo === 'moeda' ? 0 : compra.valor, data: compra.dia, meioId: compra.meioId, parcelas: compra.parcelas, ajusteFatura: 0,
      descricao: conhecida?.descricao ?? (entrouNaConta(compra) ? entrada : loja)(compra.descricao),
      categoriaId: daCompraDevolvida ?? conhecida?.categoriaId ?? doRamo ?? idDe(compra.tipo, sugerida),
    };
    const semConta = { descricao: dados.descricao, categoriaId: dados.categoriaId };
    const seria = (devolvida === undefined ? compra.donoDoFinal : devolvida.donoId) ?? null;
    const donoId = compra.lancamentoId ? compra.donoDoLancado : seria;
    const dono = { donoId, donoNome: pessoas.get(donoId ?? 0) ?? null, parteDeNome: pessoas.get(compra.parteDe ?? 0) ?? null, sugerido: seria === null ? null : { id: seria, nome: pessoas.get(seria)! } };
    const podeSer = emAberto(compra) ? candidatos.de(compra) : [];
    if (compra.situacao !== 'nova') {
      const mudou = compra.motivo === 'valor' && compra.valorLancado !== null;
      return { ...compra, dados, semConta, ...dono, duvida: mudou ? `O banco agora mostra este valor. O seu lançamento está com ${formatarReais(compra.valorLancado!)}.` : null, parecidos: [], candidatos: podeSer, paga: null, contas: [] };
    }
    const mesma = mesmaNoBanco(compra, pertoDe(compra));
    const daVersao = mesma?.versao && mesma.outra.lancamentoId ? await repo.lancamento(mesma.outra.lancamentoId) : null;
    const iguais = parecidos(compra, livres);
    if (daVersao && !iguais.some((l) => l.id === daVersao.id)) iguais.unshift(daVersao);
    const confirmado = emAberto(compra) ? salariosConfirmados(compra, livres).filter((l) => !iguais.includes(l)) : [];
    const { contas = [], jaPagas = [] } = pagam.get(compra.id) ?? {};
    const pagaAMao = livres.filter((l) => jaPagas.some((p) => p.lancamentoId === l.id) && !iguais.includes(l));
    const motivo = compra.motivo as FaltaConferir | null;
    const entrou = entrouNaConta(compra);
    const duvida = (): string | null => {
      if (mesma) return duvidaDaMesma(compra, mesma, meios.find((m) => m.id === mesma.outra.meioId)?.nome);
      if (podeSer.length > 0) return duvidaDosCandidatos(podeSer);
      if (confirmado.length > 0) return `Pode ser ${confirmado[0]!.descricao}, que você já confirmou. Se for, toque em É este, e fica o valor do banco.`;
      if (motivo && !(motivo === 'propria' && iguais.length > 0)) return (entrou && DUVIDAS_DA_ENTRADA[motivo]) || DUVIDAS[motivo];
      if (iguais.length > 0) return `Pode ser ${entrou ? 'um' : 'uma'} que você já lançou. Se for, toque em ${entrou ? 'É este' : 'É esta'}.`;
      if (pagaAMao.length > 0) return `Pode ser ${pagaAMao[0]!.descricao}, que você já lançou. Se for, toque em É esta, e fica o valor do banco.`;
      if (!contas[0] || contas[0].certa) return null;
      return contas.length > 1 ? 'Pode ser uma destas contas fixas. Se for, toque em É esta.'
        : `Pode ser ${nomeDaOcorrencia(contas[0].conta.descricao, contas[0].mes)}. Se for, toque em É esta.`;
    };
    const pergunta = duvida();
    const paga = pergunta ? null : contas[0] ?? null;
    return {
      ...compra, dados: paga ? comoPagamentoDe(dados, paga) : dados, semConta, ...dono, duvida: pergunta, parecidos: [...confirmado, ...iguais, ...pagaAMao], candidatos: podeSer,
      paga, contas: paga ? [] : contas,
    };
  }));
}

/** A conta fixa que o banco reconhece na compra, mesmo que outra coisa nela deixe dúvida. */
export const contaCerta = ({ paga, contas }: CompraParaLancar): Reconhecida<Conta> | null => paga ?? contas.find((c) => c.certa) ?? null;

/** Uma só, para o formulário. O que a lista não chegou a oferecer, por já ter outra pergunta, vem escolhido. */
export async function compraParaLancar(repo: Repositorio, id: number): Promise<CompraParaLancar | null> {
  const compra = (await comprasParaLancar(repo)).find((c) => c.id === id);
  if (!compra || compra.lancamentoId || (compra.situacao === 'nova' && compra.parecidos.length === 0)) return compra ?? null;
  // A que ficou de fora também pode ser o pagamento de uma conta.
  const contas = compra.situacao === 'nova' ? compra.contas : pagasPeloBanco(await lerContas(repo), [{ ...compra, situacao: 'nova' }], hoje()).get(id)?.contas ?? [];
  return { ...compra, dados: contas[0]?.certa ? comoPagamentoDe(compra.dados, contas[0]) : compra.dados, contas };
}

/** O salário que a pessoa confirmou à mão com outro valor, ou em outra conta, antes de o banco mostrar. */
function salariosConfirmados(compra: CompraDoBanco, livres: Lancado[]): Lancado[] {
  const { salario } = sinalDaEntrada(compra.descricao, compra.operacao);
  return livres.filter((l) => l.entradaFixaId && Math.abs(diasEntre(l.data, compra.dia)) <= FOLGA_DO_SALARIO && podeSerSalario(compra.valor, l.valor, salario)).slice(0, 2);
}

/**
 * Depois de ler todas as contas: o dinheiro que só passou de uma para outra fica de fora dos dois lados. O que veio de uma
 * conta da pessoa que o app não vê também, a não ser que possa ser o salário, que às vezes chega assim.
 */
export async function separarTransferencias(repo: Repositorio): Promise<void> {
  // A que o banco tirou da lista não explica mais nada: quem ficou no lugar dela é a que veio depois.
  const compras = (await repo.comprasDoBanco()).filter((c) => !c.sumiu && c.parteDe === null);
  const pares = entreContasProprias(compras);
  const sozinhas = compras.filter((c) => c.situacao === 'nova' && c.motivo === 'propria' && !pares.has(c.id));
  const temSalario = sozinhas.length > 0 && (await repo.entradasFixas()).some((e) => e.meioTipo !== 'vale');
  const candidatos = temSalario ? await lerCandidatos(repo, compras, hoje()) : null;
  const livres = temSalario ? await repo.lancamentosLivres(somarDias(sozinhas.at(-1)!.dia, -FOLGA_DO_SALARIO)) : [];
  const podeFicar = sozinhas.filter((c) => candidatos && candidatos.de(c).length === 0 && salariosConfirmados(c, livres).length === 0);
  const deFora = compras.filter((c) => c.situacao === 'nova' && (pares.has(c.id) || podeFicar.includes(c)));
  if (deFora.length > 0) await repo.marcarTransferencias(deFora.map((c) => c.id));
}

/** A pessoa disse, no lançamento, que a entrada é a parte de alguém: o que ela pode ser no acerto. */
export const comoParteDe = async (repo: Repositorio, compra: CompraDoBanco, pessoaId: number): Promise<Candidato[]> =>
  (await lerCandidatos(repo, await repo.comprasDoBanco(), hoje())).daPessoa(compra, pessoaId);

/** O que a pessoa precisa olhar no lançamento, campo a campo. */
export const conferirDaCompra = ({ motivo, valor }: CompraDoBanco): AConferir => ({
  valor: motivo === 'moeda' ? { texto: `O banco mandou ${formatarReais(valor).replace(/^\D+/, '')} em outra moeda. Digite o valor em reais.`, opcoes: [] } : undefined,
  parcelas: motivo === 'parcelas' ? { texto: DUVIDAS.parcelas, opcoes: [] } : undefined,
  data: motivo === 'dia' ? { texto: `${DUVIDAS.dia} Confira também a fatura.`, opcoes: [] } : undefined,
});
