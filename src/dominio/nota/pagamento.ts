import type { Centavos } from '../dinheiro';
import { ehDaMaquininha, type Documento } from './documento';
import { lido, perguntar, type Leitura } from './leitura';
import { tem, type Fileira } from './palavras';
import { quantias, semVirgula } from './quantias';

/** `outra`: cartão da própria loja, crediário, cheque. Como vale e convênio, não pode cair na fatura do cartão. */
export type FormaDePagamento = 'credito' | 'debito' | 'pix' | 'dinheiro' | 'vale' | 'convenio' | 'outra';

const MAXIMO_DE_PARCELAS = 48;
/** O mais comum em nota fiscal. Quase sempre foi à vista, então pede menos atenção que as outras dúvidas. */
export const SEM_PARCELAS_NO_PAPEL = 'o papel não diz se foi parcelado';

const NAO_E_TOTAL = [
  'TRIBUTOS', 'TRIBUTO', 'TRIBUTARIA', 'TRIB', 'APROX', 'IBPT', 'FEDERAL', 'ESTADUAL', 'MUNICIPAL', 'ICMS', 'CBS', 'IBS', 'ISS',
  'SUBTOTAL', 'SUB TOTAL', 'ITENS', 'DESCONTOS', 'ECONOMIZOU', 'ECONOMIA', 'LIMITE', 'SALDO', 'PONTOS', 'CASHBACK', 'UNIT', 'TROCO',
  'DISPONIVEL', 'IMPOSTOS', 'RECEBIDO', 'ANTERIOR', 'ACUMULADO', 'POR PESSOA', 'PMC', 'BRUTO',
];
// A lei dos tributos na nota é a 12.741; em papel estreito, o valor cai na linha do número dela.
export const naoETotal = (f: Fileira) => tem(f, ...NAO_E_TOTAL) || /\b12\W?741\b/.test(f.texto);

const NOMES = [['credito', 'CREDITO'], ['debito', 'DEBITO'], ['pix', 'PIX'], ['pix', 'PAGAMENTO INSTANTANEO'], ['dinheiro', 'DINHEIRO']] as const;
const citadas = (f: Fileira) => NOMES.filter(([, nome]) => tem(f, nome)).map(([forma]) => forma);
/** Propaganda e avisos que citam crédito ou débito. "Autorizo o débito em folha" é convênio. */
const NAO_E_FORMA = /\b(SEU|PECA|ATE|ACEITAMOS|LIMITE|PROXIMA|GANHOU|PAGUE|AUTORIZO|FOLHA)\b/;
const MARCA_DE_VALE = /\b(VOUCHER|ALELO|SODEXO|PLUXEE|TICKET\W?(RESTAURANTE|ALIMENTACAO|REFEICAO)|VR\W?(BENEFICIOS|ALIMENTACAO|REFEICAO)|VALE\W?(ALIMENTACAO|REFEICAO))\b/;
/** Sozinha, só com a bandeira antes ou o valor depois: "Sabor do Sul Alimentação" é restaurante, e "Refeição kg" é item. */
const REFEICAO_NA_MAQUININHA = /(^|\s{3})\W*((ELO|VISA|MASTERCARD|CARTAO)\W+)?(REFEICAO|ALIMENTACAO)\W*(R\$|\d+[.,]\d\d\W*$|\s{3}|$)/;
const temValor = (f: Fileira) => quantias(f.texto).length > 0;

/**
 * As linhas com valor, mesmo sem a vírgula, logo abaixo de "Forma de pagamento". Ali, qualquer nome é de pagamento, até o mal lido.
 * Em "Forma de pagamento: crédito", a forma já foi dita, e embaixo vem outra coisa.
 */
export function sobFormaDePagamento(fs: Fileira[]): Fileira[] {
  const titulo = fs.findIndex((f) => tem(f, 'FORMA DE PAGAMENTO', 'FORMA PAGAMENTO') && !temValor(f) && !citadas(f).length);
  if (titulo < 0) return [];
  const abaixo = fs.slice(titulo + 1);
  const fim = abaixo.findIndex((f) => !temValor(f) && semVirgula(f.texto) === null);
  return (fim < 0 ? abaixo : abaixo.slice(0, fim)).filter((f) => !tem(f, 'TROCO'));
}

