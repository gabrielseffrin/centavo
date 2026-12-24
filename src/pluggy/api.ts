import { fetch } from 'expo/fetch';
import { PARCELA_NO_FIM, type Transacao } from '@/dominio/comprasDoBanco';
import type { Dia } from '@/dominio/datas';
import { MAXIMO_DE_PARCELAS } from '@/dominio/dinheiro';
import { semAcento } from '@/dominio/nota/palavras';

/** O mesmo de `app.config.ts`: o Android barra qualquer outro. */
export const ENDERECO = 'https://api.pluggy.ai';
export const ESPERA_MS = 20_000;

/**
 * Sem `no-store`, o Android gravaria a resposta em uma pasta do app, fora do banco cifrado. E a chave de
 * acesso não pode seguir para outro endereço, nem ficar em cookie.
 */
export const SEM_RASTRO = { headers: { 'Cache-Control': 'no-store' }, credentials: 'omit', redirect: 'error' } as const;

export type Chaves = { clientId: string; clientSecret: string };

const FALHAS = {
  'sem-rede': 'A Pluggy não respondeu. Confira a internet e tente de novo.',
  chaves: 'A Pluggy não aceitou estas chaves. Confira se copiou as duas inteiras. Se depois você gerou outra Client Secret, só a nova vale.',
  vencida: 'A Client Secret venceu. Gere outra no site da Pluggy e troque aqui.',
  desligado: 'O acesso via API está desligado no site da Pluggy.',
  'nao-achou': 'A Pluggy não achou esta conexão. Confira o código e se ela está marcada em Acesso via API.',
  'muitos-pedidos': 'Muitos pedidos seguidos. Espere um minuto e tente de novo.',
  recusou: 'A Pluggy está com problemas agora. Tente mais tarde.',
} as const;

/** Mensagens fixas: nada do que a Pluggy responde pode ir parar em um relatório de erro. */
export class FalhaDaPluggy extends Error {
  constructor(readonly motivo: keyof typeof FALHAS) {
    super(FALHAS[motivo]);
  }
}

type Campos = Record<string, unknown>;
const campos = (valor: unknown): Campos => (typeof valor === 'object' && valor !== null ? (valor as Campos) : {});
const texto = (valor: unknown): string | null => (typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null);
const momento = (valor: unknown): Date | null => {
  const data = new Date(texto(valor) ?? NaN);
  return Number.isNaN(data.getTime()) ? null : data;
};

const numero = (valor: unknown): number | null => (typeof valor === 'number' && Number.isFinite(valor) ? valor : null);

async function pedir(caminho: string, cabecalhos: Record<string, string>, corpo?: object): Promise<{ status: number; dados: Campos }> {
  const cancelamento = new AbortController();
  const relogio = setTimeout(() => cancelamento.abort(), ESPERA_MS);
  try {
    const resposta = await fetch(ENDERECO + caminho, {
      ...SEM_RASTRO,
      method: corpo ? 'POST' : 'GET',
      headers: { ...SEM_RASTRO.headers, ...cabecalhos },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: cancelamento.signal,
    });
    // Uma resposta boa que chega cortada é falha de rede, e não uma resposta vazia.
    return { status: resposta.status, dados: campos(await resposta.json().catch((erro) => { if (resposta.status === 200) throw erro; })) };
  } catch {
    throw new FalhaDaPluggy('sem-rede');
  } finally {
    clearTimeout(relogio);
  }
}

/** Troca as chaves por uma de sessão, que vale duas horas e fica só na memória. */
export async function abrirSessao({ clientId, clientSecret }: Chaves): Promise<string> {
  const { status, dados } = await pedir('/auth', { 'Content-Type': 'application/json' }, { clientId, clientSecret });
  const sessao = texto(dados.apiKey);
  if (status === 200 && sessao) return sessao;
  if (status === 429) throw new FalhaDaPluggy('muitos-pedidos');
  if (dados.codeDescription === 'CLIENT_SECRET_EXPIRED') throw new FalhaDaPluggy('vencida');
  if (dados.codeDescription === 'CLIENT_DISABLED') throw new FalhaDaPluggy('desligado');
  throw new FalhaDaPluggy(status >= 400 && status < 500 ? 'chaves' : 'recusou');
}

