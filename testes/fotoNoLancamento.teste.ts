import { beforeEach, describe, expect, it } from 'vitest';
import type { Banco } from '@/dados/banco';
import { migrar } from '@/dados/esquema';
import { paraRetomar, prepararNovo, rascunho } from '@/dados/rascunho';
import { Repositorio, type DadosDaNota, type DadosDoLancamento } from '@/dados/repositorio';
import { lerNota } from '@/dominio/nota';
import { preencherDoBanco, serveParaLancar } from '@/nota/preencher';
import { escreverRelatorio } from '@/nota/relatorio';
import { bancoEmMemoria } from './falsos/bancoEmMemoria';
import { papel } from './falsos/papel';

// Tudo inventado, como em nota.teste.ts.
const HOJE = '2026-12-23';
const CICLO = { diaFechamento: 28, diaVencimento: 5 };
const CNPJ = '11222333000181';

let banco: Banco;
let repo: Repositorio;
let itau: number;
let conta: number;

beforeEach(async () => {
  banco = bancoEmMemoria();
  await migrar(banco);
  repo = new Repositorio(banco);
  itau = await repo.criarMeio('Itaú', 'credito', CICLO);
  conta = await repo.criarMeio('Conta', 'conta', null);
});

const fotografar = (texto: string, digitado: Partial<DadosDoLancamento> = {}) =>
  preencherDoBanco(repo, lerNota(papel(texto), HOJE), HOJE, digitado);

const gasto = (d: Partial<DadosDoLancamento> = {}): DadosDoLancamento => ({
  tipo: 'gasto', descricao: 'Compra', valor: 6270, data: '2026-12-22', meioId: itau, categoriaId: 1, parcelas: 1, ajusteFatura: 0, ...d,
});
const daNota = (d: Partial<DadosDaNota> = {}): DadosDaNota => ({ cnpj: null, loja: null, finalDoCartao: null, ...d });

const nota = (pagamento = 'CARTAO DE CREDITO', cnpj = '11.222.333/0001-81') => `
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${cnpj}
VALOR TOTAL R$   62,70
FORMA DE PAGAMENTO   VALOR PAGO R$
${pagamento}   62,70
 NFC-e No 000123456 Serie 001 22/12/2026 18:30:00`;

const comprovante = (linha = 'CREDITO A VISTA', final = '4821') => `
cielo   VIA CLIENTE
LOJA DO PEDAL
CNPJ: 11.222.333/0001-81
22/12/2026 14:20
VISA   ************${final}
${linha}   62,70`;

