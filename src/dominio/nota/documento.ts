import type { Chave } from './chave';
import { tem, fileira, type Fileira } from './palavras';

export type Documento = 'nota' | 'maquininha' | 'aplicativo' | 'desconhecido';

export const ehDaMaquininha = (f: Fileira) =>
  tem(f, 'VIA CLIENTE', 'VIA DO CLIENTE', 'VIA ESTABELECIMENTO', 'COMPROVANTE DE TEF') ||
  // Sem tolerância a erro: "Cartão da Loja" mal lido vira "Cara iaLoja".
  /\b[VU]IA\W{0,3}(D[AO]\W{0,3})?(CLIENTE|LOJA|LOJISTA)/.test(f.limpa);

/** "Mastercard ••••4821": como os recibos de aplicativo citam o cartão. */
export const temFinalDeCartao = (f: Fileira) => /[•·*]{4}\s?\d{4}/.test(f.texto);

export function classificar(fs: Fileira[], chave: Chave | null): Documento {
  const algum = (...frases: string[]) => fs.some((f) => tem(f, ...frases));
  if (chave || algum('CUPOM FISCAL ELETRONICO', 'DOCUMENTO AUXILIAR', 'NOTA FISCAL DE CONSUMIDOR')) return 'nota';
  // O COO é o contador do cupom antigo; sem ele, "cupom fiscal" pode ser só um aviso no comprovante.
  if (algum('CUPOM FISCAL') && fs.some((f) => /\bCOO\b/.test(f.limpa))) return 'nota';
  if (fs.some(ehDaMaquininha)) return 'maquininha';
  // Depois da maquininha: a borda de outra nota pode aparecer na foto do comprovante.
  if (algum('CHAVE DE ACESSO')) return 'nota';
  if (fs.some(temFinalDeCartao) && algum('TOTAL')) return 'aplicativo';
  return 'desconhecido';
}

/**
 * Estorno, venda negada, orçamento e conta de mesa não são compra feita. Só vale em linha curta:
 * "para cancelamento, procure a loja" e "item cancelado" aparecem em compras normais.
 */
export const ehCompraFeita = (fs: Fileira[]) => !fs.some((f) =>
  tem(f, 'AMBIENTE DE HOMOLOGACAO') || (
    !/ITEM|PARA |PROCURE|TROCA|PRAZO|ATE /.test(f.limpa) && f.texto.split('   ').map(fileira).some((trecho) =>
      // "Transação autorizada" fica a uma letra de "não autorizada": essa parte não aceita erro de leitura.
      trecho.palavras.length <= 5 && (tem(trecho, 'CANCELAMENTO', 'ESTORNO', 'RECUSADA', 'DEVOLUCAO DE', 'ORCAMENTO', 'CONFERENCIA DE MESA') ||
        /\bCANCELAD[AO]\b|NEGADA|NAO ?(AUTORIZ|APROV)ADA|PRE.?CONTA/.test(trecho.limpa)))));