/**
 * `parcial`: a última atualização trouxe só uma parte. `parada`: a Pluggy diz que está tudo certo, mas não atualiza há
 * dias. Só a pessoa resolve `autorizar`, no site da Pluggy, e `no-banco`, no app do banco.
 */
export type Situacao = 'em-dia' | 'parcial' | 'parada' | 'atualizando' | 'autorizar' | 'no-banco' | 'falhou';
/** O nome do banco não vem daqui: pelo Passport, a Pluggy chama todos de "MeuPluggy". */
export type SituacaoDaConexao = { situacao: Situacao; atualizadaEm: Date | null; autorizadaAte: Date | null };
export type ContaNoBanco = { id: string; tipo: 'credito' | 'poupanca' | 'conta'; nome: string; final: string | null };

/** O normal é a Pluggy atualizar todo dia. */
const PARADA_MS = 3 * 24 * 60 * 60 * 1000;

function lerSituacao({ status, executionStatus, statusDetail, createdAt }: Campos, atualizadaEm: Date | null): Situacao {
  if (status === 'UPDATED') {
    const velha = (data: Date | null) => data !== null && Date.now() - data.getTime() > PARADA_MS;
    // No limite mensal do banco, a conexão segue se atualizando, mas as compras não vêm.
    const semCompras = ['accounts', 'creditCards', 'transactions'].map((parte) => campos(campos(statusDetail)[parte]))
      .some((parte) => parte.isUpdated === false && velha(momento(parte.lastUpdatedAt) ?? momento(createdAt)));
    if (semCompras || velha(atualizadaEm)) return 'parada';
    return executionStatus === 'PARTIAL_SUCCESS' ? 'parcial' : 'em-dia';
  }
  if (status === 'UPDATING') return 'atualizando';
  if (status !== 'OUTDATED') return 'autorizar';
  return executionStatus === 'ACCOUNT_NEEDS_ACTION' || executionStatus === 'USER_AUTHORIZATION_PENDING' ? 'no-banco' : 'falhou';
}

