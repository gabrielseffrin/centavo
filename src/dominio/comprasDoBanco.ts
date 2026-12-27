import { competenciaDoDia, diaNoMes, diasEntre, somarMeses, type Dia } from './datas';
import type { Centavos } from './dinheiro';
import { comoNome } from './nota/loja';
import { semAcento } from './nota/palavras';
import { somarDias } from './periodo';

/** Ficou de fora sozinha: não é gasto, é dinheiro que só mudou de lugar. */
export type MotivoDeFora = 'fatura' | 'guardado' | 'transferencia';
/** O que o banco não disse, e a pessoa precisa conferir antes de lançar. */
export type FaltaConferir = 'moeda' | 'parcelas' | 'dia' | 'pagamento' | 'talvez-fatura' | 'talvez-guardado' | 'propria' | 'emprestimo';
/** `valor`: já lançada, e o banco mudou o valor depois. */
type Motivo = MotivoDeFora | FaltaConferir | 'valor' | null;

/** Uma transação, como o banco a mostra hoje. Cada parcela é uma, e as futuras costumam vir junto com a primeira. */
export type Transacao = {
  /** Pode mudar: às vezes a Pluggy apaga a transação e cria outra igual. */
  id: string;
  tipo: 'gasto' | 'receita';
  descricao: string;
  /** Só desta parcela. */
  valor: Centavos;
  /** O dia que o banco põe na transação. Da segunda parcela em diante é o da cobrança, e muda. */
  data: Dia;
  /** Null quando o banco não diz. */
  compradaEm: Dia | null;
  parcela: number;
  parcelas: number;
  pendente: boolean;
  /** Código do ramo da loja (MCC). */
  ramo: string | null;
  /** Os quatro últimos números do cartão usado. O adicional e cada virtual têm os seus. */
  final: string | null;
  /** Só na conta: o tipo que o Open Finance dá, como PIX ou FOLHA_PAGAMENTO. */
  operacao: string | null;
  /** Só na conta: de quem está do outro lado. Do CPF, os seis algarismos do meio. */
  documento: string | null;
  motivo: Motivo;
};

/** Uma compra inteira, com todas as parcelas que vieram. */
export type CompraLida = {
  ids: string[];
  tipo: 'gasto' | 'receita';
  descricao: string;
  valor: Centavos;
  parcelas: number;
  dia: Dia;
  /** Nenhuma parcela foi cobrada ainda. */
  pendente: boolean;
  ramo: string | null;
  final: string | null;
  operacao: string | null;
  documento: string | null;
  motivo: Motivo;
};
export type CompraGravada = CompraLida & {
  id: number;
  contaId: string;
  /** A conta do banco ainda entra no app. */
  contaLigada: boolean;
  meioId: number;
  noCredito: boolean;
  situacao: 'nova' | 'lancada' | 'fora';
  /** A outra compra do banco que estava na pergunta quando a pessoa decidiu esta. */
  respondidaCom: number | null;
  /** De quem é o final: null é o dono do app, e ausente é sem resposta. */
  donoDoFinal?: number | null;
};
/** Um lançamento que ainda não está ligado a nenhuma compra do banco. */
export type Lancado = {
  id: number; meioId: number; tipo: 'gasto' | 'receita'; descricao: string; valor: Centavos; parcelas: number; data: Dia; donoId?: number | null;
  /** O salário, ou outra entrada fixa, que a pessoa confirmou. */
  entradaFixaId?: number | null;
  /** A conta fixa que ele paga. */
  contaFixaId?: number | null;
};

export const ficaDeFora = (motivo: Motivo) => motivo === 'fatura' || motivo === 'guardado' || motivo === 'transferencia';

/** Pode vir colada em um nome que já termina em número: "LOJA 4501/06" é a primeira de seis na LOJA 45. */
export const PARCELA_NO_FIM = /(?<!\/)((?<!\d)\d|\d{2})\/(\d{1,2})(?=\s*$|\s+\D*$)/;
const NO_FIM = new RegExp(String.raw`(?:\s+(?:de|parc(?:ela)?))?\s*${PARCELA_NO_FIM.source}`, 'i');
export const semParcela = (descricao: string) => descricao.replace(NO_FIM, '').trim();
export const chaveDoNome = (nome: string) => semAcento(semParcela(nome)).replace(/[^A-Z0-9]/g, '');

