import { fetch } from 'expo/fetch';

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

function lerSituacao({ status, executionStatus }: Campos, atualizadaEm: Date | null): Situacao {
  if (status === 'UPDATED') {
    if (executionStatus === 'PARTIAL_SUCCESS') return 'parcial';
    return atualizadaEm && Date.now() - atualizadaEm.getTime() > PARADA_MS ? 'parada' : 'em-dia';
  }
  if (status === 'UPDATING') return 'atualizando';
  if (status !== 'OUTDATED') return 'autorizar';
  return executionStatus === 'ACCOUNT_NEEDS_ACTION' || executionStatus === 'USER_AUTHORIZATION_PENDING' ? 'no-banco' : 'falhou';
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
        final: /\d{4}$/.exec(texto(conta.number)?.replace(/\D/g, '') ?? '')?.[0] ?? null,
      } satisfies ContaNoBanco];
    });
  }
}
