import { cnpjValido } from './chave';
import { ehDaMaquininha } from './documento';
import { lido, perguntar, type Leitura } from './leitura';
import { fileira, semAcento, tem, type Fileira } from './palavras';
import { consertar, quantias } from './quantias';

const CNPJ = /([0-9A-Z]{2})\W?([0-9A-Z]{3})\W?([0-9A-Z]{3})\W{1,2}([0-9A-Z]{4})\W{1,2}([0-9OISB]{2})(?!\d)/;
const SOCIEDADE = /[\s,.-]*\b(LTDA|EIRELI|EPP|ME|MEI|S[./]?A|LT)\b\.?/gi;
/** "Filial 12", mas não "Loja 3 Irmãos". */
const FILIAL = /[\s,.-]*\b(FILIAL|LOJA|UNIDADE)\W{0,3}(N\W{0,3})?\d+(?!\d|\s\p{L}).*$/iu;
const NAO_E_NOME = [
  'DOCUMENTO AUXILIAR', 'NOTA FISCAL', 'CUPOM FISCAL', 'EXTRATO', 'CNPJ', 'CPF', 'CEP', 'BAIRRO', 'ENDERECO', 'FONE',
  'CONTINGENCIA', 'COMPROVANTE', 'VIA CLIENTE', 'PENDENTE DE AUTORIZACAO', 'CREDITO', 'DEBITO', 'EXIJA', 'COMPRA', 'TOTAL', 'RECIBOS',
  'DEMONSTRACAO', 'VISA', 'MASTERCARD', 'ELO', 'HIPERCARD', 'AMEX', 'AMERICAN EXPRESS', 'MAESTRO', 'DINERS',
  'VOLTE SEMPRE', 'OBRIGADO', 'APROVADA', 'TRANSACAO', 'CHAVE DE ACESSO', 'PAGAMENTO', 'PROTOCOLO', 'PREFERENCIA',
];
/** "Cielo Lio" é a maquininha, mas "Rede Boa Esquina" é uma loja. */
const MAQUININHA = /^(CIELO|GETNET|PAGBANK|PAGSEGURO|MERCADO ?PAGO|SUMUP|INFINITEPAY|SAFRAPAY)|^(STONE|REDE|VERO|TON( T\d)?|REDECARD|SIPAG|PAGO|MASTER)$/;
const ROTULO = /^(CAIXA|OPERADOR|ATENDENTE|VENDEDOR|GARCOM|DINHEIRO|TROCO)\b|^(CLIENTE|NOME|CONSUMIDOR|COMPRADOR|PAGADOR|PACIENTE|DE)\s*:/;
/** Bairro em cima da cidade, e palavras de slogan. */
const NAO_SOZINHO = /^\W*(JARDIM|JD|VILA|CENTRO)\b|\b(MELHOR|SEMPRE|QUALIDADE|VOCE|SUA|DESDE)\b/;
const RUA = /^(R|RUA|AV|AVN|AVENIDA|ALAMEDA|ROD|RODO[UV]IA|PRACA|PC|ESTRADA|TRAVESSA|QUADRA|SQN)\b/;
const ENDERECO = /^(IE|IM)\b|S\s?\/\s?N\b|\bKM\b|\d{3}|\b(IE|I\.E\.)\s*:/;
const TERMINA_EM_UF = /[-/ ](AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)$/;

/** Um caractere errado reprova nos dígitos verificadores; por isso consertar O e 0 aqui é seguro. */
function lerCnpj({ texto: cru }: Fileira): { cnpj: string | null; resto: string } | null {
  const achados = [cru, cru.replace(/\|/g, '1').replace(/(?<=\d) (?=\d)/g, '')].flatMap((texto) => {
    const m = CNPJ.exec(texto.toUpperCase());
    if (!m || texto.replace(/\D/g, '').length < 6) return [];
    const escrito = m.slice(1, 6).join('');
    return [{ cnpj: [escrito, consertar(escrito)].find(cnpjValido) ?? null, resto: texto.slice(m.index + m[0].length) }];
  });
  return achados.find((a) => a.cnpj) ?? achados[0] ?? null;
}