/** O banco corta o nome da loja, e nem sempre no mesmo lugar. */
export function mesmoNome(a: string, b: string): boolean {
  const [x, y] = [chaveDoNome(a), chaveDoNome(b)];
  return x !== '' && y !== '' && (x.startsWith(y) || y.startsWith(x));
}

/** À vista, o valor é exato. Parcelada, a sobra de centavos de uma parcela se multiplica quando só ela é conhecida. */
export const mesmoValor = (a: Centavos, b: Centavos, parcelas: number) => Math.abs(a - b) <= parcelas * (parcelas - 1);
const distancia = (a: Dia, b: Dia) => Math.abs(diasEntre(a, b));
/** O dia calculado pela parcela pode estar uma fatura inteira à frente do verdadeiro. */
const FOLGA_DO_CALCULADO = 45;
/** Quanto a cobrança de uma mesma parcela pode mudar de dia. A do mês seguinte já é outra. */
const FOLGA_DA_COBRANCA = 40;
/** Entre compras com menos dias de diferença que isto, o final decide melhor que o dia calculado. A do mês seguinte é outra. */
const DO_MESMO_MES = 25;
/** Câmbio, gorjeta e corrida ajustada mudam o valor depois. */
const valorPerto = (a: Centavos, b: Centavos) => Math.abs(a - b) <= a * 0.15;

const mesesAntes = (dia: Dia, meses: number): Dia => diaNoMes(somarMeses(competenciaDoDia(dia), -meses), Number(dia.slice(8)));
const diaCalculado = (t: Transacao) => t.compradaEm ?? mesesAntes(t.data, t.parcela - 1);

const outroFinal = (a: { final: string | null }, b: { final: string | null }) => a.final !== null && b.final !== null && a.final !== b.final;

function ehDaCompra(t: Transacao, grupo: Transacao[]): boolean {
  const [outra] = grupo as [Transacao];
  if (t.tipo !== outra.tipo || t.parcelas !== outra.parcelas || Math.abs(t.valor - outra.valor) > t.parcelas - 1) return false;
  // Só à vista: em uma parcelada, o banco pode ter trocado o cartão no meio, e as próximas parcelas vêm com o final novo.
  if (t.parcelas === 1 && outroFinal(t, outra)) return false;
  // A primeira parcela é do cartão em que se comprou: a mesma parcelada em dois cartões são duas compras.
  if (t.parcela === 1 && grupo.some((p) => p.parcela === 1 && outroFinal(t, p))) return false;
  const nome = mesmoNome(t.descricao, outra.descricao);
  const sabemODia = t.compradaEm !== null && outra.compradaEm !== null;
  if (distancia(diaCalculado(t), diaCalculado(outra)) > (!sabemODia ? FOLGA_DO_CALCULADO : t.parcelas > 1 ? 1 : 0)) return false;
  const repetidas = grupo.filter((p) => p.parcela === t.parcela);
  if (repetidas.length === 0) return nome || sabemODia;
  // Ao entrar na fatura, a parcela pode voltar com outro código, e a versão pendente continuar vindo.
  return nome && repetidas.length === 1 && repetidas[0]!.pendente !== t.pendente && distancia(repetidas[0]!.data, t.data) <= FOLGA_DA_COBRANCA;
}

function juntar(grupo: Transacao[]): CompraLida {
  const emOrdem = [...grupo].sort((a, b) => a.parcela - b.parcela || Number(a.pendente) - Number(b.pendente));
  const [primeira] = emOrdem as [Transacao];
  const valores = new Map([...emOrdem].reverse().map((t) => [t.parcela, t.valor]));
  const outra = emOrdem.find((t) => t.parcela > 1)?.valor ?? primeira.valor;
  const inteira = valores.size === primeira.parcelas;
  const comDia = emOrdem.find((t) => t.compradaEm);
  const motivos = emOrdem.map((t) => t.motivo);
  return {
    ids: grupo.map((t) => t.id),
    tipo: primeira.tipo,
    descricao: primeira.parcelas > 1 ? semParcela(primeira.descricao) || primeira.descricao : primeira.descricao,
    valor: inteira ? [...valores.values()].reduce((a, b) => a + b) : (valores.get(1) ?? outra) + outra * (primeira.parcelas - 1),
    parcelas: primeira.parcelas,
    dia: comDia?.compradaEm ?? diaCalculado(primeira),
    pendente: grupo.every((t) => t.pendente),
    ramo: emOrdem.find((t) => t.ramo)?.ramo ?? null,
    final: emOrdem.find((t) => t.final)?.final ?? null,
    operacao: primeira.operacao,
    documento: primeira.documento,
    motivo: motivos.find(Boolean) ?? (comDia ? null : 'dia'),
  };
}

