import { cnpjValido } from './nota/chave';
import { comoNome } from './nota/loja';
import { semAcento } from './nota/palavras';

/** Só letras, números e um espaço: "REND.FACIL", "PRO-LABORE" e "13º SALARIO" ficam comparáveis. */
const plano = (s: string) => semAcento(s).replace(/[^A-Z0-9]+/g, ' ').trim();

/**
 * Quem está do outro lado. Do CPF ficam os seis algarismos do meio, venha ele inteiro ou mascarado. O CNPJ fica inteiro, e
 * pode ter letras. O resto não identifica ninguém.
 */
export function documentoCurto(cru: string | null): string | null {
  const limpo = (cru ?? '').toUpperCase().replace(/[^0-9A-Z*•]/g, '');
  if (/^(.)\1*$/.test(limpo)) return null;
  // Alguns bancos completam o CPF com zeros até o tamanho de um CNPJ.
  const semZeros = /^000\d{11}$/.test(limpo) && !cnpjValido(limpo) ? limpo.slice(3) : limpo;
  const [, doCpf] = /^[\d*•X]{3}(\d{6})[\d*•X]{2}$/.exec(semZeros) ?? [];
  return doCpf ?? (/^[0-9A-Z]{12}\d{2}$/.test(limpo) ? limpo : null);
}
/** Banco e intermediário assinam o Pix de muita gente: o CNPJ deles não diz quem mandou. */
export const ehCpf = (documento: string | null) => documento?.length === 6;

