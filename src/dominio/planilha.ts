import { diasEntre, type Competencia, type Dia } from './datas';
import type { Centavos } from './dinheiro';

/*
 * Uma planilha .xlsx é um ZIP com alguns XML. Feita aqui, sem biblioteca: o valor vai como número e a data como data, sem
 * depender do idioma de quem abre, e um texto que comece com "=" nunca é lido como fórmula.
 */

export type Celula = string | number | { reais: Centavos } | { dia: Dia } | { mes: Competencia } | null;
/** A primeira linha é o título das colunas. `larguras` é em letras. */
export type Folha = { nome: string; larguras: number[]; linhas: Celula[][] };

// A ordem dos formatos em ESTILOS.
const [TITULO, REAIS, DIA, MES, TITULO_MES] = [1, 2, 3, 4, 5];
const ESPACO = 'http://schemas.openxmlformats.org';
const PRINCIPAL = `${ESPACO}/spreadsheetml/2006/main`;
const LIGACOES = `${ESPACO}/officeDocument/2006/relationships`;
const cabecalho = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

const ESTILOS = `${cabecalho}<styleSheet xmlns="${PRINCIPAL}">`
  + '<numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="mm/yyyy"/></numFmts>'
  + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
  + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="6">${[[0, 0], [0, 1], [4, 0], [164, 0], [165, 0], [165, 1]].map(([formato, fonte]) =>
    `<xf numFmtId="${formato}" fontId="${fonte}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`).join('')}</cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

/** O XML não aceita caracteres de controle nem metade de um emoji, e um só estragaria o arquivo inteiro. */
const escapar = (texto: string) => texto
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
  .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
  // Dentro do arquivo, _x0041_ quer dizer A.
  .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function coluna(indice: number): string {
  const letra = String.fromCharCode(65 + (indice % 26));
  return indice < 26 ? letra : coluna(Math.floor(indice / 26) - 1) + letra;
}

/** As planilhas contam os dias a partir daqui. */
const serie = (dia: Dia) => diasEntre('1899-12-30', dia);

function folhaEmXml({ larguras, linhas }: Folha, textoNumero: (texto: string) => number): string {
  const celula = (valor: Celula, linha: number, i: number) => {
    if (valor === null || valor === '') return '';
    const onde = `r="${coluna(i)}${linha + 1}"`;
    const titulo = linha === 0;
    if (typeof valor === 'string') return `<c ${onde}${titulo ? ` s="${TITULO}"` : ''} t="s"><v>${textoNumero(valor)}</v></c>`;
    if (typeof valor === 'number') return `<c ${onde}><v>${valor}</v></c>`;
    if ('reais' in valor) return `<c ${onde} s="${REAIS}"><v>${valor.reais / 100}</v></c>`;
    if ('dia' in valor) return `<c ${onde} s="${DIA}"><v>${serie(valor.dia)}</v></c>`;
    return `<c ${onde} s="${titulo ? TITULO_MES : MES}"><v>${serie(`${valor.mes}-01`)}</v></c>`;
  };
  const ultima = `${coluna(Math.max(0, larguras.length - 1))}${linhas.length}`;
  return `${cabecalho}<worksheet xmlns="${PRINCIPAL}"><dimension ref="A1:${ultima}"/>`
    // O título das colunas continua à vista ao rolar.
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + `<cols>${larguras.map((l, i) => `<col min="${i + 1}" max="${i + 1}" width="${l}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${linhas.map((celulas, l) => `<row r="${l + 1}">${celulas.map((c, i) => celula(c, l, i)).join('')}</row>`).join('')}</sheetData></worksheet>`;
}

