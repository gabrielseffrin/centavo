import { crc32 } from 'node:zlib';
import { File, Paths } from 'expo-file-system';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Banco } from '@/dados/banco';
import { migrar } from '@/dados/esquema';
import { anosComLancamentos, folhasDaPlanilha } from '@/dados/planilha';
import { Repositorio, type DadosDoLancamento } from '@/dados/repositorio';
import { montarPlanilha } from '@/dominio/planilha';
import { apagarPlanilhas, gerarPlanilha } from '@/seguranca/planilha';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';

/** Lê o ZIP pelo índice do fim, como fazem os programas de planilha. */
function abrir(zip: Uint8Array): Map<string, string> {
  const dados = Buffer.from(zip);
  const fim = dados.length - 22;
  expect(dados.readUInt32LE(fim)).toBe(0x06054B50);
  let onde = dados.readUInt32LE(fim + 16);
  const partes = new Map<string, string>();
  for (let i = 0; i < dados.readUInt16LE(fim + 10); i++) {
    expect(dados.readUInt32LE(onde)).toBe(0x02014B50);
    const [crc, tamanho, titulo, local] = [dados.readUInt32LE(onde + 16), dados.readUInt32LE(onde + 24), dados.readUInt16LE(onde + 28), dados.readUInt32LE(onde + 42)];
    const nome = dados.toString('utf8', onde + 46, onde + 46 + titulo);
    expect(dados.readUInt32LE(local)).toBe(0x04034B50);
    const comeco = local + 30 + dados.readUInt16LE(local + 26) + dados.readUInt16LE(local + 28);
    const conteudo = dados.subarray(comeco, comeco + tamanho);
    expect(crc32(conteudo)).toBe(crc);
    expect(dados.readUInt32LE(local + 14)).toBe(crc);
    partes.set(nome, conteudo.toString('utf8'));
    onde += 46 + titulo;
  }
  expect(onde).toBe(fim);
  return partes;
}

describe('arquivo da planilha', () => {
  it('o que veio do banco é sempre texto, nunca fórmula nem XML', () => {
    const partes = abrir(montarPlanilha([{ nome: 'Folha', larguras: [10], linhas: [['Nome'], ['=HYPERLINK("http://x")'], ['<v>&"'], ['a\u0000b\uD83D']] }]));
    const folha = partes.get('xl/worksheets/sheet1.xml')!;
    expect(folha).not.toContain('<f>');
    expect(folha).not.toContain('HYPERLINK');
    expect(folha).toContain('<c r="A2" t="s"><v>1</v></c>');
    expect(partes.get('xl/sharedStrings.xml')).toContain('=HYPERLINK(&quot;http://x&quot;)</t></si><si><t xml:space="preserve">&lt;v&gt;&amp;&quot;</t></si><si><t xml:space="preserve">ab</t>');
  });

  it('um código do Excel dentro do nome continua sendo só texto', () => {
    const textos = abrir(montarPlanilha([{ nome: 'F', larguras: [1], linhas: [['_x0041_ e _x']] }])).get('xl/sharedStrings.xml')!;
    expect(textos).toContain('>_x005F_x0041_ e _x</t>');
  });

  it('valor é número, e data é data', () => {
    const folha = abrir(montarPlanilha([{ nome: 'F', larguras: [1, 1, 1, 1], linhas: [['A', { mes: '2026-12' }], [{ dia: '2026-12-25' }, { reais: -123456 }, null, 3]] }])).get('xl/worksheets/sheet1.xml')!;
    // 25/12/2026 é o dia 46381 nas planilhas, e 01/12, o 46357.
    expect(folha).toContain('<c r="A2" s="3"><v>46381</v></c><c r="B2" s="2"><v>-1234.56</v></c><c r="D2"><v>3</v></c>');
    expect(folha).toContain('<c r="B1" s="5"><v>46357</v></c>');
  });

  it('passa da coluna Z', () => {
    const folha = abrir(montarPlanilha([{ nome: 'F', larguras: Array(60).fill(5), linhas: [Array(60).fill('x')] }])).get('xl/worksheets/sheet1.xml')!;
    for (const onde of ['Z1', 'AA1', 'AZ1', 'BA1', 'BH1']) expect(folha).toContain(`r="${onde}"`);
    expect(folha).toContain('ref="A1:BH1"');
  });
});

const NOTA = [[], ['Só os seus gastos. A compra parcelada conta uma parcela por mês, mesmo a de anos anteriores.']];