const EMPRESTIMO = /\b(EMPRESTIMOS?|EMPREST|CONSIGNADO|CDC|CRED(ITO)? (PESSOAL|PESS|PARCELADO|CONSIGNADO)|CHEQUE ESPECIAL|CREDITO DO TRABALHADOR|CREDIARIO|(LIBERACAO|OPERAC\w*) DE CREDITO|DINHEIRO EMPRESTADO)\b|\bANTECIP\w*( DE| DO| DA| SAQUE)*( ANIVERSARIO| 13| 13O| DECIMO| SALAR\w*| FGTS| IR| RESTITUICAO)\b/;
/** Pró-labore também é nome de escritório. */
const NOME_DE_EMPRESA = String.raw`(?! (?:\w+ )*(?:CONTAB\w*|ASSESS\w*|CONSULT\w*|SERVIC\w*|CLINICA|MEDIC\w*|SEGUR\w*|LTDA|EIRELI)\b)`;
const SALARIO = new RegExp(String.raw`\b(SALARIOS?|SALARIAL|HOLERITE|CRED(ITO)? SAL|FOLHA (DE )?(PAGAMENTO|PAGTO|PGTO)|PRO ?LABORE${NOME_DE_EMPRESA}|(CRED(ITO)?|PAG(TO|AMENTO)?|BENEF(ICIO)?|PREV)( DE| DO)? INSS|INSS BENEF\w*|APOSENTADORIA)\b`);
const SALARIO_A_MAIS = /\b(13|13O|DECIMO|FERIAS|ADIANT\w*|ADTO?|RESCIS\w*|PLR|PPR|BONUS|GRATIF\w*|ABONO)\b/;
/** Com o verbo do banco na frente, não precisa da palavra salário. "CRED 13" pode ser o dia 13. */
const SO_A_MAIS = /^(CRED|CREDITO|PAGTO|PAGAMENTO|PGTO) (DE |DO )?(FERIAS|13O|DECIMO TERCEIRO|PLR|PPR)\b/;
const FATURA_DE_VOLTA = /\b(ESTORNO|EST|DEV|DEVOL\w*|REEMBOLSO|CANCEL\w*)\b.*\b(FATURA|PAG\w* (DE |DO )?CARTAO|CARTAO DE CREDITO)\b|\bSALDO CREDOR\b/;
const PRODUTO = String.raw`(?:APLIC\w*|CDB\w*|RDB|LCI|LCA|LIG|COFRINHOS?|CAIXINHAS?|POUP\w*|TESOURO|FUNDOS?|INVEST\w*|CONTAMAX|RENDA FIXA|DEBENTURES?|COE|PREVIDENCIA|REMUNERACAO|RENDE FACIL)`;
/** Quem decide é o verbo do banco, no começo: uma empresa pode se chamar LCA, mas não "RESGATE LCA". */
const VOLTOU = new RegExp(String.raw`^(?:(?:INT|CRED|CREDITO|CONTA REMUNERADA|ESTORNO|CANCELAMENTO|AUT\w*) )*(?:RESGATES?|RESG|RES|RSG|VENCIMENTO|VENCTO|LIQUIDACAO|BAIXA|BX) (?:.* )?${PRODUTO}\b|^(?:ESTORNO|CANCELAMENTO) (?:DE |DA )?APLIC\w*\b|^DINHEIRO (?:RETIRADO|RESERVADO)\b|\bRENDE? FACIL\b`);
const TALVEZ_VOLTOU = /\b(APLIC\w*|CDB\w*|RDB|LCI|LCA|COFRINHOS?|CAIXINHAS?|POUP|POUPANCA|TESOURO (DIRETO|SELIC|IPCA|PREFIXADO))\b|^(INT )?RESG(ATE)?\b|^ENTRADA COR\b|\bB3\b|^LIBERACAO DE DINHEIRO\b|\b(CTVM|DTVM|CCTVM|INVESTIMENTOS|CORRETORA(?!( DE)? (SEGUROS?|IMOVEIS|CAMBIO)\b))\b/;
/** Do começo ao fim só palavras do banco: "BANCO RENDIMENTO" é um banco. */
const RENDEU = /^(?:(?:CRED|CREDITO|CONTA REMUNERADA|PAGTO|PAGAMENTO) )*(?:REND|RENDIMENTOS?|RENTAB|RENTABILIDADE|REMUNERACAO(?= (?:DE |DA )?(?:APLIC|CONTA|SALDO|CDB|POUP|BASICA))|REM(?= BASICA)|JUROS(?= (?:DE |DA )?POUP))(?: (?:PAGOS?|DE|DA|DO|EM|SOBRE|S|LIQ|LIQUIDO|APLIC\w*|AUT\w*|MAIS|CDB|RDB|LCI|LCA|POUP\w*|INVEST\w*|FACIL\w*|CONTA|CORRENTE|REMUNERADA|COFRINHOS?|CAIXINHAS?|SALDO|CC|BASICA|DEPOS|A|PARTIR|DOCTO|\d+))*$/;
/** O aluguel de um fundo imobiliário também se chama rendimento, e é dinheiro novo na conta. O dividendo só no começo: há fundos com esse nome. */
const DE_FUNDO_OU_ACAO = /\b[A-Z]{4}\d{1,2}\b|\bFII?\b|\bCLIENTES\b|\bALUGUEL\b|^((CRED|CREDITO|PAGTO|PAGAMENTO) )*(DIVIDENDOS?|JUROS (S|SOBRE)( O)? CAPITAL|JCP|JSCP)\b/;

export type SinalDaEntrada = {
  /** `rendeu`: quanto a conta ou a aplicação rendeu, quase sempre centavos por dia. */
  motivo: 'emprestimo' | 'talvez-fatura' | 'guardado' | 'talvez-guardado' | 'rendeu' | null;
  /** `extra`: 13º, férias e adiantamento. É salário, mas não o do mês. */
  salario: 'do-mes' | 'extra' | null;
};