/** O banco não diz quais parcelas são da mesma compra: quem diz é o valor, o total de parcelas e o dia da compra. */
export function agrupar(transacoes: Transacao[]): CompraLida[] {
  const grupos: Transacao[][] = [];
  // Só pode ser da mesma compra o que tem estes iguais. Procurar em todos os grupos pesa com um ano de compras.
  const porChave = new Map<string, Transacao[][]>();
  // As que não dizem o dia da compra procuram, por último, um grupo já formado. Da mais antiga para a mais nova, ou a
  // mensalidade de outubro tomaria o lugar da de setembro.
  const emOrdem = [...transacoes].sort((a, b) =>
    Number(!a.compradaEm) - Number(!b.compradaEm) || a.parcela - b.parcela || diasEntre(b.data, a.data));
  for (const t of emOrdem) {
    const longe = (g: Transacao[]) => distancia(diaCalculado(g[0]!), diaCalculado(t));
    const chave = `${t.tipo} ${t.parcelas} ${t.parcelas > 1 ? '' : t.valor}`;
    const candidatos = porChave.get(chave) ?? [];
    porChave.set(chave, candidatos);
    const porPerto = candidatos.filter((g) => ehDaCompra(t, g)).sort((a, b) => longe(a) - longe(b));
    // A mesma parcelada, uma de cada pessoa: o final diz de qual é esta parcela. Mas a mensalidade do mês seguinte também
    // pode ter o mesmo final, quando o banco troca o cartão, e aí quem decide é o dia.
    const doMesmoFinal = (g: Transacao[]) => t.final !== null && longe(g) - longe(porPerto[0]!) < DO_MESMO_MES && g.some((p) => p.final === t.final);
    const servem = [...porPerto.filter(doMesmoFinal), ...porPerto.filter((g) => !doMesmoFinal(g))];
    const grupo = servem.find((g) => mesmoNome(g[0]!.descricao, t.descricao)) ?? servem[0];
    if (grupo) { grupo.push(t); continue; }
    const novo = [t];
    grupos.push(novo);
    candidatos.push(novo);
  }
  return grupos.map(juntar);
}

/**
 * Qual compra gravada é cada uma das que vieram: pelo código ou, se ele mudou, pelo que ela é. Uma para uma: duas
 * passagens de ônibus iguais no mesmo dia são duas. À vista, o dia tem de ser o mesmo, ou a de hoje sumiria dentro da de
 * ontem, e uma gravada antes de `desde` não estava na pergunta ao banco. O final só desempata: ele muda quando o banco
 * troca o cartão, e o que a pessoa já decidiu não pode voltar por isso.
 */
export function reconhecer<G extends CompraGravada>(vindas: CompraLida[], gravadas: G[], desde: Dia): Map<CompraLida, G> {
  const achadas = new Map<CompraLida, G>();
  // Uma já tratada vale mais que uma nova: a decisão da pessoa não pode se perder.
  const livres = new Set([...gravadas].sort((a, b) => Number(a.situacao === 'nova') - Number(b.situacao === 'nova')));
  const procurar = (serve: (vinda: CompraLida, gravada: G) => boolean) => {
    for (const vinda of vindas) {
      const gravada = achadas.has(vinda) ? undefined : [...livres].find((g) => serve(vinda, g));
      if (!gravada) continue;
      achadas.set(vinda, gravada);
      livres.delete(gravada);
    }
  };
  procurar((v, g) => v.ids.some((id) => g.ids.includes(id)));
  const parecida = (folga: number, peloNome: boolean) => (v: CompraLida, g: G) =>
    v.tipo === g.tipo && v.parcelas === g.parcelas && mesmoValor(v.valor, g.valor, v.parcelas) && (g.parcelas > 1 || g.dia >= desde)
    && distancia(v.dia, g.dia) <= (v.motivo === 'dia' || g.motivo === 'dia' ? FOLGA_DO_CALCULADO : v.parcelas > 1 ? folga : 0)
    && (peloNome ? mesmoNome(v.descricao, g.descricao) : v.parcelas > 1);
  for (const mesmoFinal of [true, false]) {
    for (const folga of [0, 1]) procurar((v, g) => (!mesmoFinal || (v.final !== null && v.final === g.final)) && parecida(folga, true)(v, g));
  }
  procurar(parecida(1, false));
  return achadas;
}

