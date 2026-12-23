import type { Dia } from '../datas';
import type { Centavos } from '../dinheiro';
import { lerChave } from './chave';
import { lerData } from './data';
import { classificar, ehCompraFeita, type Documento } from './documento';
import { emFileiras, type LinhaLida } from './fileiras';
import { perguntar, type Leitura } from './leitura';
import { lerLoja } from './loja';
import { lerFinalDoCartao, lerForma, lerParcelas, type FormaDePagamento } from './pagamento';
import { fileira, type Fileira } from './palavras';
import { lerTotal } from './total';

export type { LinhaLida, Ponto } from './fileiras';
export type { Leitura } from './leitura';
export type { FormaDePagamento } from './pagamento';

export type NotaLida = {
  documento: Documento;
  /** Falso em estorno, venda negada, orçamento ou conta de mesa. */
  compraFeita: boolean;
  total: Leitura<Centavos>;
  data: Leitura<Dia>;
  loja: Leitura<string>;
  cnpj: string | null;
  parcelas: Leitura<number>;
  forma: FormaDePagamento | null;
  finalDoCartao: string | null;
};

/** A chave vem em onze blocos de quatro e pode quebrar em duas linhas. */
function chaveImpressa(fs: Fileira[]) {
  for (const [i, f] of fs.entries()) {
    for (const texto of [f.texto, `${f.texto} ${fs[i + 1]?.texto ?? ''}`]) {
      const m = /(?<!\w)\d{4}\s*\d{2}(?:\s*[\dA-Z]){12}(?:\s*\d){26}(?!\w)/.exec(texto);
      const chave = m && lerChave(m[0]);
      if (chave) return chave;
    }
  }
  return null;
}

/** Só tira conclusões do texto já lido. Nada aqui salva: a pessoa confere antes. */
export function lerNota(linhas: LinhaLida[], hoje: Dia): NotaLida {
  const fs = emFileiras(linhas).map(fileira);
  const chave = chaveImpressa(fs);
  const documento = classificar(fs, chave);
  const compraFeita = ehCompraFeita(fs);
  const total = lerTotal(fs, documento);
  return {
    documento,
    compraFeita,
    total: compraFeita || total.valor === null ? total : perguntar('não parece uma compra concluída', [total.valor]),
    data: lerData(fs, chave?.mes ?? null, hoje),
    ...lerLoja(fs, chave?.cnpj ?? null),
    parcelas: lerParcelas(fs, total.valor, documento),
    forma: lerForma(fs, documento),
    finalDoCartao: lerFinalDoCartao(fs),
  };
}