describe('a foto abre o lançamento preenchido', () => {
  it('com o que leu, sem gravar nada', async () => {
    const lido = await fotografar(nota());
    expect(lido.dados).toEqual(gasto({ descricao: 'Mercado Boa Esquina', categoriaId: null }));
    expect(lido.nota).toEqual({ cnpj: CNPJ, loja: 'Mercado Boa Esquina', finalDoCartao: null });
    expect(lido.digitado).toEqual({});
    expect(lido.conferir).toEqual({
      valor: undefined, data: undefined, descricao: undefined, meioId: undefined,
      parcelas: { texto: 'O papel não diz se foi parcelado.', opcoes: [], lembrete: true },
    });
    expect(await repo.lancamentosDoMes('2026-12')).toEqual([]);
  });

  it('com o total em dúvida, o valor fica zerado e as opções aparecem', async () => {
    const { dados, conferir } = await fotografar('PADARIA DO LARGO\n22/12/2026 07:10\nTOTAL   100,00\nDESCONTO   10,00');
    expect(dados.valor).toBe(0);
    expect(conferir.valor).toMatchObject({ texto: 'Há desconto ou taxa, e não sei se já está no total.', opcoes: [9000, 10000] });
  });

  it('valor lido uma vez só vem preenchido, com um lembrete', async () => {
    const { dados, conferir } = await fotografar(comprovante());
    expect(dados.valor).toBe(6270);
    expect(conferir.valor).toEqual({ texto: 'O valor apareceu uma vez só no papel. Confira.', opcoes: [], lembrete: true });
  });

  it('venda negada nunca vem com o valor preenchido', async () => {
    const { dados, conferir } = await fotografar(comprovante().replace('VISA ', 'TRANSACAO NEGADA\nVISA '));
    expect(dados.valor).toBe(0);
    expect(conferir.valor).toMatchObject({ texto: 'Não parece uma compra concluída.', opcoes: [6270] });
  });

  it('sem a data no papel, fica a de hoje e o aviso', async () => {
    const { dados, conferir } = await fotografar('PADARIA DO LARGO\nTOTAL R$   12,00');
    expect(dados.data).toBe(HOJE);
    expect(conferir.data?.texto).toBe('Não achei a data. Ficou a de hoje.');
  });

  it('o nome e a categoria digitados ficam; no resto, vale o papel', async () => {
    const { dados } = await fotografar(nota(), { descricao: 'Ceia', categoriaId: 6, valor: 100, data: HOJE });
    expect(dados).toMatchObject({ descricao: 'Ceia', categoriaId: 6, valor: 6270, data: '2026-12-22' });
  });

  it('onde o papel se cala, fica o que a pessoa já tinha posto', async () => {
    const digitado = { tipo: 'receita', valor: 4590, data: '2026-12-20', meioId: conta, parcelas: 3 } as const;
    const { dados, conferir } = await fotografar('MERCADO BOA ESQUINA LTDA\nCNPJ: 11.222.333/0001-81\nOBRIGADO', digitado);
    expect(dados).toMatchObject(digitado);
    expect(Object.values(conferir).filter(Boolean)).toEqual([]);
  });

  it('a fatura ajustada à mão fica, mas só no meio em que foi ajustada', async () => {
    const ajustada = { meioId: itau, ajusteFatura: 1 };
    expect((await fotografar(nota(), ajustada)).dados).toMatchObject(ajustada);
    expect((await fotografar(nota('CARTAO DE DEBITO'), ajustada)).dados).toMatchObject({ meioId: conta, ajusteFatura: 0 });
  });

  it('o cartão que a pessoa escolheu vence, menos quando o papel diz que não foi ele', async () => {
    const outro = await repo.criarMeio('Mercado Pago', 'credito', CICLO);
    await repo.criarLancamento(gasto({ meioId: itau }));
    const noCredito = await fotografar(nota(), { meioId: outro });
    expect([noCredito.dados.meioId, noCredito.conferir.meioId]).toEqual([outro, undefined]);
    const noDebito = await fotografar(nota('CARTAO DE DEBITO'), { meioId: outro });
    expect(noDebito.dados.meioId).toBe(conta);
    expect(noDebito.conferir.meioId).toMatchObject({ texto: 'Foi pago no débito. Confira se é este.', lembrete: false });
  });

  it('foto da mesa não abre lançamento; nota só com o CNPJ abre', () => {
    const serve = (texto: string) => serveParaLancar(lerNota(texto ? papel(texto) : [], HOJE));
    expect(serve('')).toBe(false);
    expect(serve('22/12/2026 18:20')).toBe(false);
    expect(serve('CNPJ: 11.222.333/0001-81')).toBe(true);
    expect(serve(nota())).toBe(true);
  });
});

