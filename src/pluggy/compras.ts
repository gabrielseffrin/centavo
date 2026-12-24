import type { CompraDoBanco, DadosDoLancamento, Pessoa, Repositorio } from '@/dados/repositorio';
import { chaveDoNome, mesmaNoBanco, nomeDaLoja, parecidos, vizinhas, type FaltaConferir, type Lancado } from '@/dominio/comprasDoBanco';
import { donosDasDevolucoes } from '@/dominio/devolucoes';
import { formatarReais } from '@/dominio/dinheiro';
import { somarDias } from '@/dominio/periodo';
import { categoriaDoRamo } from '@/dominio/ramo';
import type { AConferir } from '@/nota/preencher';

export type CompraParaLancar = CompraDoBanco & {
  dados: DadosDoLancamento;
  /** De quem é, pelo lançamento ou pelo que o app sugere: null é o dono do app. */
  donoId: number | null;
  donoNome: string | null;
  /** De quem ela seria se fosse lançada agora, sem ninguém escolher. */
  sugerido: Pessoa | null;
  /** Null se o banco não deixou dúvida e nada do que já foi lançado se parece com ela. */
  duvida: string | null;
  parecidos: Lancado[];
};

const DUVIDAS: Record<FaltaConferir, string> = {
  moeda: 'O banco só mandou o valor em outra moeda.',
  parcelas: 'O banco deixou dúvida sobre as parcelas. Confira também o valor e o dia.',
  dia: 'O banco não disse o dia da compra.',
  pagamento: 'Tem o mesmo valor de um pagamento da fatura. Se for ele, deixe de fora.',
  'talvez-fatura': 'Pode ser o pagamento da fatura de um cartão. Se o cartão já está no Centavo, deixe de fora.',
  'talvez-guardado': 'Pode ser dinheiro que você guardou. Se for, deixe de fora.',
};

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
  const [compras, nomes, categorias, meios, pessoas] = await Promise.all(
    [repo.comprasDoBanco(), repo.nomesDados(), repo.categorias(), repo.meios(), repo.nomesDasPessoas()]);
  const devolucoes = donosDasDevolucoes(compras);
  const [chave, loja] = [umaVezPorNome(chaveDoNome), umaVezPorNome(nomeDaLoja)];
  const conhecidas = new Map([...nomes].reverse().map((n) => [`${n.tipo} ${chave(n.doBanco)}`, n]));
  const pertoDe = vizinhas(compras);
  const primeiro = compras.filter((c) => c.situacao === 'nova').at(-1)?.dia;
  const livres = primeiro ? await repo.lancamentosLivres(somarDias(primeiro, -60)) : [];

  return Promise.all(compras.map(async (compra) => {
    const conhecida = conhecidas.get(`${compra.tipo} ${chave(compra.descricao)}`);
    const sugerida = compra.tipo === 'receita' ? 'Estorno' : categoriaDoRamo(compra.ramo);
    const dados: DadosDoLancamento = {
      tipo: compra.tipo, valor: compra.motivo === 'moeda' ? 0 : compra.valor, data: compra.dia, meioId: compra.meioId, parcelas: compra.parcelas, ajusteFatura: 0,
      descricao: conhecida?.descricao ?? loja(compra.descricao),
      categoriaId: conhecida?.categoriaId ?? categorias.find((c) => c.tipo === compra.tipo && c.nome === sugerida)?.id ?? null,
    };
    const daCompra = devolucoes.get(compra.id);
    const seria = (daCompra === undefined ? compra.donoDoFinal : daCompra) ?? null;
    const donoId = compra.lancamentoId ? compra.donoDoLancado : seria;
    const dono = { donoId, donoNome: pessoas.get(donoId ?? 0) ?? null, sugerido: seria === null ? null : { id: seria, nome: pessoas.get(seria)! } };
    if (compra.situacao !== 'nova') {
      const mudou = compra.motivo === 'valor' && compra.valorLancado !== null;
      return { ...compra, dados, ...dono, duvida: mudou ? `O banco agora mostra este valor. O seu lançamento está com ${formatarReais(compra.valorLancado!)}.` : null, parecidos: [] };
    }
    const mesma = mesmaNoBanco(compra, pertoDe(compra));
    const daVersao = mesma?.versao && mesma.outra.lancamentoId ? await repo.lancamento(mesma.outra.lancamentoId) : null;
    const iguais = parecidos(compra, livres);
    if (daVersao && !iguais.some((l) => l.id === daVersao.id)) iguais.unshift(daVersao);
    const duvida = mesma ? duvidaDaMesma(compra, mesma, meios.find((m) => m.id === mesma.outra.meioId)?.nome)
      : compra.motivo ? DUVIDAS[compra.motivo as FaltaConferir]
        : iguais.length > 0 ? 'Pode ser uma que você já lançou. Se for, toque em É esta.' : null;
    return { ...compra, dados, ...dono, duvida, parecidos: iguais };
  }));
}

/** O que a pessoa precisa olhar no lançamento, campo a campo. */
export const conferirDaCompra = ({ motivo, valor }: CompraDoBanco): AConferir => ({
  valor: motivo === 'moeda' ? { texto: `O banco mandou ${formatarReais(valor).replace(/^\D+/, '')} em outra moeda. Digite o valor em reais.`, opcoes: [] } : undefined,
  parcelas: motivo === 'parcelas' ? { texto: DUVIDAS.parcelas, opcoes: [] } : undefined,
  data: motivo === 'dia' ? { texto: `${DUVIDAS.dia} Confira também a fatura.`, opcoes: [] } : undefined,
});