/**
 * Compras que a pessoa já tinha lançado, à mão ou pela foto. Só liga no mesmo dia e quando não há outra possível: o resto
 * vira pergunta. As que não são novas entram só como outras possíveis, para uma dúvida aberta não se resolver sozinha.
 */
export function ligarIguais(compras: CompraGravada[], lancados: Lancado[]): Map<number, number> {
  const ligadas = new Map<number, number>();
  const livres = new Set(lancados);
  for (const peloNome of [true, false]) {
    const serve = (c: CompraGravada, l: Lancado) =>
      c.motivo !== 'moeda' && c.meioId === l.meioId && c.tipo === l.tipo && c.parcelas === l.parcelas && mesmoValor(c.valor, l.valor, c.parcelas)
      && (c.motivo === 'dia' ? peloNome && distancia(c.dia, l.data) <= FOLGA_DO_CALCULADO : c.dia === l.data)
      && (!peloNome || mesmoNome(c.descricao, l.descricao));
    for (let mudou = true; mudou;) {
      mudou = false;
      for (const compra of compras) {
        if (compra.situacao !== 'nova' || ligadas.has(compra.id)) continue;
        const possiveis = [...livres].filter((l) => serve(compra, l));
        const rivais = possiveis[0] ? compras.filter((c) => !ligadas.has(c.id) && serve(c, possiveis[0]!)).length : 0;
        // Dois cafés iguais no mesmo dia, dos dois lados: tanto faz qual é qual, a não ser que cada um seja de uma pessoa.
        if (possiveis.length === 0 || possiveis.length !== rivais || (rivais > 1 && compra.motivo === 'dia')) continue;
        // A conta fixa aprende o nome do que for ligado a ela: só o valor e o dia não bastam.
        if (!peloNome && possiveis.some((l) => l.contaFixaId)) continue;
        const doDono = possiveis.find((l) => (l.donoId ?? null) === (compra.donoDoFinal ?? null));
        // Um lançamento de cada pessoa, e nenhum é de quem usa este final, ou ninguém disse quem é: só a pessoa sabe qual é qual.
        const variosDonos = possiveis.some((l) => (l.donoId ?? null) !== (possiveis[0]!.donoId ?? null));
        if (variosDonos && (!doDono || compra.donoDoFinal === undefined) && compras.some((c) => outroFinal(c, compra) && serve(c, possiveis[0]!))) continue;
        const escolhido = doDono ?? possiveis[0]!;
        ligadas.set(compra.id, escolhido.id);
        livres.delete(escolhido);
        mudou = true;
      }
    }
  }
  return ligadas;
}

/**
 * O que pode ser a mesma compra, para perguntar: mesmo valor por perto, talvez no cartão errado ou sem as parcelas, ou o
 * mesmo cartão com valor um pouco diferente, como a gorjeta que não estava na nota.
 */
export function parecidos(compra: CompraGravada, lancados: Lancado[]): Lancado[] {
  if (compra.motivo === 'moeda') return [];
  const folga = compra.motivo === 'dia' ? FOLGA_DO_CALCULADO : 3;
  const [de, ate] = [somarDias(compra.dia, -folga), somarDias(compra.dia, folga)];
  const igual = (l: Lancado) => mesmoValor(compra.valor, l.valor, compra.parcelas);
  return lancados.filter((l) => l.data >= de && l.data <= ate && l.tipo === compra.tipo && (igual(l)
      || (l.meioId === compra.meioId && distancia(compra.dia, l.data) <= 1 && valorPerto(compra.valor, l.valor))))
    .sort((a, b) => Number(igual(b)) - Number(igual(a)) || distancia(compra.dia, a.data) - distancia(compra.dia, b.data)).slice(0, 3);
}

/** Não disputa nada com as outras: não é gasto, ou a pessoa já disse que é a repetição de outra. */
export const descartada = (c: CompraGravada) => c.situacao === 'fora' && (ficaDeFora(c.motivo) || c.respondidaCom !== null);
const mesmaLoja = (a: CompraGravada, b: CompraGravada) => a.tipo === b.tipo && mesmoNome(nomeDaLoja(a.descricao), nomeDaLoja(b.descricao));

/**
 * Ao ser cobrada, a compra pode voltar com outro código e outro valor, e a pendente continuar vindo. Duas com a mesma
 * situação são duas compras, e a cobrada nunca é de antes da pendente: o almoço de todo dia não vira pergunta.
 */