describe('o que vai na planilha', () => {
  let banco: Banco;
  let repo: Repositorio;
  let cartao: number;
  let conta: number;
  let mercado: number;
  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date('2026-10-01T12:00:00'), toFake: ['Date'] });
    banco = bancoEmMemoria();
    await migrar(banco);
    repo = new Repositorio(banco);
    cartao = await repo.criarMeio('Cartão', 'credito', { diaFechamento: 28, diaVencimento: 5 });
    conta = await repo.criarMeio('Conta', 'conta', null);
    mercado = (await repo.categorias()).find((c) => c.nome === 'Mercado')!.id;
    vi.setSystemTime(new Date('2026-12-12T12:00:00'));
  });
  afterEach(() => { vi.useRealTimers(); apagarPlanilhas(); });
  const lancar = (d: Partial<DadosDoLancamento> = {}, final: string | null = null) => repo.criarLancamento(
    { tipo: 'gasto', descricao: 'Feira', valor: 10000, data: '2026-12-10', meioId: cartao, categoriaId: mercado, parcelas: 1, ajusteFatura: 0, ...d },
    final ? { cnpj: '11222333000181', loja: 'LOJA INVENTADA', finalDoCartao: final } : null);

  it('uma linha por lançamento, do mais antigo ao mais novo, e o estorno negativo', async () => {
    await lancar({ data: '2026-12-11', tipo: 'receita', valor: 500, descricao: 'Devolução' });
    await lancar({ parcelas: 3 });
    await lancar({ data: '2026-12-12', tipo: 'receita', valor: 900, meioId: conta, categoriaId: null, descricao: 'Venda' });
    const [lancamentos, porMes] = await folhasDaPlanilha(repo, null);
    expect(lancamentos!.linhas).toEqual([
      ['Data', 'Tipo', 'Descrição', 'Categoria', 'Onde', 'Parcelas', 'Valor da compra'],
      [{ dia: '2026-12-10' }, 'Gasto', 'Feira', 'Mercado', 'Cartão', 3, { reais: 10000 }],
      [{ dia: '2026-12-11' }, 'Estorno', 'Devolução', 'Mercado', 'Cartão', 1, { reais: -500 }],
      [{ dia: '2026-12-12' }, 'Entrada', 'Venda', null, 'Conta', 1, { reais: 900 }],
    ]);
    expect(porMes!.linhas).toEqual([
      ['Categoria', { mes: '2026-12' }, { mes: '2027-01' }, { mes: '2027-02' }],
      ['Mercado', { reais: 2834 }, { reais: 3333 }, { reais: 3333 }],
      ['Total', { reais: 2834 }, { reais: 3333 }, { reais: 3333 }],
      ...NOTA,
    ]);
    for (const folha of [lancamentos!, porMes!]) for (const linha of folha.linhas.filter((l) => l.length > 1)) expect(linha.length).toBe(folha.larguras.length);
  });

  it('com outra pessoa no cartão, diz de quem é cada um, e a soma por mês é só do dono', async () => {
    const pessoaId = await repo.criarPessoa('Ana');
    await lancar({ pessoaId });
    await lancar({ valor: 100, categoriaId: null });
    const [lancamentos, porMes] = await folhasDaPlanilha(repo, null);
    expect(lancamentos!.linhas.map((l) => l[5])).toEqual(['De quem', 'Ana', 'Eu']);
    expect(porMes!.linhas.slice(1)).toEqual([['Sem categoria', { reais: 100 }], ['Total', { reais: 100 }], ...NOTA]);
  });

  it('o convênio na folha de outra pessoa não parece gasto do dono', async () => {
    const convenio = await repo.criarMeio('Convênio', 'conta', null);
    await banco.runAsync(`UPDATE meios SET modalidade = 'convenio', desconto = 'outro' WHERE id = ?`, [convenio]);
    await lancar({ meioId: convenio });
    await lancar({ valor: 700 });
    const [lancamentos, porMes] = await folhasDaPlanilha(repo, null);
    expect(lancamentos!.linhas.map((l) => l[5])).toEqual(['De quem', 'Outra pessoa', 'Eu']);
    expect(porMes!.linhas[1]).toEqual(['Mercado', { reais: 700 }]);
  });

  it('o CPF ou CNPJ que o banco pôs no nome não vai', async () => {
    const nomes = ['529.982.247-25 Maria Inventada', 'Pix Maria Inventada 52998224725', '11.222.333/0001-81 Loja Inventada', 'Boleto 11222333000181', '11222333000181', 'Pedido 123456'];
    for (const descricao of nomes) await lancar({ descricao });
    const [lancamentos] = await folhasDaPlanilha(repo, null);
    expect(lancamentos!.linhas.slice(1).map((l) => l[2])).toEqual(
      ['***.982.247-** Maria Inventada', 'Pix Maria Inventada ***.982.247-**', 'Loja Inventada', 'Boleto', 'Sem nome', 'Pedido 123456']);
  });

  it('leva só o ano escolhido', async () => {
    await lancar({ data: '2025-12-20', parcelas: 2 });
    await lancar({ data: '2026-12-10', valor: 700 });
    expect(await anosComLancamentos(repo)).toEqual(['2026', '2025']);
    const [lancamentos, porMes] = await folhasDaPlanilha(repo, '2026');
    expect(lancamentos!.linhas).toHaveLength(2);
    expect(porMes!.linhas.at(-3)).toEqual(['Total', { reais: 5000 }, { reais: 700 }]);
  });

  it('não leva final de cartão, CNPJ, nome na nota nem nome no banco, e o arquivo some depois', async () => {
    const id = await lancar({}, '4321');
    await repo.criarConexao('item-1', 'Banco');
    await banco.runAsync(`INSERT INTO compras_do_banco (conta_id, meio_id, tipo, descricao, valor_centavos, parcelas, dia, pendente, situacao, lancamento_id)
      VALUES ('conta-inventada', ?, 'gasto', 'PG *FEIRA NO BANCO', 10000, 1, '2026-12-10', 0, 'lancada', ?)`, [cartao, id]);
    // A busca acha por estes nomes, mas eles não saem do aparelho.
    expect(await repo.todosOsLancamentos()).toMatchObject([{ loja: 'LOJA INVENTADA', noBanco: 'PG *FEIRA NO BANCO', meioTipo: 'credito' }]);
    const arquivo = await gerarPlanilha(repo, null);
    expect(arquivo.name).toBe('centavo-2026-12-12.xlsx');
    const tudo = [...abrir(await arquivo.bytes()).values()].join('');
    expect(tudo).toContain('Feira');
    for (const segredo of ['4321', '11222333', 'LOJA INVENTADA', 'FEIRA NO BANCO', 'conta-inventada', 'item-1']) expect(tudo).not.toContain(segredo);
    new File(Paths.cache, 'outro.centavo').create();
    apagarPlanilhas();
    expect(Paths.cache.list().map((f) => f.name)).toEqual(['outro.centavo']);
    new File(Paths.cache, 'outro.centavo').delete();
  });
});
