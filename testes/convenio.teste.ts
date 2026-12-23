import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Banco } from '@/dados/banco';
import { migrar, VERSAO_DO_ESQUEMA, versaoDoBanco } from '@/dados/esquema';
import { entradasAConfirmar, faturasDeAgora, regraDoCiclo, resumo } from '@/dados/panorama';
import { ehConvenio, Repositorio, type Desconto } from '@/dados/repositorio';
import { mesDoDesconto, type RegraDePagamento } from '@/dominio/periodo';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';

// Com o salário no dia 10, os pagamentos caem em 10/12/2026, 08/01/2027, 10/02/2027 e 10/03/2027.
const dia10: RegraDePagamento = { dia: 10, fimDeSemana: 'antecipa' };
const HOJE = '2026-12-22';

describe('qual salário paga a compra do convênio', () => {
  it('sem saber quando a folha fecha, é o primeiro pagamento depois da compra', () => {
    expect(mesDoDesconto('2026-12-22', dia10, null)).toBe('2027-01');
    expect(mesDoDesconto('2027-01-07', dia10, null)).toBe('2027-01');
    expect(mesDoDesconto('2027-01-08', dia10, null)).toBe('2027-02');
    expect(mesDoDesconto('2026-12-22', dia10, null, 1)).toBe('2027-02');
  });

  it('um salário que caiu adiantado não desconta a compra feita depois dele', () => {
    const recebidos = [{ mes: '2027-01', data: '2027-01-05' }];
    expect(mesDoDesconto('2027-01-04', dia10, null, 0, recebidos)).toBe('2027-01');
    expect(mesDoDesconto('2027-01-06', dia10, null, 0, recebidos)).toBe('2027-02');
  });

  it('com a folha fechando dia 20, a compra desse dia já fica para o salário seguinte', () => {
    expect(mesDoDesconto('2026-12-19', dia10, 20)).toBe('2027-01');
    expect(mesDoDesconto('2026-12-20', dia10, 20)).toBe('2027-02');
    expect(mesDoDesconto('2026-12-20', dia10, 20, -1)).toBe('2027-01');
  });

  it('folha que fecha e paga no mesmo mês', () => {
    expect(mesDoDesconto('2026-12-14', { dia: 30, fimDeSemana: 'mantem' }, 15)).toBe('2026-12');
    expect(mesDoDesconto('2026-12-15', { dia: 30, fimDeSemana: 'mantem' }, 15)).toBe('2027-01');
  });
});

