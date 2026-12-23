import { diasEntre, competenciaDoDia, type Competencia, type Dia } from '../datas';
import { lido, perguntar, type Leitura } from './leitura';
import { tem, type Fileira } from './palavras';
import { consertar } from './quantias';

const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const NUMERICA = /(?<![\d./-])([0-3Oo][\dOoIlSB])\s?([/.r-])\s?([01OoIl][\dOoIlSB])\s?([/.r-])\s?(20[\dOoIlSB]{2}|[\dOoIlSB]{2})(?![\d/])/g;
/** Em nota térmica, a hora cola no ano: "23/12/202612:30". */
const NUMERICA_COLADA = /([0-3]\d)([/.-])([01]\d)\2(20\d{2})/g;
/**
 * "5-9-26 20:30": com um algarismo só, a hora ao lado garante que é data. "l8/12" e "1 8/12" são dia 18 mal lido, e
 * "3.12.26" pode ser versão de programa.
 */
const NUMERICA_CURTA = /(?<![\w|./-]|(?<!\w)[0-3lIO|] )(\d{1,2})([/-])(\d{1,2})\2(20\d{2}|\d{2})(?=\s{1,3}\d{1,2}:\d{2})/g;
/** O leitor também cola: "22denov.de2026". */
const COM_MES_ESCRITO = /(?<![\dIL|])([0-3]?\d)\s?(?:DE|[/. -])\s?([A-Z]{3})[A-Z]*?\.?\s?(?:DE|[/. -])\s?(20\d{2}|\d{2})(?!\d)/g;

const OUTRAS_DATAS = ['VENCIMENTO', 'VALIDADE', 'VALIDO', 'VALIDA', 'ATE', 'TROCAS', 'NASCIMENTO', 'PERIODO', 'LEI', 'PROMOCAO',
  'REIMPRESSAO', 'RETIRADA', 'PREVISAO', 'RECEITA'];
/** Compra mais antiga que isto quase sempre é ano ou mês mal lido, e a data errada muda a fatura. */
const MAIS_ANTIGA_EM_DIAS = 60;

function diaReal(ano: number, mes: number, dia: number): Dia | null {
  const data = new Date(Date.UTC(ano < 100 ? 2000 + ano : ano, mes - 1, dia));
  return data.getUTCMonth() === mes - 1 && data.getUTCDate() === dia ? data.toISOString().slice(0, 10) : null;
}

type Achada = { dia: Dia; exata: boolean; daEmissao: boolean };

function datasDe(f: Fileira): Achada[] {
  if (tem(f, ...OUTRAS_DATAS)) return [];
  // A autorização da nota pode sair depois da compra.
  const daEmissao = tem(f, 'EMISSAO', 'SERIE') || /NFC-?E/.test(f.limpa) || !tem(f, 'AUTORIZACAO', 'PROTOCOLO');
  const achadas: Achada[] = [];
  // Os dois padrões pegam a mesma data; contar duas vezes faria dela uma data confirmada.
  const juntar = (dia: Dia | null, exata: boolean) => { if (dia && !achadas.some((a) => a.dia === dia)) achadas.push({ dia, exata, daEmissao }); };
  for (const [, d, , m, a] of f.texto.matchAll(NUMERICA_COLADA)) juntar(diaReal(Number(a), Number(m), Number(d)), true);
  for (const [, d, , m, a] of f.texto.matchAll(NUMERICA_CURTA)) juntar(diaReal(Number(a), Number(m), Number(d)), true);
  for (const [, d = '', separador, m = '', outro, a = ''] of f.texto.matchAll(NUMERICA)) {
    juntar(diaReal(Number(consertar(a)), Number(consertar(m)), Number(consertar(d))),
      separador === outro && separador !== 'r' && /^\d+$/.test(d + m + a));
  }
  for (const [, d, m = '', a] of f.limpa.matchAll(COM_MES_ESCRITO)) {
    if (MESES.includes(m)) juntar(diaReal(Number(a), MESES.indexOf(m) + 1, Number(d)), true);
  }
  return achadas;
}

export function lerData(fs: Fileira[], mesDaChave: Competencia | null, hoje: Dia): Leitura<Dia> {
  // Data futura na mesma linha é período de promoção ou de validade: "de 01/12 a 31/12".
  const possiveis = fs.map(datasDe).filter((datas) => datas.every((a) => a.dia <= hoje)).flat();
  const doMes = mesDaChave ? possiveis.filter((a) => competenciaDoDia(a.dia) === mesDaChave) : possiveis;
  if (possiveis.length > 0 && doMes.length === 0) return perguntar('a data que li não combina com o código impresso na nota', possiveis.map((a) => a.dia));

  const daEmissao = doMes.filter((a) => a.daEmissao);
  const melhores = daEmissao.length ? daEmissao : doMes;
  const dias = [...new Set(melhores.map((a) => a.dia))];
  const [dia] = dias;
  if (!dia) return perguntar('não achei a data');
  if (dias.length > 1) return perguntar('há mais de uma data', dias);
  const idade = diasEntre(dia, hoje);
  if (idade > MAIS_ANTIGA_EM_DIAS) return perguntar('a data é antiga demais para uma compra de agora', [dia]);
  if (idade > 1 && !melhores.some((a) => a.exata)) return perguntar('a data foi lida com dúvida', [dia]);
  const recente = idade <= 1;
  return lido(dia, recente || doMes.filter((a) => a.dia === dia).length > 1, recente ? 'é de hoje ou de ontem' : 'data impressa');
}
