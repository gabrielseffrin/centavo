import {
  cobraDepois, type CompraAnterior, type DadosDaNota, type DadosDoLancamento, type Meio, type Repositorio, type TipoDeMeio,
} from '@/dados/repositorio';
import type { Dia } from '@/dominio/datas';
import type { FormaDePagamento, Leitura, NotaLida } from '@/dominio/nota';
import { SEM_PARCELAS_NO_PAPEL } from '@/dominio/nota/pagamento';
import { comMaiuscula } from '@/dominio/texto';

type Lidos = Pick<DadosDoLancamento, 'valor' | 'data' | 'descricao' | 'parcelas' | 'meioId'>;
/** `lembrete`: já conferido, ou só para lembrar. Não conta no que falta conferir. */
export type Duvida<T> = { texto: string; opcoes: T[]; lembrete?: boolean };
/** O que a pessoa precisa olhar antes de salvar, campo a campo, com o que o papel oferece de opção. */
export type AConferir = { [Campo in keyof Lidos]?: Duvida<Lidos[Campo]> };

type Contexto = {
  hoje: Dia;
  meios: Meio[];
  ultimoMeio: number | null;
  naLoja: CompraAnterior | null;
  /** Onde este cartão já foi usado, do mais recente ao mais antigo. */
  doCartao: number[];
  /** Só o que a pessoa mudou à mão antes de fotografar. */
  digitado: Partial<DadosDoLancamento>;
};

const PAGO_COM: Record<FormaDePagamento, { dito: string; tipos: TipoDeMeio[] }> = {
  credito: { dito: 'no crédito', tipos: ['credito'] },
  debito: { dito: 'no débito', tipos: ['conta'] },
  pix: { dito: 'no Pix', tipos: ['conta'] },
  dinheiro: { dito: 'em dinheiro', tipos: ['dinheiro'] },
  vale: { dito: 'com vale', tipos: ['vale'] },
  convenio: { dito: 'no convênio', tipos: ['convenio'] },
  outra: { dito: 'de outro jeito, ou de mais de um', tipos: [] },
};

const frase = (texto: string) => `${comMaiuscula(texto)}.`;
const pergunta = <T>(lido: Leitura<T>): Duvida<T> | undefined =>
  ('candidatos' in lido ? { texto: frase(lido.porque), opcoes: lido.candidatos, lembrete: lido.porque === SEM_PARCELAS_NO_PAPEL } : undefined);

function escolherMeio(
  { forma, finalDoCartao }: NotaLida, { meios, ultimoMeio, naLoja, doCartao, digitado }: Contexto,
): { meio?: Meio; duvida?: Duvida<number> } {
  const servem = forma ? meios.filter((m) => PAGO_COM[forma].tipos.includes(m.tipo)) : meios;
  const achar = (ids: (number | null | undefined)[]) => ids.map((id) => servem.find((m) => m.id === id)).find(Boolean);
  const meio = achar([digitado.meioId, ...doCartao, naLoja?.meioId, ultimoMeio]) ?? servem[0];
  if (forma && !meio) {
    // Nenhum fica marcado: uma compra no vale cairia na fatura do cartão sem ninguém perceber.
    const saida = forma === 'outra' ? 'Escolha com o que lançar.'
      : `Se não estiver na lista, ${forma === 'convenio' ? 'ligue em Ajustes' : 'adicione na Carteira'} e continue pelo Resumo.`;
    return { duvida: { texto: `Foi pago ${PAGO_COM[forma].dito}. ${saida}`, opcoes: [] } };
  }
  const conhecido = forma !== null && servem.filter((m) => doCartao.includes(m.id)).length === 1;
  if (digitado.meioId ? meio?.id === digitado.meioId : servem.length < 2 || conhecido) return { meio };
  if (!forma) return { meio, duvida: { texto: 'O papel não diz como foi pago. Confira.', opcoes: [] } };
  const cartao = finalDoCartao ? `, cartão final ${finalDoCartao}` : '';
  return { meio, duvida: { texto: `Foi pago ${PAGO_COM[forma].dito}${cartao}. Confira se é este.`, opcoes: [], lembrete: !digitado.meioId } };
}

