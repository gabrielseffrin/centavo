import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { migrar } from '@/dados/esquema';
import { Repositorio } from '@/dados/repositorio';
import { abrirSessao, FalhaDaPluggy, Pluggy } from '@/pluggy/api';
import { testarBloqueio } from '@/pluggy/bloqueio';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';
import { internet } from './falsos/expo-fetch';
import { Paths } from './falsos/expo-file-system';

const CHAVES = { clientId: 'cliente-falso', clientSecret: 'segredo-falso' };
const ITEM = 'item-inventado';

type Responder = typeof internet.responder;
function ligar(responder: (caminho: string, pedido: Parameters<Responder>[1]) => { status: number; dados?: unknown }) {
  return vi.spyOn(internet, 'responder').mockImplementation(async (endereco, pedido) => responder(endereco.replace('https://api.pluggy.ai', ''), pedido));
}
const comSessao = (respostas: Record<string, { status: number; dados?: unknown }>) =>
  ligar((caminho) => (caminho === '/auth' ? { status: 200, dados: { apiKey: 'sessao' } } : respostas[caminho] ?? { status: 404 }));
const pluggy = () => new Pluggy(async () => CHAVES);
const motivo = (tarefa: Promise<unknown>) => tarefa.then(() => 'deu certo', (e) => (e as FalhaDaPluggy).motivo);

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('fala só com a Pluggy, sem deixar rastro', () => {
  it('nenhum pedido pode ser gravado, levar cookie ou seguir para outro endereço, e a chave só vai em /auth', async () => {
    const espiao = comSessao({ [`/items/${ITEM}`]: { status: 200, dados: {} }, [`/accounts?itemId=${ITEM}`]: { status: 200, dados: { results: [] } } });
    const conta = pluggy();
    await Promise.all([conta.conexao(ITEM), conta.contas(ITEM)]);
    expect(espiao.mock.calls.map(([endereco, { method }]) => `${method} ${endereco}`).sort()).toEqual([
      `GET https://api.pluggy.ai/accounts?itemId=${ITEM}`, `GET https://api.pluggy.ai/items/${ITEM}`, 'POST https://api.pluggy.ai/auth',
    ]);
    for (const [endereco, pedido] of espiao.mock.calls) {
      expect(pedido).toMatchObject({ credentials: 'omit', redirect: 'error', headers: { 'Cache-Control': 'no-store' } });
      expect(JSON.stringify(pedido).includes(CHAVES.clientSecret)).toBe(endereco.endsWith('/auth'));
    }
  });

  it('o código da conexão não consegue mudar o caminho do pedido', async () => {
    const espiao = comSessao({});
    await motivo(pluggy().conexao('../auth?x=1'));
    expect(espiao.mock.calls.at(-1)![0]).toBe('https://api.pluggy.ai/items/..%2Fauth%3Fx%3D1');
  });
});