/** "MeAar" e "rRÖr1CA" são restos de texto mal lido, ou de outro papel que apareceu na foto. */
function pareceResto(trecho: string): boolean {
  const viradas = trecho.match(/\p{Ll}(?=\p{Lu})/gu)?.length ?? 0;
  return viradas * 5 >= trecho.replace(/\P{L}/gu, '').length || /\p{L}\d\p{L}|^\d+\p{L}/u.test(trecho);
}

function pareceNome(trecho: string): boolean {
  const limpo = semAcento(trecho.replace(FILIAL, '')).trim();
  const letras = limpo.replace(/[^A-Z]/g, '').length;
  return letras >= 3 && letras >= limpo.replace(/\s/g, '').length * 0.6 && !quantias(trecho).length &&
    !RUA.test(limpo) && !ROTULO.test(limpo) && !ENDERECO.test(limpo) && !TERMINA_EM_UF.test(limpo) &&
    !MAQUININHA.test(limpo) && !ehDaMaquininha(fileira(trecho)) && !tem(fileira(trecho), ...NAO_E_NOME);
}

export const comoNome = (trecho: string) => trecho.replace(/\s{2,}.*$/, '').replace(FILIAL, '').replace(SOCIEDADE, '').replace(/[\s,.:-]+$/, '').replace(/^[^\p{L}\d]+/u, '').trim()
  .toLocaleLowerCase('pt-BR')
  .replace(/(^|\s)(\p{L})/gu, (_, antes: string, letra: string) => antes + letra.toLocaleUpperCase('pt-BR'))
  .replace(/\s(De|Da|Do|Das|Dos|E)(?=\s)/g, (p) => p.toLowerCase());

/** O CNPJ marca onde fica o nome: na mesma linha, à direita, ou nas três linhas de cima. */
export function lerLoja(fs: Fileira[], cnpjDaChave: string | null): { loja: Leitura<string>; cnpj: string | null } {
  let posicao = -1;
  let achado: ReturnType<typeof lerCnpj> = null;
  for (const [i, f] of fs.entries()) {
    if (tem(f, 'CONSUMIDOR', 'DESTINATARIO', 'TOMADOR', 'CREDENCIADORA')) continue;
    achado = lerCnpj(f);
    if (achado) { posicao = i; break; }
  }
  const cnpj = cnpjDaChave ?? achado?.cnpj ?? null;
  if (!achado) {
    const doAlto = fs.slice(0, 4).map((f) => f.texto).filter((t) => pareceNome(t) && !pareceResto(t));
    // Sozinho no alto pode ser bairro, aviso ou a marca da maquininha: só o endereço logo abaixo mostra que é o nome.
    const endereco = fs.findIndex((f) => RUA.test(f.limpa.trim()) || TERMINA_EM_UF.test(f.limpa.trim()));
    const ehNome = doAlto.length === 1 && fs[endereco - 1]?.texto === doAlto[0] && !NAO_SOZINHO.test(semAcento(doAlto[0]!));
    return { loja: ehNome ? lido(comoNome(doAlto[0]!), false, 'nome no alto do papel') : perguntar(doAlto.length ? 'não tenho certeza do nome da loja' : 'não achei o nome da loja', doAlto.map(comoNome)), cnpj };
  }
  const acima = fs.slice(Math.max(0, posicao - 3), posicao).reverse().map((f) => f.texto);
  // Razão social que não coube na linha: "FARMACIA" e, embaixo, "E DROGARIA TAL SA".
  const seguinte = fs[posicao + 1]?.texto ?? '';
  const quebrado = /^[EI|]\s+\p{L}/iu.test(seguinte) && seguinte.replace(SOCIEDADE, '') !== seguinte && pareceNome(achado.resto) && pareceNome(seguinte);
  const daLinha = quebrado ? `${achado.resto.trim()} E${seguinte.slice(1)}` : achado.resto;
  const possiveis = [daLinha, ...acima].flatMap((t) => t.split(/\s{3,}/)).filter(pareceNome);
  const nomes = [...possiveis.filter((n) => !pareceResto(n)), ...possiveis.filter(pareceResto)];
  // Com dois nomes, o que não traz "LTDA" costuma ser o nome fantasia.
  const nome = quebrado ? nomes[0] : nomes.find((n) => n.replace(SOCIEDADE, '') === n) ?? nomes[0];
  return { loja: nome ? lido(comoNome(nome), false, 'nome junto ao CNPJ') : perguntar('não achei o nome da loja'), cnpj };
}