describe('com o que foi pago', () => {
  it('débito vai para a conta, mesmo que o último uso tenha sido o cartão', async () => {
    await repo.criarLancamento(gasto());
    expect((await fotografar(nota('CARTAO DE DEBITO'))).dados.meioId).toBe(conta);
  });

  it('vale e convênio vão cada um para o seu, sem perguntar', async () => {
    const vale = await repo.criarMeio('Alimentação', 'vale', null, 50000);
    const convenio = await repo.salvarConvenio('Convênio', { doMeuSalario: false, entradaId: null, diaFechamento: null });
    for (const [pagamento, meioId] of [['VALE ALIMENTACAO', vale], ['CONVENIO', convenio]] as const) {
      const { dados, conferir } = await fotografar(nota(pagamento));
      expect([dados.meioId, conferir.meioId]).toEqual([meioId, undefined]);
    }
    const refeicao = await fotografar(comprovante('VALOR').replace('VISA ', 'ALELO REFEICAO '));
    expect([refeicao.dados.meioId, refeicao.conferir.meioId]).toEqual([vale, undefined]);
  });

  it('sem o vale cadastrado, não deixa nenhum cartão marcado', async () => {
    const { dados, conferir } = await fotografar(nota('VALE ALIMENTACAO'));
    expect(dados.meioId).toBe(0);
    expect(conferir.meioId?.texto).toBe('Foi pago com vale. Se não estiver na lista, cadastre na Carteira e continue pelo Resumo.');
  });

  it('com dois cartões, pergunta na primeira vez e depois reconhece o final', async () => {
    const outro = await repo.criarMeio('Mercado Pago', 'credito', CICLO);
    const primeira = await fotografar(comprovante());
    expect(primeira.nota.finalDoCartao).toBe('4821');
    expect(primeira.conferir.meioId?.texto).toBe('Foi pago no crédito, cartão final 4821. Confira se é este.');
    await repo.criarLancamento({ ...primeira.dados, meioId: outro }, primeira.nota);
    await repo.criarLancamento(gasto({ meioId: itau })); // o último usado passa a ser o outro cartão

    const segunda = await fotografar(comprovante());
    expect([segunda.dados.meioId, segunda.conferir.meioId]).toEqual([outro, undefined]);
    expect((await fotografar(comprovante('CREDITO A VISTA', '9999'))).conferir.meioId).toBeDefined();
  });

  it('o mesmo cartão no crédito e no débito: vale o que o papel diz', async () => {
    await repo.criarLancamento(gasto({ meioId: itau }), daNota({ finalDoCartao: '4821' }));
    await repo.criarLancamento(gasto({ meioId: conta }), daNota({ finalDoCartao: '4821' }));
    expect((await fotografar(comprovante('CREDITO A VISTA'))).dados.meioId).toBe(itau);
    expect((await fotografar(comprovante('DEBITO A VISTA'))).dados.meioId).toBe(conta);
  });

  it('cartão conhecido não cala a dúvida quando o papel não diz se foi crédito ou débito', async () => {
    await repo.criarLancamento(gasto({ meioId: itau }), daNota({ finalDoCartao: '4821' }));
    const { dados, conferir } = await fotografar(comprovante('VALOR'));
    expect(dados.meioId).toBe(itau);
    expect(conferir.meioId?.texto).toBe('O papel não diz como foi pago. Confira.');
  });

  it('parcelas só onde dá para parcelar; onde não dá, avisa', async () => {
    const parcelado = nota().replace(' NFC-e', 'PARCELADO EM 3X DE R$ 20,90\n NFC-e');
    expect((await fotografar(parcelado)).dados.parcelas).toBe(3);
    const noDebito = await fotografar(parcelado.replace('CREDITO', 'DEBITO'));
    expect(noDebito.dados).toMatchObject({ parcelas: 3, meioId: conta });
    expect(noDebito.conferir.meioId).toEqual({ texto: 'O papel diz 3x, e Conta não parcela. Confira.', opcoes: [] });
  });
});

describe('loja conhecida', () => {
  it('sugere o nome e a categoria que a pessoa usou por último', async () => {
    const { dados, nota: lida } = await fotografar(nota());
    const id = await repo.criarLancamento({ ...dados, categoriaId: 1 }, lida);
    await repo.editarLancamento(id, { ...dados, descricao: 'Mercadinho', categoriaId: 4 });
    expect((await fotografar(nota())).dados).toMatchObject({ descricao: 'Mercadinho', categoriaId: 4 });
  });

  it('outra filial serve, mas a própria vem antes; outra empresa não serve', async () => {
    await repo.criarLancamento(gasto({ descricao: 'Esta' }), daNota({ cnpj: CNPJ }));
    await repo.criarLancamento(gasto({ descricao: 'Filial' }), daNota({ cnpj: '11222333000262' }));
    await repo.criarLancamento(gasto({ descricao: 'Outra empresa' }), daNota({ cnpj: '99888777000100' }));
    expect(await repo.ultimaCompraNaLoja(CNPJ, null)).toMatchObject({ descricao: 'Esta' });
    expect(await repo.ultimaCompraNaLoja('11222333000343', null)).toMatchObject({ descricao: 'Filial' });
    expect(await repo.ultimaCompraNaLoja('99888666000195', null)).toBeNull();
  });

  it('sem CNPJ, reconhece pelo nome que já foi digitado à mão, com ou sem acento', async () => {
    await repo.criarLancamento(gasto({ descricao: 'mercádo boa esquina', categoriaId: 4 }));
    expect((await fotografar(nota())).dados).toMatchObject({ descricao: 'mercádo boa esquina', categoriaId: 4 });
    expect(await repo.ultimaCompraNaLoja(null, null)).toBeNull();
  });

  it('loja que a pessoa renomeou é reconhecida mesmo com o CNPJ mal lido', async () => {
    const { dados, nota: lida } = await fotografar(nota());
    await repo.criarLancamento({ ...dados, descricao: 'Mercadinho', categoriaId: 4 }, lida);
    const malLida = await fotografar(nota('CARTAO DE CREDITO', '11.222.333/0001-87'));
    expect(malLida.nota.cnpj).toBeNull();
    expect(malLida.dados).toMatchObject({ descricao: 'Mercadinho', categoriaId: 4 });
  });

  it('no mesmo nome, vale a compra mais recente', async () => {
    await repo.criarLancamento(gasto({ descricao: 'Loja do Pedal', categoriaId: 1 }), daNota({ cnpj: CNPJ }));
    await repo.criarLancamento(gasto({ descricao: 'Loja do Pedal', categoriaId: 6 }));
    expect(await repo.ultimaCompraNaLoja(null, 'Loja do Pedal')).toMatchObject({ categoriaId: 6 });
  });

  it('"Gasto", que a tela grava quando falta o nome, não vira nome de loja', async () => {
    await repo.criarLancamento(gasto({ descricao: 'Gasto', categoriaId: 4 }), daNota({ cnpj: CNPJ }));
    expect((await fotografar(nota())).dados).toMatchObject({ descricao: 'Mercado Boa Esquina', categoriaId: 4 });
  });
});