/** O que o banco diz de um dinheiro que entrou na conta. O tipo só vale mais que o texto onde o texto engana. */
export function sinalDaEntrada(texto: string, operacao: string | null): SinalDaEntrada {
  const t = plano(texto);
  const eh = (motivo: SinalDaEntrada['motivo']): SinalDaEntrada => ({ motivo, salario: null });
  const salario: SinalDaEntrada = { motivo: null, salario: SALARIO_A_MAIS.test(t) ? 'extra' : 'do-mes' };
  if (operacao === 'FOLHA_PAGAMENTO' || operacao === 'PORTABILIDADE_SALARIO') return salario;
  if (operacao === 'OPERACAO_CREDITO' || EMPRESTIMO.test(t)) return eh('emprestimo');
  if (SALARIO.test(t) || SO_A_MAIS.test(t)) return salario;
  if (FATURA_DE_VOLTA.test(t)) return eh('talvez-fatura');
  if (operacao === 'TRANSFERENCIA_SALDO_RESERVADO' || VOLTOU.test(t)) return eh('guardado');
  if (DE_FUNDO_OU_ACAO.test(t)) return eh(null);
  // O Mercado Pago dá o tipo de resgate ao que o cofrinho rendeu.
  if (RENDEU.test(t) || operacao === 'RENDIMENTO_APLIC_FINANCEIRA' || (operacao === 'RESGATE_APLIC_FINANCEIRA' && /\bREND/.test(t))) return eh('rendeu');
  if (operacao === 'RESGATE_APLIC_FINANCEIRA') return eh('guardado');
  return eh(TALVEZ_VOLTOU.test(t) ? 'talvez-guardado' : null);
}

const PORTABILIDADE = /\bPORTAB\w*\b.*\bSALAR|\bSALAR\w*\b.*\bPORTAB|^(TED |TEC )?PORTABILIDADE$/;
/** O salário que o banco repassa para outra conta da pessoa. Nunca vem com o documento de quem recebeu. */
export const levouOSalario = (texto: string, operacao: string | null) => operacao === 'PORTABILIDADE_SALARIO' || PORTABILIDADE.test(plano(texto));
const GUARDOU = new RegExp(String.raw`\bRENDE? FACIL\b|^(?:(?:SAIDA|INT|CONTA REMUNERADA|DEB|DEBITO) )*(?:APL|APLIC|APLICACAO|INVESTIMENTO)\b (?:.* )?(?:${PRODUTO}|DI|PRIVILEGE)\b`);
/** A ida tem de conhecer os mesmos produtos da volta: com um lado só de fora, a sobra erra pelo valor inteiro. */
export const guardou = (texto: string) => GUARDOU.test(plano(texto));
/** Santander e Inter escrevem assim. No Inter vem um nome depois, que pode ser o da conta de luz. */
export function pagouFatura(texto: string): 'fatura' | 'talvez-fatura' | null {
  const t = plano(texto);
  if (/^(PAGAMENTO|PAGTO|PGTO|PAG)( DE| DO)? CARTAO( DE)? CREDITO\b/.test(t)) return 'fatura';
  return /^(PAGAMENTO|PAGTO|PGTO) EFETUADO (PAGAMENTO|PAGTO|PGTO)( DE)? FATURA\b/.test(t) ? 'talvez-fatura' : null;
}

/** O CPF que o banco põe no meio do texto fica como nos comprovantes de Pix. */
export const semCpf = (texto: string) => texto.replace(/(?<![\d.])\d{3}\.?(\d{3})\.?(\d{3})-?\d{2}(?![\d/])/g, '***.$1.$2-**');

export const ehEstorno = (texto: string) => /\b(ESTORNO|DEVOL\w*|REEMBOLSO|RESSARC\w*|CASHBACK)\b/.test(plano(texto));

