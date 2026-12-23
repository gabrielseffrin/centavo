import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Banco } from '@/dados/banco';
import { migrar, VERSAO_DO_ESQUEMA, versaoDoBanco } from '@/dados/esquema';
import { resumo } from '@/dados/panorama';
import { descartarRascunhos, rascunho, rascunhoDeInvestimento } from '@/dados/rascunho';
import { Repositorio, type DadosDoInvestimento } from '@/dados/repositorio';
import { acompanhar, descreverVencimento, pedeAtencao, type Registro, type TipoDeRegistro } from '@/dominio/investimento';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';

let proximo = 1;
const reg = (tipo: TipoDeRegistro, data: string, valor: number, total = false): Registro => ({ id: proximo++, tipo, data, valor, total });

describe('acompanhar um investimento', () => {
  it('vazio vale zero', () => {
    expect(acompanhar([])).toEqual({ valor: 0, aplicado: 0, resgatado: 0, rendimento: 0, informadoEm: null, passos: [] });
  });

  it('o rendimento é o que o banco informa menos o que você pôs', () => {
    const p = acompanhar([
      reg('aplicacao', '2026-10-10', 100000), reg('atualizacao', '2026-11-10', 100900),
      reg('aplicacao', '2026-11-11', 50000), reg('atualizacao', '2026-12-10', 152300),
    ]);
    expect(p).toMatchObject({ valor: 152300, aplicado: 150000, resgatado: 0, rendimento: 2300, informadoEm: '2026-12-10' });
    expect(p.passos.map((x) => x.rendeu)).toEqual([0, 900, 0, 1400]);
  });

  it('segue a ordem dos dias, e a do cadastro dentro do mesmo dia', () => {
    const atualizado = reg('atualizacao', '2026-12-10', 101000);
    const mesmoDia = reg('aplicacao', '2026-12-10', 5000);
    const esquecido = reg('aplicacao', '2026-12-01', 100000);
    // O esquecido já estava dentro do valor informado no dia 10: só muda o rendimento.
    expect(acompanhar([atualizado, mesmoDia]).rendimento).toBe(101000);
    expect(acompanhar([atualizado, mesmoDia, esquecido])).toMatchObject({ valor: 106000, rendimento: 1000 });
  });

  it('resgate parcial, resgate acima do último valor e resgate total com imposto', () => {
    const base = [reg('aplicacao', '2026-01-10', 100000), reg('atualizacao', '2026-06-10', 105000)];
    expect(acompanhar([...base, reg('resgate', '2026-06-11', 5000)])).toMatchObject({ valor: 100000, resgatado: 5000, rendimento: 5000 });
    expect(acompanhar([...base, reg('resgate', '2026-07-11', 106000)])).toMatchObject({ valor: 0, rendimento: 6000 });
    expect(acompanhar([...base, reg('resgate', '2026-06-11', 104000, true)])).toMatchObject({ valor: 0, rendimento: 4000 });
    expect(acompanhar([...base, reg('resgate', '2026-06-11', 104000)]).valor).toBe(1000);
  });

  it('o rendimento é sempre a soma do que cada passo rendeu', () => {
    const tipos = ['aplicacao', 'resgate', 'atualizacao'] as const;
    for (let semente = 1; semente <= 300; semente++) {
      let n = semente;
      const sorteio = (max: number) => { n = (n * 48271) % 2147483647; return n % max; };
      const registros = Array.from({ length: 12 }, () => {
        const tipo = tipos[sorteio(3)]!;
        return reg(tipo, `2026-0${1 + sorteio(9)}-1${sorteio(9)}`, 1 + sorteio(90000), tipo === 'resgate' && sorteio(4) === 0);
      });
      const p = acompanhar(registros);
      expect(p.passos.reduce((s, x) => s + x.rendeu, 0)).toBe(p.rendimento);
      expect(p.valor).toBeGreaterThanOrEqual(0);
      expect(p.passos.at(-1)!.depois).toBe(p.valor);
    }
  });

  it('avisa do vencimento uma semana antes, e enquanto houver dinheiro lá', () => {
    expect(pedeAtencao('2026-12-30', 100, '2026-12-22')).toBe(false);
    expect(pedeAtencao('2026-12-29', 100, '2026-12-22')).toBe(true);
    expect(pedeAtencao('2026-10-01', 100, '2026-12-22')).toBe(true);
    expect(pedeAtencao('2026-10-01', 0, '2026-12-22')).toBe(false);
    expect(pedeAtencao(null, 100, '2026-12-22')).toBe(false);
    expect(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-27', '2028-02-10'].map((d) => descreverVencimento(d, '2026-12-22')))
      .toEqual(['Venceu em 21/12/2026', 'Vence hoje', 'Vence amanhã', 'Vence em 5 dias', 'Vence em 10/02/2028']);
  });
});

describe('investimentos no banco', () => {
  const HOJE = '2026-12-22';
  const cofrinho: DadosDoInvestimento = { nome: 'Reserva', instituicao: 'Mercado Pago', tipo: 'cofrinho', vencimento: null };
  let banco: Banco;
  let repo: Repositorio;

  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 22, 12), toFake: ['Date'] });
    banco = bancoEmMemoria();
    await migrar(banco);
    repo = new Repositorio(banco);
  });
  afterEach(() => { vi.useRealTimers(); });

  const posicao = async (id: number) => acompanhar((await repo.investimento(id))!.registros);
  const aplicar = (id: number, data: string, valor: number) => repo.registrar(id, { tipo: 'aplicacao', data, valor, total: false });
  const resgatar = (id: number, data: string, valor: number, total = false) => repo.registrar(id, { tipo: 'resgate', data, valor, total });

  it('chega a quem já usava o app sem mexer no que existe', async () => {
    banco = bancoEmMemoria();
    await migrar(banco, 2);
    await banco.execAsync(`INSERT INTO meios (id, nome, tipo, criado_em) VALUES (7, 'Conta', 'conta', '2026-12-01')`);
    await migrar(banco);
    repo = new Repositorio(banco);
    expect(await versaoDoBanco(banco)).toBe(VERSAO_DO_ESQUEMA);
    expect((await repo.meios()).map((m) => m.id)).toEqual([7]);
    expect(await repo.investimentos()).toEqual([]);
  });

  it('o que já estava lá não passa pelo Resumo', async () => {
    const semDetalhe = await repo.criarInvestimento(cofrinho, { valor: 80000, aplicado: null });
    const comDetalhe = await repo.criarInvestimento({ ...cofrinho, tipo: 'cdb', vencimento: '2028-02-10' }, { valor: 1120000, aplicado: 1000000 });
    expect(await posicao(semDetalhe)).toMatchObject({ valor: 80000, rendimento: 0, informadoEm: HOJE });
    expect(await posicao(comDetalhe)).toMatchObject({ valor: 1120000, aplicado: 1000000, rendimento: 120000 });
    expect(await resumo(repo, null, HOJE)).toMatchObject({ guardado: 0, sobra: 0 });
  });

  it('aplicar sai da sobra do salário certo sem virar gasto, e resgatar devolve', async () => {
    const conta = await repo.criarMeio('Conta', 'conta', null);
    await repo.criarEntradaFixa({ descricao: 'Salário', valor: 500000, dia: 10, fimDeSemana: 'antecipa', meioId: conta });
    const id = await repo.criarInvestimento(cofrinho, null);
    await aplicar(id, '2026-12-09', 10000); // véspera do pagamento: saiu do salário de novembro
    await aplicar(id, '2026-12-10', 70000);
    expect(await resumo(repo, null, HOJE)).toMatchObject({ entra: 500000, sai: 0, guardado: 70000, sobra: 430000, porCategoria: [] });
    expect((await resumo(repo, '2026-11', HOJE)).guardado).toBe(10000);
    await resgatar(id, '2026-12-20', 80500, true);
    expect(await resumo(repo, null, HOJE)).toMatchObject({ guardado: -10500, sobra: 510500 });
    expect(await posicao(id)).toMatchObject({ valor: 0, rendimento: 500 });
  });

  it('um resgate parcial que alcança o último valor conhecido não impede informar o que ficou', async () => {
    const id = await repo.criarInvestimento(cofrinho, null);
    await aplicar(id, '2025-12-10', 100000);
    await resgatar(id, '2026-12-20', 100000);
    expect((await posicao(id)).passos.at(-1)).toMatchObject({ depois: 0, total: false });
    await repo.registrar(id, { tipo: 'atualizacao', data: '2026-12-20', valor: 12000, total: false });
    expect(await posicao(id)).toMatchObject({ valor: 12000, rendimento: 12000 });
  });

  it('recusa datas que contariam duas vezes ou no futuro', async () => {
    const id = await repo.criarInvestimento(cofrinho, { valor: 80000, aplicado: null });
    await expect(aplicar(id, '2026-12-21', 100)).rejects.toThrow('O valor inicial é de 22/12/2026');
    await expect(aplicar(id, '2026-12-23', 100)).rejects.toThrow('futuro');
    const certo = await aplicar(id, HOJE, 100);
    await expect(repo.editarRegistro(certo, { data: '2026-12-01', valor: 100, total: false })).rejects.toThrow('O valor inicial');
    expect((await posicao(id)).valor).toBe(80100);
  });

  it('o ponto de partida pode ser corrigido, mas não muda de dia nem some sozinho', async () => {
    const id = await repo.criarInvestimento(cofrinho, { valor: 80000, aplicado: null });
    const [inicial] = (await repo.investimento(id))!.registros;
    await repo.editarRegistro(inicial!.id, { data: '2026-01-01', valor: 90000, total: false });
    await repo.removerRegistro(inicial!.id);
    expect((await repo.investimento(id))!.registros).toEqual([{ ...inicial, valor: 90000 }]);
  });

  it('editar e apagar um registro refaz a conta; apagar o investimento leva o histórico', async () => {
    const id = await repo.criarInvestimento(cofrinho, null);
    const a = await aplicar(id, '2026-12-15', 50000);
    const outro = await repo.criarInvestimento(cofrinho, { valor: 100, aplicado: null });
    await repo.editarRegistro(a, { data: '2026-12-16', valor: 60000, total: false });
    expect(await posicao(id)).toMatchObject({ valor: 60000, aplicado: 60000 });
    await repo.removerRegistro(a);
    expect((await posicao(id)).passos).toEqual([]);
    await aplicar(id, '2026-12-15', 50000);
    await repo.removerInvestimento(id);
    expect((await repo.investimentos()).map((i) => i.id)).toEqual([outro]);
    expect((await resumo(repo, null, HOJE)).guardado).toBe(0);
    expect(await banco.getAllAsync('SELECT DISTINCT investimento_id AS i FROM registros_de_investimento', [])).toEqual([{ i: outro }]);
  });
});

describe('rascunho do cadastro', () => {
  it('guarda só o que tem algo preenchido e some ao descartar', () => {
    const vazio = { tipo: 'cdb', nome: '', instituicao: '', vencimento: null, temHoje: 0, aplicou: 0 } as const;
    rascunhoDeInvestimento.guardar(vazio);
    expect(rascunhoDeInvestimento.ler()).toBeNull();
    rascunhoDeInvestimento.guardar({ ...vazio, instituicao: 'Itaú' });
    expect(rascunhoDeInvestimento.ler()?.instituicao).toBe('Itaú');
    expect(rascunho.ler()).toBeNull();
    descartarRascunhos();
    expect(rascunhoDeInvestimento.ler()).toBeNull();
  });
});