describe('sessão', () => {
  it('é uma só, e se renova quando vence com a tela aberta', async () => {
    let aberta = 0;
    const espiao = ligar((caminho, { headers }) => {
      if (caminho === '/auth') return { status: 200, dados: { apiKey: `s${++aberta}` } };
      return headers['X-API-KEY'] === 's1' && espiao.mock.calls.length > 3 ? { status: 401 } : { status: 200, dados: {} };
    });
    const conta = pluggy();
    await conta.conexao(ITEM);
    await conta.conexao(ITEM);
    expect(aberta).toBe(1);
    await Promise.all([conta.conexao(ITEM), conta.contas(ITEM)]);
    expect(aberta).toBe(2);
  });

  it('recusada duas vezes, desiste', async () => {
    const espiao = ligar((caminho) => (caminho === '/auth' ? { status: 200, dados: { apiKey: 'a' } } : { status: 403 }));
    expect(await motivo(pluggy().conexao(ITEM))).toBe('nao-achou');
    expect(espiao).toHaveBeenCalledTimes(4);
  });

  it('depois de uma falha, tenta de novo do zero', async () => {
    const conta = pluggy();
    ligar(() => { throw new Error('caiu'); });
    expect(await motivo(conta.conexao(ITEM))).toBe('sem-rede');
    comSessao({ [`/items/${ITEM}`]: { status: 200, dados: { status: 'UPDATED' } } });
    expect(await conta.conexao(ITEM)).toMatchObject({ situacao: 'em-dia' });
  });

  it.each([
    [401, 'CLIENT_KEYS_UNAUTHORIZED', 'chaves'], [401, 'CLIENT_SECRET_EXPIRED', 'vencida'], [401, 'CLIENT_DISABLED', 'desligado'],
    [400, undefined, 'chaves'], [429, undefined, 'muitos-pedidos'], [500, undefined, 'recusou'], [200, undefined, 'recusou'],
  ])('resposta %i %s: %s', async (status, codeDescription, esperado) => {
    ligar(() => ({ status, dados: { codeDescription, message: 'texto da Pluggy' } }));
    const erro = await abrirSessao(CHAVES).catch((e: unknown) => e as FalhaDaPluggy);
    expect(erro).toBeInstanceOf(FalhaDaPluggy);
    expect(erro).toMatchObject({ motivo: esperado });
    expect((erro as Error).message).not.toMatch(/texto da Pluggy|falso/);
  });

  it.each([[404, 'nao-achou'], [429, 'muitos-pedidos'], [500, 'recusou']])('ao ler o banco, %i é "%s"', async (status, esperado) => {
    comSessao({ [`/items/${ITEM}`]: { status } });
    expect(await motivo(pluggy().conexao(ITEM))).toBe(esperado);
  });

  it('não espera para sempre', async () => {
    vi.useFakeTimers();
    vi.spyOn(internet, 'responder').mockImplementation((_e, { signal }) => new Promise((_ok, falha) => signal!.addEventListener('abort', () => falha(new Error('x')))));
    const resultado = motivo(abrirSessao(CHAVES));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await resultado).toBe('sem-rede');
  });
});

describe('lê a resposta', () => {
  const situacao = async (dados: object) => { comSessao({ [`/items/${ITEM}`]: { status: 200, dados } }); return pluggy().conexao(ITEM); };

  it('situação e datas: parada há mais de 3 dias não está em dia', async () => {
    const lastUpdatedAt = '2026-12-20T12:00:00.000Z';
    const item = { connector: { id: 200, name: 'MeuPluggy' }, status: 'UPDATED', executionStatus: 'SUCCESS', lastUpdatedAt, consentExpiresAt: null };
    vi.useFakeTimers({ now: new Date('2026-12-23T12:00:00.000Z') });
    expect(await situacao(item)).toEqual({
      situacao: 'em-dia', atualizadaEm: new Date(lastUpdatedAt), autorizadaAte: null, soAsCompras: false, investimentos: { de: new Date(lastUpdatedAt), aviso: null },
    });
    vi.setSystemTime(new Date('2026-12-23T12:00:01.000Z'));
    expect((await situacao(item)).situacao).toBe('parada');
  });

  it.each([
    [{ status: 'UPDATED', executionStatus: 'PARTIAL_SUCCESS' }, 'parcial'], [{ status: 'UPDATING' }, 'atualizando'], [{ status: 'OUTDATED' }, 'falhou'],
    [{ status: 'OUTDATED', executionStatus: 'ACCOUNT_NEEDS_ACTION' }, 'no-banco'],
    [{ status: 'OUTDATED', executionStatus: 'USER_AUTHORIZATION_PENDING' }, 'no-banco'],
    [{ status: 'LOGIN_ERROR', executionStatus: 'USER_AUTHORIZATION_EXPIRED' }, 'autorizar'], [{ status: 'WAITING_USER_ACTION' }, 'autorizar'],
  ])('%j é "%s"', async (dados, esperada) => expect((await situacao(dados)).situacao).toBe(esperada));

  it('contas, com o final do número, e nada quebra com resposta estranha', async () => {
    comSessao({ [`/accounts?itemId=${ITEM}`]: { status: 200, dados: { results: [
      { id: 'a', type: 'CREDIT', subtype: 'CREDIT_CARD', name: 'CARTAO', marketingName: 'Cartão Azul', number: '4821', owner: 'Fulana', taxNumber: '1' },
      { id: 'b', type: 'BANK', subtype: 'CHECKING_ACCOUNT', name: 'Conta', number: '0001/12345-6' },
      { id: 'c', type: 'BANK', subtype: 'SAVINGS_ACCOUNT', name: null, number: null }, null, { name: 'sem id' },
    ] } } });
    expect(await pluggy().contas(ITEM)).toEqual([
      { id: 'a', tipo: 'credito', nome: 'Cartão Azul', final: '4821' },
      { id: 'b', tipo: 'conta', nome: 'Conta', final: '3456' },
      { id: 'c', tipo: 'poupanca', nome: 'Conta', final: null },
    ]);
    comSessao({ [`/accounts?itemId=${ITEM}`]: { status: 200, dados: 'texto' } });
    expect(await pluggy().contas(ITEM)).toEqual([]);
  });

  it('resposta cortada no meio é falha de rede, e não um banco sem contas', async () => {
    comSessao({ [`/accounts?itemId=${ITEM}`]: { status: 200 } });
    expect(await motivo(pluggy().contas(ITEM))).toBe('sem-rede');
  });
});