const QR_CODE = 'qr\\s*cod(?:e|igo)?(?:\\s+(?:est(?:[aá]tico)?|din(?:[aâ]mico)?)(?=$|[\\s|:.(-]))?';
/** O título inteiro, uma vez só: depois de "PIX RECEBIDO", a palavra DEPOSITO já é o nome de quem pagou. */
const TITULO = new RegExp(String.raw`^(?:${[
  'pix\\s*-?\\s*receb[ií]d[oa](?:\\s+pix\\s+receb[ií]do)?', 'pix\\s+(?:devolvido|devolu[cç][aã]?o?|estorno)', 'pix\\s+transf(?:er[eê]ncia)?(?:\\s+recebida)?',
  `pix\\s+${QR_CODE}`, `cr[eé]d(?:ito)?\\.?\\s+(?:de\\s+)?pix(?:\\s+chave|\\s+${QR_CODE})?`, 'cr[eé]d(?:ito)?\\.?\\s+(?:ted|tev)', 'recebimento\\s+(?:de\\s+)?pix',
  'transf(?:er[eê]ncia|\\.)?\\s+(?:pix\\s+)?recebida(?:\\s+pelo\\s+pix)?', 'transf(?:er[eê]ncia|\\.)?\\s+pix(?:\\s+recebida)?',
  '(?:ted|doc|tef|tev)(?:\\s*[-/]\\s*(?:ted|doc))?(?:\\s+\\(?recebid[ao]\\)?)?', 'reembolso\\s+recebido(?:\\s+pelo\\s+pix)?', 'dep[oó]sito(?:\\s+recebido)?', 'entrada',
].join('|')})(?=$|[\s|:.(-])`, 'i');
const SOBRA_NA_FRENTE = /^(?:[\s|:.,"“”'-]+|(?:de|rem|remetente|des|fav)(?=[\s:])|cp\s*(?::\s*\d*|(?=\s))|\d{3}\.\d{4}(?=\.|\s)|\d{2}\/\d{2}(?:\/\d{2,4})?(?=\s)|\d{2}[:h]\d{2}(?::\d{2})?(?=\s)|[*•x]{2,3}\.?\d{3}\.?\d{3}-?[*•x]{2}(?=[\s-])|\d{4,}-[\dX](?=\s)|\d{4,}(?=[\s-]))/i;
const DO_DOCUMENTO_EM_DIANTE = /\s*-?\s*(?:[*•x]{2,3}\.?\d{3}\.?\d{3}-?[*•x]{2}|\d{3}\.\d{3}\.\d{3}-\d{2}|[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}|(?<=\s)\d{11}(?:\d{3})?(?=\s|$)).*$/i;
const SOBRA_NO_FIM = /(?:\s*-?\s*docto\.?:?\s*\d+|\s+\d{2}[:h]\d{2}(?::\d{2})?|\s*\d{2}\/\d{2}(?:\/\d{2,4})?|[\s|:.,"“”'-]+)$/i;
const NAO_E_NOME = /^(?:(?:MESMA TITULARIDADE|OUTR[OA]S? (?:BANCOS?|CONTAS?|TITULARIDADE)|ENTRE CONTAS|CONTA PROPRIA|CHAVE|QR ?CODE|PIX|RECEBIDO|EM CONTA)\s?)*$/;

function tirar(texto: string, padrao: RegExp): string {
  for (let antes = ''; antes !== texto;) { antes = texto; texto = texto.replace(padrao, ''); }
  return texto;
}

/** O nome como o banco escreve. Vazio quando ele não diz quem pagou, e null quando o texto não é o de uma transferência. */
function nomeCru(texto: string): string | null {
  const inteiro = texto.normalize('NFC').replace(/\s+/g, ' ').trim();
  const titulo = TITULO.exec(inteiro);
  if (!titulo) return null;
  const nome = tirar(tirar(inteiro.slice(titulo[0].length), SOBRA_NA_FRENTE).replace(DO_DOCUMENTO_EM_DIANTE, ''), SOBRA_NO_FIM);
  return /\p{L}{2}/u.test(nome) && !NAO_E_NOME.test(plano(nome)) ? nome : '';
}
export function quemPagou(texto: string): string | null {
  const nome = nomeCru(texto);
  return nome && comoNome(nome);
}

/** Como a entrada aparece na lista. */
export function nomeDaEntrada(texto: string): string {
  const t = plano(texto);
  if (/^DEP(OSITO)?( EM| DE| ID)? (DINHEIRO|CHEQUE)\b/.test(t)) return t.includes('CHEQUE') ? 'Depósito em cheque' : 'Depósito em dinheiro';
  const nome = quemPagou(texto) ?? (comoNome(tirar(texto.replace(/\s+/g, ' ').split('|')[0]!, SOBRA_NO_FIM)) || 'Entrada');
  if (nome) return nome.slice(0, 80);
  if (t.includes('PIX')) return /DEVOL|ESTORNO/.test(t) ? 'Pix devolvido' : 'Pix recebido';
  return t.startsWith('DEP') ? 'Depósito' : 'Transferência recebida';
}

const palavrasDoNome = (nome: string) => plano(nome).split(' ').filter((p) => p && !/^(DE|DA|DO|DAS|DOS|E)$/.test(p));
/** A primeira palavra tem de ser a primeira de quem pagou, e as outras têm de aparecer. Com menos de 3 letras, o nome não prova nada. */
export function veioDe(pessoa: string, texto: string): boolean {
  // O nome cru: sem acento, o sobrenome Sá parece o "SA" de uma empresa.
  const [quero, tem] = [palavrasDoNome(pessoa), palavrasDoNome(nomeCru(texto) ?? '')];
  if ((quero[0]?.length ?? 0) < 3 || quero[0] !== tem[0]) return false;
  // O banco corta o fim: "SOUZ" serve para SOUZA, e "S" também.
  return quero.slice(1).every((p) => tem.slice(1).some((q, i, todas) => q === p || (i === todas.length - 1 && p.startsWith(q))));
}

const COBRANCA = /^(?:(?:COMPRA|PAGAMENTO)(?: NO| COM| DE)? (?:DEBITO|CREDITO)|DEBITO VISA ELECTRON(?: BRASIL)?|DEB(?:ITO)?\.? AUT(?:OM(?:ATICO)?|OMAT)?\.?(?: DE)?|DA(?= )|(?:PAGAMENTO|PAGTO|PGTO|PAG)(?: EFETUADO)?(?: DE| DO)? (?:BOLETO|TITULO|TIT|CONVENIO|CONTAS?|CONTA DE CONSUMO|QR PIX|PIX(?: QR CODE)?)(?: OUTROS BANCOS| BANCO)?|PAGTO ELETRON(?:ICO)?(?: COBRANCA)?|PIX(?: QRS| QR CODE| ENVIADO| TRANSF| ENV)?|TRANSF(?:ERENCIA)?(?: PIX)?(?: ENVIADA)?(?: PELO PIX| PIX)?|(?:TED|DOC)(?: ENVIADA)?|SAIDA|BOLETO)(?=$|[\s|:.-])/;
const ANTES_DO_NOME = /^(?:[\s|:.,*-]+|(?:DES|FAV|DE|PARA|P)(?=[\s:])|\d{3}\.\d{4}(?=\.|\s)|\d{2}\/\d{2}(?=\s)|\d{2}:\d{2}(?=\s))/;
const INTERMEDIARIO = /^(?:PAG|PG|MP|MERCADOPAGO|IFD|EC|DL|STN|ZP|HTM|EBN|PIC|SUMUP|PAYPAL|PP|ASA|ASAAS|IUGU|PAGSEGURO|CIELO|GETNET)\s?\*\s?(?=\S{3})/;
/** O que muda de uma cobrança para a outra. Quando duas servem no mesmo lugar, vale a primeira. */
const MUDA_TODO_MES = new RegExp([
  /\bDOCTO\.?:?\s*\d+/,
  /(?<!\d)\d{2}[.-]\d{2}[.-]\d{2,4}(?!\d)/,
  // Só depois destas palavras o mês por extenso é data: MARCO também é nome de gente.
  /(?<=\b(?:MENSALIDADE|MENS|REF|REFERENTE(?: A)?|MES|COMPETENCIA)(?: DE)? )(?:JANEIRO|FEVEREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)\b(?:(?: ?\/ ?| DE | )(?:20)?\d{2}\b(?![/.:-]\d))?/,
  /(?<!\d)\d{2}\/\d{4}(?!\d)/,
  /\d{2}\/\d{2}(?:\/\d{2,4})?(?!\d)/,
  // Só o mês, inteiro ou com três letras: em "MARIA 05/12" e "MARCO 05/12", o número é o dia.
  /\b(?:JAN(?:EIRO)?|FEV(?:EREIRO)?|MAR(?:CO)?|ABR(?:IL)?|MAIO?|JUN(?:HO)?|JUL(?:HO)?|AGO(?:STO)?|SET(?:EMBRO)?|OUT(?:UBRO)?|NOV(?:EMBRO)?|DEZ(?:EMBRO)?)\s?[/ ]\s?(?:20)?\d{2}\b(?![/.:-]\d)/,
  /\b\d{2}:\d{2}\b/,
  /\b\d{5,}\b/,
].map((parte) => parte.source).join('|'), 'g');
/** Quem emite ou processa, e não quem cobra. */
const SO_PROCESSA = /^(?:(?:APPLE(?: COM)?(?: BILL)?|ITUNES|GOOGLE(?: PLAY)?|TRIBUTOS?|IMPOSTOS?|COBRANCA|CHAVE|CONVENIO|(?:BANCO )?(?:ITAU(?: UNIBANCO)?|BRADESCO|SANTANDER(?: BRASIL)?|DO BRASIL|INTER|C6|BTG PACTUAL|COOPERATIVO|SICREDI|SICOOB|SAFRA|VOTORANTIM|BV)|CAIXA(?: ECONOMICA FEDERAL)?|NU PAGAMENTOS|NUBANK|MERCADO ?PAGO|PAG ?SEGURO|PAGBANK|PICPAY|PAYPAL|ASAAS(?: GESTAO FINANCEIRA)?|IUGU|PAGAR ?ME|EFI|GERENCIANET|CORA|STONE|CIELO|DLOCAL|EBANX|ADYEN)(?: (?:S A|SA|IP|INSTITUICAO DE PAGAMENTO.*))?)?$/;

/** Só o jeito de pagar, sem dizer a quem. */
const SO_O_JEITO = /^(?:(?:INT|MOB|MOBILE|PAG|PG|PAGO|PAGTO|PGTO|PAGAMENTO|TIT|TITULO|BANCO|ENVIO|ENVIAD[OA]|PIX|TED|DOC|TEV|DEB|DEBITO|CHAVE|QR|COD|CODE|QRCODE|EST|ESTATICO|DIN|DINAMICO|EFETUAD[OA]|EM|COM|CONTAS?|BOLETO|COBRANCA|SISPAG|AUTOR|\d+)(?: |$))+$/;

/** A mesma cobrança dá a mesma chave todo mês. Null quando o texto não diz quem cobra, como "PAG BOLETO". */
export function chaveDeQuemCobra(texto: string): string | null {
  const inteiro = semAcento(texto).replace(/\s+/g, ' ').trim();
  const cru = (inteiro.slice(inteiro.indexOf('|') + 1).trim() || inteiro).replace(DO_DOCUMENTO_EM_DIANTE, '').replace(MUDA_TODO_MES, ' ').replace(/\s+/g, ' ').trim();
  const nome = tirar(tirar(cru, ANTES_DO_NOME).replace(COBRANCA, ''), ANTES_DO_NOME).replace(INTERMEDIARIO, '');
  const chave = plano(nome).replace(/( (?:LTDA|EIRELI|EPP|ME|MEI|SA|S A|BR|BRA|COM|COM BR))+$/, '').trim();
  // Só com números ainda pode ser uma loja, a não ser que o banco diga antes que é um Pix ou um boleto.
  const soOJeito = SO_O_JEITO.test(chave) && !(nome === cru && /^[\d ]+$/.test(chave));
  return chave.replace(/ /g, '').length < 3 || SO_PROCESSA.test(chave) || soOJeito ? null : chave;
}
