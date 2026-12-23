import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import type { DadosDoLancamento } from '@/dados/repositorio';
import type { Leitura, LinhaLida, NotaLida } from '@/dominio/nota';
import { emFileiras, giroDoPapel } from '@/dominio/nota/fileiras';

/*
 * Só no "Centavo (teste)": quando a leitura sai errada, a pessoa pode enviar o texto do papel para
 * a regra ser corrigida. Nada sai sozinho, e a foto nunca vai.
 */

/** Fica na memória: compartilhar tranca o app, e some se o Android o encerrar. */
let ultima: { linhas: LinhaLida[]; nota: NotaLida } | null = null;

export function lembrarLeitura(linhas: LinhaLida[], nota: NotaLida): void {
  ultima = { linhas, nota };
}

/** O leitor erra pontos e letras: na dúvida, esconde. CNPJ, valor e data precisam continuar legíveis. */
function esconder(s: string): string {
  if (s.replace(/\D/g, '').length >= 24 && !/[a-z]{4}/i.test(s)) return '[chave]';
  // O, Q, I, l, S, B e Z são algarismos mal lidos. Um número de nota seguido de data ou valor não é CPF.
  return s
    .replace(/(?:(?<!\w)[\dOQIlSBZ]{4}[\s.-]*){3,}|[\dOQIlSBZ]{20,}/g, '[chave] ')
    .replace(/(\b(?:CPF|GPF|CPE)\b\W*).*$/i, '$1[escondido]')
    .replace(/((?:cliente|telefone|fone|whats\w*|nome|consumidor|paciente|comprador)\s*:).*$/i, '$1 [escondido]')
    .replace(/(?<!\d)[\dOQIlSBZ]{3}[\s.,:]{0,2}[\dOQIlSBZ]{3}[\s.,:]{0,2}[\dOQIlSBZ]{3}[\s.,:/–-]{0,3}[\dOQIlSBZ]{2}(?!\w|(?<=\s..)[.,/-]\d)/g, '[CPF]')
    .replace(/([*•·.…xXkK#]{2,}[\s.:,-]*)\d{2}\s?\d{2}(?!\d|[.,/-]\d)/g, '$1[final]')
    .replace(/((?:final|cart[aã]o|terminad|d[ií]gitos|visa|master|\belo\b)\D{0,25})\d{4}(?!\d|[.,/-]\d)/gi, '$1[final]');
}

/** O nome da pessoa vem logo abaixo do CPF, às vezes com um traço na frente. A chave quebra em duas ou três linhas. */
const semVizinhos = (linhas: string[]) => linhas.map((l, i) => {
  const perto = `${linhas[i - 1]}\n${linhas[i + 1]}`;
  if (/[CG]PF\W*escondido/.test(perto) && !/\d|:/.test(l) && l.trim().split(/\s+/).length >= 2) return '[nome?]';
  return perto.includes('[chave]') && /^[\dOQIlSBZ\s]+$/.test(l) ? '[chave]' : l;
});

const leitura = (l: Leitura<unknown>) =>
  'candidatos' in l ? `PERGUNTA (${l.porque}) ${JSON.stringify(l.candidatos)}` : `${String(l.valor)} (${l.porque}${l.confirmado ? ', confirmado' : ''})`;

function medidas(linhas: LinhaLida[]): string {
  const alturas = linhas.map(({ cantos: [a, , , d] }) => Math.hypot(d[0] - a[0], d[1] - a[1])).sort((a, b) => a - b);
  const { quarto, resto } = giroDoPapel(linhas);
  const pontos = linhas.flatMap((l) => l.cantos);
  return `${linhas.length} trechos, letra ${Math.round(alturas[alturas.length >> 1] ?? 0)} px, giro ${quarto}+${resto.toFixed(1)}, `
    + `até ${Math.max(...pontos.map((p) => p[0]))} x ${Math.max(...pontos.map((p) => p[1]))}`;
}

/** `corrigido`: como a pessoa deixou o lançamento, para comparar com o que foi lido. */
export function escreverRelatorio(linhas: LinhaLida[], nota: NotaLida, corrigido: DadosDoLancamento): string {
  return [
    `${nota.documento}, compra feita: ${nota.compraFeita}, forma: ${nota.forma}, final do cartão: ${nota.finalDoCartao ? 'lido' : 'não'}`,
    medidas(linhas),
    `total: ${leitura(nota.total)} -> ${corrigido.valor}`,
    `data: ${leitura(nota.data)} -> ${corrigido.data}`,
    `parcelas: ${leitura(nota.parcelas)} -> ${corrigido.parcelas}`,
    `loja: ${leitura(nota.loja)}`,
    ...semVizinhos(emFileiras(linhas).map(esconder)).map((f) => `  | ${f}`),
    // A posição de cada trecho, sem o texto: serve para acertar a junção das linhas em papel curvo.
    ...linhas.map((l) => `  # ${l.cantos.flat().map(Math.round).join(',')} ${l.texto.length}${/^\W*-?\d{1,6}[.,]\d{2}\W*$/.test(l.texto) ? ` ${l.texto}` : ''}`),
  ].join('\n');
}

const arquivo = () => new File(Paths.cache, 'leitura-da-nota.txt');

/** Compartilhar tranca o app: ao entrar de novo, o outro app já leu o arquivo. Apaga também o que versões anteriores deixaram. */
export function apagarRelatorio(): void {
  for (const item of Paths.cache.list()) {
    if (item instanceof File && item.name.endsWith('.txt')) item.delete();
  }
}

export async function enviarLeitura(corrigido: DadosDoLancamento): Promise<void> {
  if (!ultima) throw new Error('A leitura não está mais na memória. Fotografe de novo.');
  apagarRelatorio();
  arquivo().create();
  await arquivo().write(escreverRelatorio(ultima.linhas, ultima.nota, corrigido));
  await shareAsync(arquivo().uri, { mimeType: 'text/plain' });
}