function formaDaLinha(f: Fileira): FormaDePagamento | null {
  const formas = citadas(f);
  // "Crédito Loja" é o crediário dela, mas "crédito parcelado loja" é o cartão.
  if (/CREDITO(DA)?LOJA|CREDITOVIRT/.test(f.colada)) return 'outra';
  // "Crédito/Débito" na mesma linha não diz qual foi.
  return formas.includes('credito') && formas.includes('debito') ? null : formas[0] ?? null;
}

/** Só sob o título "Forma de pagamento": fora dali, "vale" e "convênio" podem ser produto ou propaganda. */
function formaDoPagamento(f: Fileira): FormaDePagamento | null {
  // Presente, combustível, gás e troca não saem do vale-alimentação.
  if (tem(f, 'VALE')) return /PRESENTE|COMBUST|TROCA|\bGAS\b|CULTURA/.test(f.limpa) ? 'outra' : 'vale';
  if (MARCA_DE_VALE.test(f.limpa)) return 'vale';
  if (tem(f, 'CONVENIO')) return 'convenio';
  if (!tem(f, 'PRIVATE LABEL', 'DA LOJA', 'CREDIARIO', 'CHEQUE')) return formaDaLinha(f);
  // "Cartão de crédito da loja" pode ser um cartão comum com a marca dela.
  return tem(f, 'CARTAO DE CREDITO') ? null : 'outra';
}

export function lerForma(fs: Fileira[], documento: Documento): FormaDePagamento | null {
  // Com duas formas, vale a que mexe na fatura do cartão. As de fora dela, só quando não sobra linha sem nome.
  const juntas = (formas: (FormaDePagamento | null)[]) => NOMES.map(([forma]) => forma).find((forma) => formas.includes(forma)) ??
    (formas.includes(null) ? null : new Set(formas).size > 1 ? 'outra' : formas[0] ?? null);
  // Longe do valor pode ser o nome da loja ("Casa do Crédito") ou propaganda: só vale sem outra que discorde.
  const unica = (formas: (FormaDePagamento | null)[]) => {
    const ditas = [...new Set(formas.filter((forma) => forma !== null))];
    return ditas.length === 1 ? ditas[0]! : null;
  };
  const pagamentos = sobFormaDePagamento(fs);
  const resto = fs.filter((f) => !pagamentos.includes(f) && !NAO_E_FORMA.test(f.limpa));
  // A linha com valor vale mais: "peça já o seu cartão de crédito" vem em nota paga no débito.
  // Na maquininha, só o crédito parcela: "PARCELADO LOJA EM 04X" às vezes vem sem a palavra.
  const parcelado = documento === 'maquininha' && fs.some((f) => /PARCELADO/.test(f.limpa)) && !fs.some((f) => tem(f, 'CREDIARIO', 'PRIVATE LABEL'));
  const cartaoDeVale = documento === 'maquininha' && fs.some((f) => MARCA_DE_VALE.test(f.limpa) || REFEICAO_NA_MAQUININHA.test(f.limpa));
  const semNome = () => (resto.some(formaDaLinha) ? null : parcelado ? 'credito' : cartaoDeVale ? 'vale' : null);
  return juntas(pagamentos.filter((f) => formaDoPagamento(f) || (temValor(f) && !naoETotal(f))).map(formaDoPagamento)) ??
    juntas(resto.filter(temValor).map(formaDaLinha)) ??
    (pagamentos.length ? null : unica(resto.map(formaDaLinha)) ?? semNome());
}