function outraVersao(compra: CompraGravada, o: CompraGravada): boolean {
  if (o.meioId !== compra.meioId || o.pendente === compra.pendente || o.parcelas !== compra.parcelas) return false;
  // Cada um no seu cartão: são duas compras.
  if (compra.donoDoFinal !== undefined && o.donoDoFinal !== undefined && compra.donoDoFinal !== o.donoDoFinal) return false;
  // Se nenhuma das duas foi tratada, a dúvida fica na pendente, que é a que vai sumir.
  if (!compra.pendente && o.situacao === 'nova') return false;
  const [pendente, cobrada] = compra.pendente ? [compra, o] : [o, compra];
  const dias = diasEntre(pendente.dia, cobrada.dia);
  return dias >= 0 && dias <= DIAS_DA_MESMA && (pendente.motivo === 'moeda' || valorPerto(cobrada.valor, pendente.valor));
}

/**
 * A mesma compra em duas contas do banco: o cartão com débito e crédito no mesmo plástico pode mostrá-la nas duas, e quem
 * reconecta o banco sem tirar a conexão antiga vê tudo de novo.
 */
function repetida(compra: CompraGravada, o: CompraGravada): boolean {
  const outroMeio = o.meioId !== compra.meioId;
  if (o.contaId === compra.contaId || !mesmoValor(o.valor, compra.valor, compra.parcelas) || distancia(o.dia, compra.dia) > DIAS_DA_MESMA) return false;
  // Dois cartões de crédito em uso: o mesmo café em cada um são dois cafés. Já a mesma parcelada é de um cartão que foi
  // trocado, e o que falta pagar passou para o novo.
  if (outroMeio && o.contaLigada && o.noCredito && compra.noCredito && compra.parcelas === 1) return false;
  return o.situacao === 'lancada' || (o.situacao === 'nova' ? o.id < compra.id : !outroMeio || !o.contaLigada);
}

/** Quantos dias, para cada lado, separam no máximo duas que podem ser a mesma. */
const DIAS_DA_MESMA = 1;

/** Para `mesmaNoBanco` comparar cada compra só com as vizinhas dela: todas com todas trava o app com poucas centenas. */
export function vizinhas<G extends CompraGravada>(todas: G[]): (compra: CompraGravada) => G[] {
  const porDia = new Map<Dia, G[]>();
  for (const c of todas) porDia.set(c.dia, [...(porDia.get(c.dia) ?? []), c]);
  const dias = Array.from({ length: 2 * DIAS_DA_MESMA + 1 }, (_, i) => DIAS_DA_MESMA - i);
  return ({ dia }) => dias.flatMap((n) => porDia.get(somarDias(dia, n)) ?? []);
}

/**
 * Outra compra do banco que parece ser a mesma que esta. A que a pessoa já comparou não conta: se a pergunta passasse para
 * a outra, quem respondesse igual às duas acabaria com a compra inteira de fora.
 */
export function mesmaNoBanco<G extends CompraGravada>(compra: CompraGravada, todas: G[]): { outra: G; versao: boolean } | null {
  // O nome por último: limpar os dois é, de longe, o que mais pesa.
  const procurar = (serve: typeof repetida) => todas.find((o) => o.id !== compra.id && !descartada(o)
    && o.respondidaCom !== compra.id && compra.respondidaCom !== o.id && serve(compra, o) && mesmaLoja(compra, o));
  const versao = procurar(outraVersao);
  const outra = versao ?? procurar(repetida);
  return outra ? { outra, versao: outra === versao } : null;
}

/** O título que o banco põe antes do nome, na conta. */
const TITULO = /^(?:compra (?:no |com )?d[ée]bito|pagamento (?:de|com) (?:qr )?pix(?: qr code)?|pix enviado|pagamento de boleto|d[ée]bito autom[áa]tico|sa[íi]da)\s+(?=\S)/i;
/** Quem processou o pagamento no lugar da loja. */
const INTERMEDIARIO = /^(?:pag|pg|mp|mercadopago|ifd|ec|dl|stn|zp|htm|ebn|pic|sumup)\s?\*\s?(?=\S{3})/i;

export function nomeDaLoja(descricao: string): string {
  const nome = semParcela(descricao).replace(TITULO, '').replace(INTERMEDIARIO, '').replace(/\s*\*+\s*/g, ' ').replace(/\s+(?:BR|BRA)$/, '').trim();
  return (comoNome(nome) || descricao).slice(0, 80);
}