export function montarPlanilha(folhas: Folha[]): Uint8Array {
  const textos = new Map<string, number>();
  const textoNumero = (texto: string) => {
    if (!textos.has(texto)) textos.set(texto, textos.size);
    return textos.get(texto)!;
  };
  const prontas = folhas.map((folha) => folhaEmXml(folha, textoNumero));
  const tipo = (parte: string, nome: string) => `<Override PartName="/${parte}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${nome}+xml"/>`;
  const ligacao = (id: number, nome: string, alvo: string) => `<Relationship Id="rId${id}" Type="${LIGACOES}/${nome}" Target="${alvo}"/>`;
  const ligacoes = (dentro: string) => `${cabecalho}<Relationships xmlns="${ESPACO}/package/2006/relationships">${dentro}</Relationships>`;
  return zipar([
    ['[Content_Types].xml', `${cabecalho}<Types xmlns="${ESPACO}/package/2006/content-types">`
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + `${tipo('xl/workbook.xml', 'sheet.main')}${folhas.map((_, i) => tipo(`xl/worksheets/sheet${i + 1}.xml`, 'worksheet')).join('')}`
      + `${tipo('xl/styles.xml', 'styles')}${tipo('xl/sharedStrings.xml', 'sharedStrings')}</Types>`],
    ['_rels/.rels', ligacoes(ligacao(1, 'officeDocument', 'xl/workbook.xml'))],
    ['xl/workbook.xml', `${cabecalho}<workbook xmlns="${PRINCIPAL}" xmlns:r="${LIGACOES}"><sheets>`
      + `${folhas.map(({ nome }, i) => `<sheet name="${escapar(nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', ligacoes(folhas.map((_, i) => ligacao(i + 1, 'worksheet', `worksheets/sheet${i + 1}.xml`)).join('')
      + ligacao(folhas.length + 1, 'styles', 'styles.xml') + ligacao(folhas.length + 2, 'sharedStrings', 'sharedStrings.xml'))],
    ['xl/styles.xml', ESTILOS],
    ['xl/sharedStrings.xml', `${cabecalho}<sst xmlns="${PRINCIPAL}" uniqueCount="${textos.size}">`
      + `${[...textos.keys()].map((t) => `<si><t xml:space="preserve">${escapar(t)}</t></si>`).join('')}</sst>`],
    ...prontas.map((xml, i): [string, string] => [`xl/worksheets/sheet${i + 1}.xml`, xml]),
  ]);
}

const TABELA_DO_CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let i = 0; i < 8; i++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(dados: Uint8Array): number {
  let crc = 0xFFFFFFFF;
  for (const byte of dados) crc = TABELA_DO_CRC[(crc ^ byte) & 0xFF]! ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** 1º de janeiro de 1980, a menor data que o ZIP aceita. */
const SEM_DATA = 0x21;

/** Sem compressão: poucos anos de lançamentos dão um ou dois megabytes. */
function zipar(arquivos: [nome: string, texto: string][]): Uint8Array {
  const codificador = new TextEncoder();
  const partes: Uint8Array[] = [];
  const indice: Uint8Array[] = [];
  let posicao = 0;
  /** Cada campo é [valor, quantos bytes], do menos ao mais significativo. */
  const campos = (...valores: [number, 2 | 4][]) => {
    const bytes = new Uint8Array(valores.reduce((soma, [, n]) => soma + n, 0));
    let i = 0;
    for (const [valor, n] of valores) for (let b = 0; b < n; b++) bytes[i++] = (valor >>> (8 * b)) & 0xFF;
    return bytes;
  };
  for (const [nome, texto] of arquivos) {
    const [titulo, dados] = [codificador.encode(nome), codificador.encode(texto)];
    const comum: [number, 2 | 4][] = [[20, 2], [0, 2], [0, 2], [0, 2], [SEM_DATA, 2], [crc32(dados), 4], [dados.length, 4], [dados.length, 4], [titulo.length, 2], [0, 2]];
    indice.push(campos([0x02014B50, 4], [20, 2], ...comum, [0, 2], [0, 2], [0, 2], [0, 4], [posicao, 4]), titulo);
    const local = campos([0x04034B50, 4], ...comum);
    partes.push(local, titulo, dados);
    posicao += local.length + titulo.length + dados.length;
  }
  const tamanhoDoIndice = indice.reduce((soma, p) => soma + p.length, 0);
  const tudo = [...partes, ...indice, campos([0x06054B50, 4], [0, 2], [0, 2], [arquivos.length, 2], [arquivos.length, 2], [tamanhoDoIndice, 4], [posicao, 4], [0, 2])];
  const saida = new Uint8Array(posicao + tamanhoDoIndice + 22);
  let onde = 0;
  for (const parte of tudo) { saida.set(parte, onde); onde += parte.length; }
  return saida;
}