describe('gasto repetido', () => {
  it('acha o que já foi lançado à mão, e a foto só completa', async () => {
    const id = await repo.criarLancamento(gasto({ descricao: 'Mercado', categoriaId: 4 }));
    const { dados, nota: lida } = await fotografar(nota());
    const igual = await repo.gastoIgual(dados, lida.cnpj);
    expect(igual).toMatchObject({ id, descricao: 'Mercado', meioNome: 'Itaú' });
    await repo.completarComNota(id, lida);
    expect(await repo.lancamentosDoMes('2026-12')).toEqual([expect.objectContaining({ id, descricao: 'Mercado', valor: 6270 })]);
    // Agora a loja é conhecida, com o nome e a categoria dele.
    expect((await fotografar(nota())).dados).toMatchObject({ descricao: 'Mercado', categoriaId: 4 });
  });

  it('a mesma nota fotografada duas vezes', async () => {
    const { dados, nota: lida } = await fotografar(nota());
    const id = await repo.criarLancamento(dados, lida);
    expect(await repo.gastoIgual(dados, lida.cnpj)).toMatchObject({ id });
  });

  it('a nota e o comprovante da maquininha, com CNPJs diferentes', async () => {
    const id = await repo.criarLancamento(gasto(), daNota({ cnpj: CNPJ }));
    await repo.criarLancamento(gasto({ descricao: 'Outro igual' }), daNota({ cnpj: '99888666000195' }));
    expect(await repo.gastoIgual(gasto(), '99888777000100')).toMatchObject({ descricao: 'Outro igual' });
    expect(await repo.gastoIgual(gasto(), CNPJ)).toMatchObject({ id });
  });

  it('outro valor, outro dia ou uma receita não são repetição', async () => {
    await repo.criarLancamento(gasto(), daNota({ cnpj: CNPJ }));
    await repo.criarLancamento(gasto({ tipo: 'receita', valor: 5000, categoriaId: null, meioId: conta }));
    const achar = (d: Partial<DadosDoLancamento>) => repo.gastoIgual(gasto(d), CNPJ);
    expect(await achar({ valor: 6271 })).toBeNull();
    expect(await achar({ data: '2026-12-21' })).toBeNull();
    expect(await achar({ valor: 5000 })).toBeNull();
    expect(await achar({})).not.toBeNull();
  });

  it('completar não troca o que já estava gravado', async () => {
    const id = await repo.criarLancamento(gasto(), daNota({ cnpj: CNPJ, finalDoCartao: '4821' }));
    await repo.completarComNota(id, { cnpj: '99888777000100', loja: null, finalDoCartao: '9999' });
    expect(await repo.meiosDoCartao('4821')).toEqual([itau]);
    expect(await repo.meiosDoCartao('9999')).toEqual([]);
    expect((await repo.ultimaCompraNaLoja(CNPJ, null))).not.toBeNull();
    expect(await repo.ultimaCompraNaLoja('99888777000100', null)).toBeNull();
  });
});

it('quem já usa o app recebe os campos novos sem perder nada', async () => {
  const antigo = bancoEmMemoria();
  await migrar(antigo, 4);
  await antigo.execAsync(`INSERT INTO meios (id, nome, tipo, criado_em) VALUES (1, 'Conta', 'conta', '2026-10-01');
    INSERT INTO lancamentos (id, tipo, descricao, valor_centavos, data, meio_id) VALUES (1, 'gasto', 'Feira', 6270, '2026-12-22', 1);
    INSERT INTO parcelas (lancamento_id, numero, valor_centavos, competencia) VALUES (1, 1, 6270, '2026-12');`);
  await migrar(antigo);
  const depois = new Repositorio(antigo);
  expect(await depois.lancamentosDoMes('2026-12')).toEqual([expect.objectContaining({ descricao: 'Feira', valor: 6270 })]);
  expect(await depois.gastoIgual(gasto(), CNPJ)).toMatchObject({ id: 1 });
});