describe('no cofre', () => {
  it('guarda uma chave só, e desligar apaga tudo', async () => {
    const banco = bancoEmMemoria();
    await migrar(banco);
    const repo = new Repositorio(banco);
    expect(await repo.chavesDaPluggy()).toBeNull();
    await repo.guardarChavesDaPluggy(CHAVES);
    await repo.guardarChavesDaPluggy({ ...CHAVES, clientSecret: 'outra' });
    await repo.criarConexao(ITEM, 'Banco Inventado');
    expect(await repo.chavesDaPluggy()).toMatchObject({ clientId: CHAVES.clientId, clientSecret: 'outra' });
    await repo.criarConexao(ITEM, 'De novo');
    expect((await repo.conexoes()).map((c) => c.instituicao)).toEqual(['Banco Inventado']);
    await repo.desligarPluggy();
    expect([await repo.chavesDaPluggy(), await repo.conexoes()]).toEqual([null, []]);
  });
});

describe('teste do bloqueio no aparelho', () => {
  const comRede = (respondem: RegExp) => vi.spyOn(internet, 'responder').mockImplementation(async (endereco) => {
    if (!respondem.test(endereco)) throw new Error('barrado');
    return { status: 200, dados: {} };
  });

  it('só diz que funcionou se a Pluggy responde e o resto é barrado', async () => {
    comRede(/pluggy/);
    expect(await testarBloqueio()).toMatch(/^Funcionou/);
    comRede(/./);
    expect(await testarBloqueio()).toMatch(/^O bloqueio falhou/);
    comRede(/^http:/);
    expect(await testarBloqueio()).toMatch(/^O bloqueio falhou/);
    comRede(/nada/);
    expect(await testarBloqueio()).toMatch(/não vale/);
  });

  it('demorar não é ser barrado', async () => {
    const limite = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limite.signal);
    vi.spyOn(internet, 'responder').mockImplementation(async (endereco) => {
      if (endereco.includes('pluggy')) return { status: 200, dados: {} };
      limite.abort();
      throw new Error('demorou');
    });
    expect(await testarBloqueio()).toMatch(/não vale/);
  });

  it('avisa se alguma resposta ficou gravada, sem contar o índice', async () => {
    comRede(/pluggy/);
    const pasta = path.join(fileURLToPath(Paths.cache.uri), 'http-cache');
    fs.mkdirSync(pasta);
    fs.writeFileSync(path.join(pasta, 'journal'), '');
    expect(await testarBloqueio()).toMatch(/^Funcionou/);
    fs.writeFileSync(path.join(pasta, 'abc.0'), '');
    expect(await testarBloqueio()).toMatch(/há 1 respostas gravadas/);
  });
});