/** Vale o que o papel diz. Onde ele se cala, fica o que a pessoa já tinha posto; o nome e a categoria dela ficam sempre. */
function preencher(nota: NotaLida, contexto: Contexto) {
  const { hoje, naLoja, digitado } = contexto;
  const { meio, duvida } = escolherMeio(nota, contexto);
  // "Gasto" é o que a tela grava quando a descrição fica em branco.
  const conhecida = naLoja?.descricao === 'Gasto' ? null : naLoja?.descricao;
  const descricao = digitado.descricao || conhecida || nota.loja.valor || '';
  const parcelas = nota.parcelas.valor ?? 1;
  const data = pergunta(nota.data);

  const dados: DadosDoLancamento = {
    tipo: digitado.tipo ?? 'gasto',
    descricao: descricao.slice(0, 80),
    valor: nota.total.valor ?? digitado.valor ?? 0,
    data: nota.data.valor ?? digitado.data ?? hoje,
    meioId: meio?.id ?? 0,
    categoriaId: digitado.categoriaId ?? naLoja?.categoriaId ?? null,
    parcelas: nota.parcelas.valor ?? digitado.parcelas ?? 1,
    ajusteFatura: meio && meio.id === digitado.meioId ? digitado.ajusteFatura ?? 0 : 0,
    ...(digitado.pessoaId === undefined ? {} : { pessoaId: digitado.pessoaId }),
    ...(digitado.contaFixa === undefined ? {} : { contaFixa: digitado.contaFixa }),
  };
  const conferir: AConferir = {
    valor: 'candidatos' in nota.total ? (digitado.valor ? undefined : pergunta(nota.total))
      : nota.total.confirmado ? undefined : { texto: 'O valor apareceu uma vez só no papel. Confira.', opcoes: [], lembrete: true },
    data: data && !digitado.data ? { ...data, texto: data.opcoes.length > 0 ? data.texto : `${data.texto} Ficou a de hoje.` } : undefined,
    descricao: descricao ? undefined : pergunta(nota.loja),
    parcelas: digitado.parcelas ? undefined : pergunta(nota.parcelas),
    meioId: meio && parcelas > 1 && !cobraDepois(meio)
      ? { texto: `O papel diz ${parcelas}x, e ${meio.nome} não parcela. Confira.`, opcoes: [] } : duvida,
  };
  const daNota: DadosDaNota = { cnpj: nota.cnpj, loja: nota.loja.valor, finalDoCartao: nota.finalDoCartao };
  return { dados, nota: daNota, conferir, digitado };
}

/** Uma foto da mesa, ou tremida demais: melhor repetir do que abrir um lançamento vazio. */
export const serveParaLancar = ({ total, loja, cnpj }: NotaLida) =>
  cnpj !== null || [total, loja].some((lido) => lido.valor !== null || ('candidatos' in lido && lido.candidatos.length > 0));

/** Nada aqui é gravado: o resultado abre o lançamento, e a pessoa confere antes de salvar. */
export async function preencherDoBanco(repo: Repositorio, nota: NotaLida, hoje: Dia, digitado: Partial<DadosDoLancamento>) {
  const [meios, ultimoMeio, naLoja, doCartao] = await Promise.all([
    repo.meios(), repo.preferencia('ultimo-meio'), repo.ultimaCompraNaLoja(nota.cnpj, nota.loja.valor),
    nota.finalDoCartao ? repo.meiosDoCartao(nota.finalDoCartao) : [],
  ]);
  return preencher(nota, { hoje, meios, ultimoMeio: Number(ultimoMeio) || null, naLoja, doCartao, digitado });
}