describe('o arquivo enviado', () => {
  const enviado = (texto: string) => escreverRelatorio(papel(texto), lerNota(papel(texto), HOJE), gasto());

  it.each([
    'CHAVE DE ACESSO\n3526 1211 2223 3300 0181\n6500 1000 0123 4514 0718 2360', '3526 1211 2223 3300 0181 6500 1000 0123 4514\n0718 2360',
    'Chave 3526.1211.2223.3300.0181.6500.1OO0.0123.4514.0718.2360',
  ])('esconde a chave quebrada ou mal lida: %s', (texto) => {
    for (const bloco of ['1211', '6500', '0123', '0718', '2360']) expect(enviado(`LOJA DO PEDAL\n${texto}`)).not.toContain(bloco);
  });

  it.each(['************   4821', 'XXXX.XXXX.XXXX.4821', '****-4821', 'FINAL DO CARTAO: 4821', 'Cartao terminado em 4821', '************ 48 21'])(
    'esconde o final do cartão: %s', (texto) => expect(enviado(`LOJA DO PEDAL\n${texto}`)).not.toMatch(/48 ?21/));

  it.each(['529. 982.247-25', '529.982.247 -25', '529.982.247-2S', '529982247,25', '5Z9.982.247-25'])(
    'esconde o CPF longe do rótulo: %s', (texto) => expect(enviado(`CPF DO CONSUMIDOR\nLOJA DO PEDAL\n${texto}`)).not.toMatch(/982/));

  it('mantém o que serve para corrigir a leitura', () => {
    const texto = enviado('CNPJ: 11.222.333/0001-81\nCARTAO DE CREDITO   1234,56\nTOTAL..........1234,56\nMASTERCARD 22/12/2026');
    for (const trecho of ['11.222.333/0001-81', 'CARTAO DE CREDITO   1234,56', '...1234,56', '22/12/2026']) expect(texto).toContain(trecho);
  });

  it.each(['SAT No. 000.123.456   22/12/2026 07:31', 'DOC 000123456 22/12/2026', 'COD 123456789   45,90'])(
    'não confunde com CPF o número antes da data ou do valor: %s', (linha) => expect(enviado(`LOJA DO PEDAL\n${linha}`)).toContain(linha));
});

it('o arquivo enviado leva o papel sem CPF, chave nem final do cartão', () => {
  const linhas = papel(`${comprovante()}
Visa final 7733
CPF: 529.982.247-25
FULANA DE TAL
Consumidor: Fulana de Tal
3526 1211 2223 3300 0181 6500 1000 0123 4514 0718 2360`);
  const texto = escreverRelatorio(linhas, lerNota(linhas, HOJE), gasto({ valor: 7270 }));
  expect(texto).toContain('CREDITO A VISTA');
  expect(texto).toContain('-> 7270');
  for (const segredo of ['4821', '7733', '529.982', 'FULANA', 'Fulana', '3526']) expect(texto).not.toContain(segredo);
});

describe('lançamento em andamento', () => {
  const guardar = (digitado: Partial<DadosDoLancamento>, lido: DadosDaNota | null = null) =>
    rascunho.guardar({ dados: gasto({ descricao: '', valor: 0, ...digitado }), nota: lido, conferir: {}, digitado });

  it('quem só tocou em uma opção não tem o que retomar, e o próximo começa do zero', () => {
    guardar({ data: '2026-12-22', meioId: conta });
    expect(rascunho.ler()).not.toBeNull();
    expect(paraRetomar()).toBeNull();
    prepararNovo();
    expect(rascunho.ler()).toBeNull();
  });

  it('o próximo lançamento retoma o digitado, mas não herda a foto', () => {
    guardar({ valor: 4590 });
    prepararNovo();
    expect(paraRetomar()?.dados.valor).toBe(4590);
    guardar({}, daNota({ cnpj: CNPJ }));
    expect(paraRetomar()).not.toBeNull();
    prepararNovo();
    expect(rascunho.ler()).toBeNull();
  });
});