/** Meia-noite em ponto, em UTC, é um dia sem hora. O resto é um instante, que passa para o horário de Brasília. */
function diaNoBrasil(valor: unknown): Dia | null {
  const [cru, instante] = [texto(valor), momento(valor)];
  if (!cru || !instante) return null;
  return /^[\d-]{10}(T00:00:00(\.\d+)?Z)?$/.test(cru) ? cru.slice(0, 10) : new Date(instante.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const FATURA_NO_CARTAO = /^(PAGAMENTO|PAGTO|PGTO)\b/;
const FATURA_NA_CONTA = /\b(PAGAMENTO|PAGTO|PGTO)( DE)? CARTAO DE CREDITO\b|\bFATURA (PAGA|(DO |DE )?CARTAO)\b|^(PAGAMENTO|PAGTO|PGTO|DEBITO AUTOMATICO)( DE)? FATURA$/;
/** Com um nome depois, pode ser a conta de luz ou de telefone. */
const TALVEZ_FATURA = /^(PAGAMENTO|PAGTO|PGTO|DEBITO AUTOMATICO)( DE)? FATURA\b/;
const GUARDADO = String.raw`\b(APLICACAO|APLIC|COFRINHOS?|CDB|RDB|LCI|LCA|TESOURO DIRETO|POUPANCA)\b`;
const TALVEZ_GUARDADO = new RegExp(GUARDADO);
/** Só palavras do próprio banco antes. Depois de outras, como em "BOLETO LCA CONTABILIDADE", pode ser o nome de quem recebeu. */
const SO_GUARDADO = new RegExp(String.raw`^((SAIDA|APL|INT|INVEST[A-Z]*|TRANSF|TRANSFERENCIA|TBI|DEBITO|DEB|DEPOSITO|DEP|DINHEIRO|GUARDADO|RESERVADO|CC|PARA|NO|NA|EM|O|A) )*${GUARDADO}`);
/** O Mercado Pago mostra a ida e a volta do cofrinho como saídas da conta. */
const COFRINHO = /^DINHEIRO (RESERVADO|RETIRADO)\b/;
const OPERACOES_DE_GUARDAR = ['TRANSFERENCIA_SALDO_RESERVADO', 'RESGATE_APLIC_FINANCEIRA', 'RENDIMENTO_APLIC_FINANCEIRA'];

function porQueFicaDeFora(t: Campos, noCartao: boolean, gasto: boolean): Transacao['motivo'] {
  const descricao = semAcento(texto(t.description) ?? '');
  if (noCartao) return !gasto && (t.operationType === 'PAGAMENTO_FATURA' || FATURA_NO_CARTAO.test(descricao)) ? 'fatura' : null;
  if (FATURA_NA_CONTA.test(descricao)) return 'fatura';
  if (OPERACOES_DE_GUARDAR.includes(texto(t.operationType) ?? '') || (COFRINHO.test(descricao) && t.operationType !== 'SAQUE')) return 'guardado';
  const [pagou, recebeu] = [campos(t.paymentData).payer, campos(t.paymentData).receiver]
    .map((quem) => texto(campos(campos(quem).documentNumber).value)?.replace(/\D/g, ''));
  if (pagou && pagou === recebeu) return 'transferencia';
  if (TALVEZ_FATURA.test(descricao)) return 'talvez-fatura';
  return SO_GUARDADO.test(descricao) ? 'guardado' : TALVEZ_GUARDADO.test(descricao) ? 'talvez-guardado' : null;
}

function lerParcela(cartao: Campos, descricao: string): { parcela: number; parcelas: number; duvida: boolean } {
  const umaSo = { parcela: 1, parcelas: 1, duvida: false };
  if (cartao.paymentType === 'SINGLE' || cartao.paymentType === 'A_VISTA') return umaSo;
  const serve = (parcela: number | null, parcelas: number | null) =>
    parcela !== null && parcelas !== null && parcelas >= 2 && parcelas <= MAXIMO_DE_PARCELAS && parcela >= 1 && parcela <= parcelas;
  const [parcela, parcelas] = [numero(cartao.installmentNumber), numero(cartao.totalInstallments)];
  if (serve(parcela, parcelas)) return { parcela: parcela!, parcelas: parcelas!, duvida: false };
  // Sem os campos, o número pode estar no fim do nome. Mas "05/10" também pode ser uma data: fica para conferir.
  const [, um, dois] = PARCELA_NO_FIM.exec(descricao) ?? [];
  const noNome = serve(Number(um), Number(dois));
  if (parcelas === 1 && (parcela ?? 1) === 1) return { ...umaSo, duvida: noNome };
  if (noNome) return { parcela: Number(um), parcelas: Number(dois), duvida: true };
  return { ...umaSo, duvida: (parcelas ?? 1) > 1 || (parcela ?? 1) > 1 };
}

/** O número vem inteiro, com asteriscos ou só com o final. Com menos de quatro algarismos, não identifica nada. */
const finalDoCartao = (cru: unknown) => /\d{4}$/.exec((texto(cru) ?? '').replace(/\D/g, ''))?.[0] ?? null;

/** Null para o que não se lê, e para o que entra na conta: salário e Pix recebido não são compra. */
function lerTransacao(t: Campos, noCartao: boolean): Transacao | null {
  const [id, data, quantia] = [texto(t.id), diaNoBrasil(t.date), numero(t.amount)];
  const emReais = !texto(t.currencyCode) || t.currencyCode === 'BRL';
  const valor = Math.round(Math.abs((emReais ? null : numero(t.amountInAccountCurrency)) ?? quantia ?? 0) * 100);
  if (!id || !data || !quantia || valor === 0) return null;
  // No cartão, o gasto é positivo; na conta, é negativo.
  const gasto = t.type === 'DEBIT' || (t.type !== 'CREDIT' && quantia > 0 === noCartao);
  if (!noCartao && !gasto) return null;
  const cartao = noCartao ? campos(t.creditCardMetadata) : {};
  const descricao = texto(t.description) ?? texto(t.descriptionRaw) ?? 'Compra';
  const { parcela, parcelas, duvida } = noCartao && gasto ? lerParcela(cartao, descricao) : { parcela: 1, parcelas: 1, duvida: false };
  const pendente = t.status === 'PENDING';

  let compradaEm: Dia | null = data;
  if (parcelas > 1) {
    const [pelaCompra, peloInstante] = [diaNoBrasil(cartao.purchaseDate), diaNoBrasil(cartao.transactionDateTime)];
    // Já cobrada, o Itaú pode repetir o dia da cobrança no lugar do dia da compra.
    const repetiu = (dia: Dia | null) => parcela > 1 && !pendente && dia === data;
    compradaEm = [pelaCompra, peloInstante].find((dia) => dia && !repetiu(dia)) ?? (parcela === 1 ? data : null);
  }
  const semReais = !emReais && numero(t.amountInAccountCurrency) === null;
  const ramo = numero(cartao.payeeMCC);
  return {
    id, tipo: gasto ? 'gasto' : 'receita', descricao, valor, data, compradaEm, parcela, parcelas, pendente,
    ramo: ramo ? String(ramo) : null,
    final: finalDoCartao(cartao.cardNumber),
    motivo: porQueFicaDeFora(t, noCartao, gasto) ?? (semReais ? 'moeda' : duvida ? 'parcelas' : null),
  };
}

/** De propósito, só lê: aqui não há como criar, mudar nem apagar nada na conta da Pluggy. */
export class Pluggy {
  private sessao: Promise<string> | null = null;

  /** As chaves são lidas do cofre só na hora de usar. */
  constructor(private readonly chaves: () => Promise<Chaves | null>) {}

  private entrar(): Promise<string> {
    if (this.sessao) return this.sessao;
    const nova = this.chaves().then((chaves) => {
      if (!chaves) throw new FalhaDaPluggy('chaves');
      return abrirSessao(chaves);
    });
    this.sessao = nova;
    nova.catch(() => { if (this.sessao === nova) this.sessao = null; });
    return nova;
  }

  private async ler(caminho: string): Promise<Campos> {
    for (const ultima of [false, true]) {
      const sessao = this.entrar();
      const { status, dados } = await pedir(caminho, { 'X-API-KEY': await sessao });
      if (status === 200) return dados;
      if (status === 429) throw new FalhaDaPluggy('muitos-pedidos');
      if (status !== 401 && status !== 403) throw new FalhaDaPluggy(status < 500 ? 'nao-achou' : 'recusou');
      // A sessão pode ter vencido com a tela aberta: tenta mais uma vez, com uma nova.
      if (ultima) break;
      if (this.sessao === sessao) this.sessao = null;
    }
    throw new FalhaDaPluggy('nao-achou');
  }

  async conexao(itemId: string): Promise<SituacaoDaConexao> {
    const item = await this.ler(`/items/${encodeURIComponent(itemId)}`);
    const atualizadaEm = momento(item.lastUpdatedAt);
    return { situacao: lerSituacao(item, atualizadaEm), atualizadaEm, autorizadaAte: momento(item.consentExpiresAt) };
  }

  async contas(itemId: string): Promise<ContaNoBanco[]> {
    const { results } = await this.ler(`/accounts?itemId=${encodeURIComponent(itemId)}`);
    return (Array.isArray(results) ? results : []).map(campos).flatMap((conta) => {
      const id = texto(conta.id);
      if (!id) return [];
      return [{
        id,
        tipo: conta.type === 'CREDIT' ? 'credito' : conta.subtype === 'SAVINGS_ACCOUNT' ? 'poupanca' : 'conta',
        nome: texto(conta.marketingName) ?? texto(conta.name) ?? 'Conta',
        final: finalDoCartao(conta.number),
      } satisfies ContaNoBanco];
    });
  }

  /** Tudo o que há na conta desde um dia, com as parcelas futuras. Se uma página falhar, falha tudo: uma lista pela metade pareceria inteira. */
  async transacoes(contaId: string, desde: Dia, noCartao: boolean): Promise<Transacao[]> {
    const lidas = new Map<string, Transacao>();
    const filtros = `accountId=${encodeURIComponent(contaId)}&dateFrom=${desde}`;
    const paginas = new Set<string>();
    for (let pagina: string | null = ''; pagina !== null;) {
      const { results, next } = await this.ler(`/v2/transactions?${filtros}${pagina && `&after=${pagina}`}`);
      if (!Array.isArray(results)) throw new FalhaDaPluggy('recusou');
      for (const lida of results.map((t) => lerTransacao(campos(t), noCartao))) if (lida) lidas.set(lida.id, lida);
      // `next` traz o endereço da próxima página, mas pode perder o filtro de data: só interessa o marcador.
      const seguinte = /[?&]after=([^&]+)/.exec(texto(next) ?? '')?.[1] ?? null;
      if (texto(next) && (!seguinte || paginas.has(seguinte))) throw new FalhaDaPluggy('recusou');
      if (seguinte) paginas.add(seguinte);
      pagina = seguinte;
    }
    return [...lidas.values()];
  }
}