describe('vale e convênio nas contas', () => {
  let banco: Banco;
  let repo: Repositorio;
  let conta: number;

  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 22, 12), toFake: ['Date'] });
    banco = bancoEmMemoria();
    await migrar(banco);
    repo = new Repositorio(banco);
    conta = await repo.criarMeio('Conta', 'conta', null);
  });
  afterEach(() => { vi.useRealTimers(); });

  const cadastrarSalario = (nome = 'Salário', dia = 10) =>
    repo.criarEntradaFixa({ descricao: nome, valor: 500000, ...dia10, dia, meioId: conta });
  const ligar = (desconto: Partial<Desconto> = {}) =>
    repo.salvarConvenio('Convênio', { doMeuSalario: true, entradaId: null, diaFechamento: null, ...desconto });
  const lancar = (data: string, valor: number, meioId: number, parcelas = 1, tipo: 'gasto' | 'receita' = 'gasto') =>
    repo.criarLancamento({ tipo, descricao: 'x', valor, data, meioId, categoriaId: tipo === 'gasto' ? 1 : null, parcelas, ajusteFatura: 0 });
  const confirmarProximo = async (dia: string) => {
    const [prevista] = await entradasAConfirmar(repo, dia);
    await repo.confirmarEntrada(prevista!.entrada, prevista!.mes, prevista!.dia, prevista!.valor);
    return prevista!;
  };

  it('a compra diminui a previsão do salário que a paga, e não entra como saída', async () => {
    const convenio = await ligar({ entradaId: await cadastrarSalario() });
    await lancar('2026-12-22', 15000, convenio);
    expect(await resumo(repo, null, HOJE)).toMatchObject({
      entra: 500000, sai: 0, sobra: 500000, noConvenio: 0, porCategoria: [], proximos: [{ mes: '2027-01', total: 15000 }],
    });
    const janeiro = await resumo(repo, '2027-01', HOJE);
    expect(janeiro).toMatchObject({ entra: 485000, sai: 0, sobra: 485000, noConvenio: 15000, proximos: [] });
    expect(janeiro.porCategoria).toMatchObject([{ id: 1, total: 15000 }]);
    expect((await resumo(repo, '2027-02', HOJE)).entra).toBe(500000);
  });

  it('confirmar o salário já vem com o desconto e não o conta de novo', async () => {
    const convenio = await ligar({ entradaId: await cadastrarSalario() });
    await lancar('2026-12-22', 15000, convenio);
    await confirmarProximo(HOJE);
    const janeiro = await confirmarProximo('2027-01-05');
    expect(janeiro).toMatchObject({ mes: '2027-01', valor: 485000, desconto: 15000 });
    expect(await resumo(repo, '2027-01', HOJE)).toMatchObject({ entra: 485000, sobra: 485000, noConvenio: 15000, temPrevisao: false });
  });

  it('parcelas e estornos seguem o mesmo caminho', async () => {
    const convenio = await ligar({ entradaId: await cadastrarSalario() });
    await lancar('2026-12-22', 10000, convenio, 3);
    await lancar('2026-12-23', 1000, convenio, 1, 'receita');
    expect((await resumo(repo, '2027-01', HOJE)).entra).toBe(500000 - 3334 + 1000);
    expect((await resumo(repo, '2027-02', HOJE)).entra).toBe(500000 - 3333);
    expect((await resumo(repo, '2027-03', HOJE)).entra).toBe(500000 - 3333);
    expect((await resumo(repo, '2026-12', HOJE)).entra).toBe(500000);
    await expect(lancar('2026-12-22', 1000, conta, 2)).rejects.toThrow('parceladas');
  });

  it('descontado de outra pessoa, fica só no histórico', async () => {
    await cadastrarSalario();
    const convenio = await ligar({ doMeuSalario: false });
    await lancar('2026-12-22', 15000, convenio);
    await lancar('2026-12-22', 2000, convenio, 1, 'receita');
    for (const mes of ['2026-12', '2027-01']) {
      expect(await resumo(repo, mes, HOJE)).toMatchObject({ entra: 500000, sai: 0, noConvenio: 0, porCategoria: [], proximos: [] });
    }
    expect((await repo.lancamentosDoMes('2026-12')).length).toBe(2);
  });

  it('mudar a regra alcança o que falta descontar, e não o que um salário recebido já pagou', async () => {
    const salario = await cadastrarSalario();
    const convenio = await ligar({ doMeuSalario: false });
    await lancar('2026-12-22', 30000, convenio, 2);
    await ligar({ entradaId: salario });
    expect((await resumo(repo, '2027-01', HOJE)).entra).toBe(485000);

    await confirmarProximo(HOJE);
    await confirmarProximo('2027-01-05');
    const adiantamento = await cadastrarSalario('Adiantamento', 25);
    await ligar({ entradaId: adiantamento });
    // A primeira parcela saiu do salário de janeiro. Só a segunda passa para o adiantamento.
    const linhas = await banco.getAllAsync('SELECT numero, competencia, descontada_de FROM parcelas p JOIN lancamentos l ON l.id = p.lancamento_id WHERE l.meio_id = ? ORDER BY numero', [convenio]);
    expect(linhas.map((l) => ({ ...(l as object) }))).toEqual([
      { numero: 1, competencia: '2027-01', descontada_de: salario },
      { numero: 2, competencia: '2027-01', descontada_de: adiantamento },
    ]);
  });

  it('quem liga o convênio antes de informar o salário não perde as compras', async () => {
    const convenio = await ligar();
    await lancar('2026-12-22', 15000, convenio);
    expect(await resumo(repo, null, HOJE)).toMatchObject({ regra: null, entra: 0, sai: 0 });
    await cadastrarSalario();
    expect((await resumo(repo, '2027-01', HOJE)).entra).toBe(485000);
  });

  it('remover o salário deixa o convênio esperando por outro', async () => {
    const salario = await cadastrarSalario();
    const convenio = await ligar({ entradaId: salario });
    await lancar('2026-12-22', 15000, convenio);
    await repo.removerEntradaFixa(salario);
    expect((await repo.meios()).find(ehConvenio)!.desconto).toMatchObject({ doMeuSalario: true, entradaId: null });
    await cadastrarSalario();
    expect((await resumo(repo, '2027-01', HOJE)).entra).toBe(485000);
  });

  it('trocar de emprego não desconta de novo o que o salário antigo já pagou', async () => {
    const antigo = await cadastrarSalario();
    const convenio = await ligar({ entradaId: antigo });
    await lancar('2026-12-07', 15000, convenio);
    await lancar('2026-12-22', 4000, convenio);
    await confirmarProximo(HOJE);
    await repo.removerEntradaFixa(antigo);
    await repo.criarEntradaFixa({ descricao: 'Emprego novo', valor: 700000, dia: 5, fimDeSemana: 'mantem', meioId: conta });
    const janeiro = await resumo(repo, '2027-01', HOJE);
    expect([janeiro.entra, janeiro.noConvenio]).toEqual([700000 - 4000, 4000]);
    expect(await resumo(repo, '2026-12', HOJE)).toMatchObject({ noConvenio: 15000 });
  });

  it('mudar o dia do salário leva junto o que falta descontar', async () => {
    const salario = await cadastrarSalario();
    const convenio = await ligar({ entradaId: salario });
    await lancar('2026-12-22', 15000, convenio);
    await repo.editarEntradaFixa(salario, { descricao: 'Salário', valor: 500000, dia: 28, fimDeSemana: 'mantem', meioId: conta });
    expect((await resumo(repo, '2026-12', HOJE)).entra).toBe(485000);
    expect((await resumo(repo, '2027-01', HOJE)).entra).toBe(500000);
  });

  it('o que ainda era esperado não some em um salário que já caiu', async () => {
    const salario = await cadastrarSalario();
    const convenio = await ligar({ entradaId: salario, diaFechamento: 20 });
    await lancar('2026-12-22', 15000, convenio); // fevereiro
    await confirmarProximo(HOJE);
    await confirmarProximo('2027-01-08');
    await ligar({ entradaId: salario }); // sem o dia da folha, a conta daria janeiro, que já caiu inteiro
    expect((await resumo(repo, '2027-01', HOJE)).entra).toBe(500000);
    expect((await resumo(repo, '2027-02', HOJE)).entra).toBe(485000);
  });

  it('corrigir o valor não tira a compra de onde ela está', async () => {
    const salario = await cadastrarSalario();
    const convenio = await ligar({ entradaId: salario });
    const compra = await lancar('2026-12-22', 15000, convenio, 2);
    await ligar({ doMeuSalario: false });
    await ligar({ entradaId: salario });
    await confirmarProximo(HOJE);
    await confirmarProximo('2027-01-08');
    await ligar({ doMeuSalario: false });
    await repo.editarLancamento(compra, { ...(await repo.lancamento(compra))!, valor: 20001 });
    expect(await repo.cobrancaGravada(compra)).toEqual({ entradaId: salario, mes: '2027-01', descontadaEm: null });
    expect(await resumo(repo, '2027-01', HOJE)).toMatchObject({ entra: 492500, noConvenio: 10001 });
  });

  describe('o que um pagamento de antes do cadastro já descontou', () => {
    let salario: number;
    let convenio: number;
    beforeEach(async () => {
      salario = await cadastrarSalario();
      convenio = await ligar({ entradaId: salario });
    });
    const entra = async (mes: string) => (await resumo(repo, mes, HOJE)).entra;

    it('não volta quando muda o dia da folha ou o do salário', async () => {
      await lancar('2026-11-05', 15000, convenio); // paga em 10/11
      await confirmarProximo(HOJE);
      await ligar({ entradaId: salario, diaFechamento: 3 });
      expect(await entra('2027-01')).toBe(500000);
      await ligar({ entradaId: salario });
      await repo.editarEntradaFixa(salario, { descricao: 'Salário', valor: 500000, ...dia10, dia: 5, meioId: conta });
      expect(await entra('2027-01')).toBe(500000);
    });

    it('não sai também do emprego novo', async () => {
      await lancar('2026-11-05', 15000, convenio);
      await repo.removerEntradaFixa(salario);
      await cadastrarSalario('Emprego novo', 3); // pela conta dele, a compra sairia em 03/12
      for (const mes of ['2026-12', '2027-01']) expect(await entra(mes)).toBe(500000);
      expect((await resumo(repo, '2026-11', HOJE)).noConvenio).toBe(15000);
    });

    it('e uma compra parcelada em andamento não fica um mês sem desconto', async () => {
      await lancar('2026-08-12', 60000, convenio, 6); // de setembro a fevereiro
      await confirmarProximo(HOJE);
      await ligar({ entradaId: salario, diaFechamento: 11 }); // de outubro a março
      expect(await Promise.all(['2027-01', '2027-02', '2027-03', '2027-04'].map(entra))).toEqual([490000, 490000, 490000, 500000]);
    });
  });

  it('cada parcela sai de um mês, mesmo quando a regra nova começa antes', async () => {
    const salario = await cadastrarSalario();
    const convenio = await ligar({ entradaId: salario, diaFechamento: 20 });
    await lancar('2026-12-22', 30000, convenio, 3); // de fevereiro a abril
    await confirmarProximo(HOJE);
    await confirmarProximo('2027-01-08');
    vi.setSystemTime(new Date(2027, 0, 9, 12));
    await ligar({ entradaId: salario }); // de janeiro a março, mas janeiro já caiu inteiro
    const entra = await Promise.all(['2027-01', '2027-02', '2027-03', '2027-04'].map(async (m) => (await resumo(repo, m, '2027-01-09')).entra));
    expect(entra).toEqual([500000, 490000, 490000, 490000]);
  });

  it('o que o emprego antigo não chegou a descontar não some no salário novo que já caiu', async () => {
    const antigo = await cadastrarSalario();
    const convenio = await ligar({ entradaId: antigo });
    await lancar('2026-12-22', 15000, convenio);
    const novo = await repo.criarEntradaFixa({ descricao: 'Emprego novo', valor: 700000, dia: 5, fimDeSemana: 'mantem', meioId: conta });
    vi.setSystemTime(new Date(2027, 0, 6, 12));
    const previstas = await entradasAConfirmar(repo, '2027-01-06');
    const caiu = previstas.find((e) => e.entrada.id === novo && e.mes === '2027-01')!;
    await repo.confirmarEntrada(caiu.entrada, caiu.mes, caiu.dia, caiu.valor);
    await repo.removerEntradaFixa(antigo);
    await ligar({ entradaId: novo });
    expect((await resumo(repo, '2027-01', '2027-01-06')).entra).toBe(700000);
    expect((await resumo(repo, '2027-02', '2027-01-06')).entra).toBe(685000);
  });

  it('corrigir a data do salário para antes da compra passa a compra para o próximo', async () => {
    const convenio = await ligar({ entradaId: await cadastrarSalario() });
    await confirmarProximo(HOJE);
    await lancar('2027-01-04', 2000, convenio);
    await lancar('2027-01-06', 30000, convenio, 2);
    await confirmarProximo('2027-01-07');
    const [caiu] = await repo.lancamentosDoMes('2027-01').then((l) => l.filter((x) => x.tipo === 'receita'));
    await repo.editarLancamento(caiu!.id, { ...caiu!, data: '2027-01-05', valor: 498000 });
    expect(await resumo(repo, '2027-01', HOJE)).toMatchObject({ entra: 498000, noConvenio: 2000 });
    expect((await resumo(repo, '2027-02', HOJE)).entra).toBe(485000);
    expect((await resumo(repo, '2027-03', HOJE)).entra).toBe(485000);
  });

  it('a tela recebe onde a compra está gravada, e pode pedir para recalcular', async () => {
    const cartao = await repo.criarMeio('Cartão', 'credito', { diaFechamento: 9, diaVencimento: 15 });
    const compra = await lancar('2026-12-22', 30000, cartao);
    await repo.editarMeio(cartao, 'Cartão', { diaFechamento: 25, diaVencimento: 30 });
    const dados = (await repo.lancamento(compra))!;
    await repo.editarLancamento(compra, { ...dados, valor: 30050 });
    expect(await repo.cobrancaGravada(compra)).toEqual({ entradaId: null, mes: '2027-01', descontadaEm: null });
    await repo.editarLancamento(compra, dados, true);
    expect(await repo.cobrancaGravada(compra)).toMatchObject({ mes: '2026-12' });
    expect(await repo.cobrancaGravada(await lancar('2026-12-22', 100, conta))).toBeNull();
  });

  it('desligar antes da primeira compra guarda o nome e o dia da folha', async () => {
    await repo.removerMeio(await ligar({ diaFechamento: 20 }));
    expect((await repo.meios()).some(ehConvenio)).toBe(false);
    expect(await repo.convenio()).toMatchObject({ ligado: false, convenio: { nome: 'Convênio', desconto: { diaFechamento: 20 } } });
  });

  it('desligar mantém o desconto do que já foi comprado, e ligar de novo traz o mesmo convênio', async () => {
    const salario = await cadastrarSalario();
    const convenio = await ligar({ entradaId: salario });
    await lancar('2026-12-22', 15000, convenio);
    await repo.removerMeio(convenio);
    expect((await repo.meios()).some(ehConvenio)).toBe(false);
    expect(await repo.convenio()).toMatchObject({ ligado: false, convenio: { nome: 'Convênio', desconto: { entradaId: salario } } });
    expect((await resumo(repo, '2027-01', HOJE)).entra).toBe(485000);
    expect(await ligar({ entradaId: salario })).toBe(convenio);
    expect((await repo.meios()).filter(ehConvenio).length).toBe(1);
  });

  it('o vale tem saldo próprio e não mexe na sobra', async () => {
    await cadastrarSalario();
    const vale = await repo.criarMeio('Alimentação', 'vale', null, 20000);
    await lancar('2026-12-22', 5000, vale);
    expect(await repo.saldosDosVales()).toEqual([{ meioId: vale, saldo: 15000 }]);
    const agora = await resumo(repo, null, HOJE);
    expect(agora).toMatchObject({ entra: 500000, sai: 0, sobra: 500000, noVale: 5000 });
    expect(agora.porCategoria).toMatchObject([{ id: 1, total: 5000 }]);
  });

  it('a recarga do vale não é salário nem define o ciclo, mesmo cadastrada primeiro', async () => {
    const vale = await repo.criarMeio('Alimentação', 'vale', null);
    await repo.criarEntradaFixa({ descricao: 'Alimentação', valor: 60000, dia: 24, fimDeSemana: 'mantem', meioId: vale });
    expect(regraDoCiclo(await repo.entradasFixas())).toBeNull();
    expect(await resumo(repo, null, HOJE)).toMatchObject({ regra: null, entra: 0, temPrevisao: false });
    await cadastrarSalario();
    expect((await resumo(repo, null, HOJE)).periodo.inicio).toBe('2026-12-10');

    const recarga = (await entradasAConfirmar(repo, HOJE)).find((e) => e.entrada.meioId === vale)!;
    await repo.confirmarEntrada(recarga.entrada, recarga.mes, recarga.dia, recarga.valor);
    expect(await repo.saldosDosVales()).toEqual([{ meioId: vale, saldo: 60000 }]);
    expect((await resumo(repo, null, HOJE)).entra).toBe(500000);

    await repo.removerMeio(vale);
    expect((await repo.entradasFixas()).map((e) => e.descricao)).toEqual(['Salário']);
  });

  it('o que é de antes do vale já está no saldo informado', async () => {
    const vale = await repo.criarMeio('Alimentação', 'vale', null, 30000);
    await repo.criarEntradaFixa({ descricao: 'Alimentação', valor: 60000, dia: 1, fimDeSemana: 'mantem', meioId: vale });
    expect(await entradasAConfirmar(repo, HOJE)).toEqual([]);
    await lancar('2026-12-20', 5000, vale);
    expect(await repo.saldosDosVales()).toEqual([{ meioId: vale, saldo: 30000 }]);
  });

  it('a recarga esquecida continua na lista quando o mês vira', async () => {
    const vale = await repo.criarMeio('Alimentação', 'vale', null);
    await repo.criarEntradaFixa({ descricao: 'Alimentação', valor: 60000, dia: 30, fimDeSemana: 'mantem', meioId: vale });
    expect((await entradasAConfirmar(repo, '2027-01-02')).map((e) => e.dia)).toEqual(['2026-12-30']);
  });

  it('cadastrar a recarga em um vale antigo pergunta pela última, e não pelas anteriores', async () => {
    const vale = await repo.criarMeio('Alimentação', 'vale', null);
    vi.setSystemTime(new Date(2027, 2, 20, 12));
    await repo.criarEntradaFixa({ descricao: 'Alimentação', valor: 60000, dia: 5, fimDeSemana: 'mantem', meioId: vale });
    expect((await entradasAConfirmar(repo, '2027-03-20')).map((e) => e.dia)).toEqual(['2027-03-05']);
  });

  it('salário corrigido para cair no vale deixa de ser o salário do mês', async () => {
    await cadastrarSalario();
    const vale = await repo.criarMeio('Alimentação', 'vale', null);
    await confirmarProximo(HOJE);
    const [caiu] = await repo.lancamentosDoMes('2026-12');
    await repo.editarLancamento(caiu!.id, { ...caiu!, descricao: 'Outro nome' });
    expect((await repo.entradasRecebidas()).length).toBe(1);
    await repo.editarLancamento(caiu!.id, { ...caiu!, meioId: vale });
    expect(await repo.entradasRecebidas()).toEqual([]);
  });

  it('chega a quem já usava o app sem mudar nenhuma conta', async () => {
    const antigo = bancoEmMemoria();
    await migrar(antigo, 3);
    await antigo.execAsync(`
      INSERT INTO meios (id, nome, tipo, dia_fechamento, dia_vencimento, criado_em) VALUES
        (1, 'Cartão', 'credito', 9, 15, '2026-12-01'), (2, 'Conta', 'conta', NULL, NULL, '2026-12-01');
      INSERT INTO entradas_fixas (id, descricao, valor_centavos, dia, fim_de_semana, meio_id, criado_em)
        VALUES (1, 'Salário', 500000, 10, 'antecipa', 2, '2026-12-01');
      INSERT INTO lancamentos (id, tipo, descricao, valor_centavos, data, meio_id, categoria_id, quantidade_parcelas) VALUES
        (1, 'gasto', 'Mercado', 30000, '2026-12-22', 1, 1, 2), (2, 'gasto', 'Pix', 7000, '2027-01-20', 2, 2, 1);
      INSERT INTO parcelas (lancamento_id, numero, valor_centavos, competencia) VALUES
        (1, 1, 15000, '2027-01'), (1, 2, 15000, '2027-02'), (2, 1, 7000, '2027-01');`);
    await migrar(antigo);
    expect(await versaoDoBanco(antigo)).toBe(VERSAO_DO_ESQUEMA);
    const volta = new Repositorio(antigo);
    expect((await volta.meios()).map((m) => m.tipo)).toEqual(['credito', 'conta']);
    expect(await resumo(volta, '2027-01', HOJE)).toMatchObject({
      entra: 500000, sai: 22000, sobra: 478000, noVale: 0, noConvenio: 0, proximos: [{ mes: '2027-02', total: 15000 }],
    });
    const [fatura] = await faturasDeAgora(volta, HOJE, regraDoCiclo(await volta.entradasFixas()));
    expect(fatura!.total).toBe(15000);
  });
});