/** Os quatro últimos números, do jeito que o papel os mostra: "**** 4821", "Visa final 4821". */
export function lerFinalDoCartao(fs: Fileira[]): string | null {
  // Telefone e CPF também vêm com asteriscos, e "consumidor final 0001" é cliente sem cadastro.
  const finais = fs.filter((f) => !/\bCPF\b|CONSUMIDOR|FONE|\bTEL\b|\bCEL|WHATS|CLUBE|FIDELIDADE/.test(f.limpa)).flatMap((f) => [
    ...f.texto.matchAll(/[*•·xX#]{3,}\s?(\d{4})(?![\d.,*])/g),
    ...(/VALOR|TOTAL/.test(f.limpa) ? [] : f.limpa.matchAll(/\bFINAL\W{0,3}(\d{4})(?![\d.,*])/g)),
  ].map((m) => m[1]!));
  return new Set(finais).size === 1 ? finais[0]! : null;
}

function quantidadeNa(limpa: string): number | null {
  // Em "l2X" e "1O PARCELAS", o número pela metade seria outro número: letra que parece algarismo não pode encostar.
  const m = /PARC\w*\W{0,3}\d{1,2}\s?(?:\/|DE)\s?(\d{1,2})(?![\dOIL|,./])/.exec(limpa) // PARCELA 01/03, PARCELA 1 DE 3
    ?? /(?<![\dOIL|,.])(\d{1,2})\s?(?:X\b|VEZES)/.exec(limpa) // 3X, 3 VEZES
    ?? /(?:\bEM|PARC(?!ELA\b)\w*)\W{0,5}(\d{1,2})(?![\dOIL|,./])/.exec(limpa) // EM 05 PARCELAS, mas não EM 22/12
    ?? /(?<![\dOIL|,.])(\d{1,2})\s?PARC/.exec(limpa); // 10 PARCELAS
  const quantidade = Number(m?.[1]);
  return quantidade >= 1 && quantidade <= MAXIMO_DE_PARCELAS ? quantidade : null;
}

/** Quase nenhum papel diz com clareza em quantas vezes foi: aqui, o que mais importa é saber quando perguntar. */
export function lerParcelas(fs: Fileira[], total: Centavos | null, documento: Documento): Leitura<number> {
  const comMaquininha = fs.some(ehDaMaquininha);
  const quantidades = new Set<number>();
  let valorDaParcela: Centavos | null = null;
  for (const f of fs) {
    // "3 X 5,99" em um item é quantidade: só vale com cartão ou "parcela" na mesma linha, ou "3x de" no comprovante.
    // "Parcele em até 10x" é propaganda.
    if (/PARCELE|PARCELAR\b|PARCELAMOS|\bATE\b/.test(f.limpa)) continue;
    if (!/PARC|PRESTAC/.test(f.limpa) && !(comMaquininha && /CREDITO|\d\s?X\s?DE\b/.test(f.limpa))) continue;
    const quantidade = quantidadeNa(f.limpa);
    if (quantidade) quantidades.add(quantidade);
    const valor = quantias(f.texto.replace(/x\s*(?=\d)/i, ' ')).at(-1)?.centavos;
    if (valor !== undefined && valor !== total) valorDaParcela = valor;
  }
  const aVista = fs.some((f) => /\bA ?VISTA\b/.test(f.limpa) && !/PRAZO|PRECO|DESC/.test(f.limpa));
  const possiveis = [...quantidades];
  const [quantidade] = possiveis;

  if (possiveis.length > 1 || (aVista && possiveis.some((q) => q > 1))) return perguntar('o papel dá mais de um número de parcelas', possiveis);
  if (quantidade) {
    const fecha = total !== null && valorDaParcela !== null && Math.abs(quantidade * valorDaParcela - total) < quantidade;
    if (quantidade > 1 && total !== null && valorDaParcela !== null && !fecha) {
      return perguntar('as parcelas somadas não dão o total: pode haver juros', [quantidade]);
    }
    return lido(quantidade, fecha || quantidade === 1, 'número de parcelas impresso');
  }
  if (fs.some((f) => /PARCELAD|PARC\b|PARCELAS/.test(f.limpa))) {
    // "6x R$ 45,35" em linha própria também pode ser item: só no comprovante, e se a conta der o total.
    const contas = documento !== 'maquininha' || total === null ? [] : fs.flatMap(({ texto }) => {
      const [, vezes, resto = ''] = /^\W*(\d{1,2})\s?x\s?(R\$.*)$/i.exec(texto) ?? [];
      const valor = quantias(resto)[0]?.centavos;
      return valor && Number(vezes) > 1 && Math.abs(Number(vezes) * valor - total) < Number(vezes) ? [Number(vezes)] : [];
    });
    return contas.length === 1 ? lido(contas[0]!, true, 'as parcelas somadas dão o total') : perguntar('é parcelado, mas o papel não diz em quantas vezes');
  }
  return aVista ? lido(1, true, 'à vista') : perguntar(SEM_PARCELAS_NO_PAPEL);
}
