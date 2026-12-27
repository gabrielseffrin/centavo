import { describe, expect, it } from 'vitest';
import { aindaPesam, identidade, mesesSemAparecer, proximoVencimento, reconhecerPagamentos, saiEm, type ContaConhecida, type Pagamento } from '@/dominio/contasFixas';
import { chaveDeQuemCobra } from '@/dominio/textosDoBanco';

const CICLO = { diaFechamento: 28, diaVencimento: 5 };
const conta = (c: Partial<ContaConhecida> = {}): ContaConhecida =>
  ({ id: 1, descricao: 'Internet', valor: 9990, dia: 15, ciclo: null, criadaEm: '2026-10-01', encerradaEm: null, ...identidade('Internet', [{ descricao: 'PAG BOLETO CLARO', documento: null }]), ...c });
const pagou = (p: Partial<Pagamento> = {}): Pagamento => ({ descricao: 'PAG BOLETO CLARO 12/2026', documento: null, valor: 9990, dia: '2026-12-15', noCredito: false, ...p });
const nada = () => false;
const respondidos = (...meses: string[]) => ({ mes }: { mes: string }) => meses.includes(mes);

it.each([
  ['VIVO FIXO', ['DEB AUTOM VIVO FIXO 08/2026 0000123', 'DA VIVO FIXO 12345678', 'DEBITO AUTOMATICO VIVO FIXO']],
  ['FULANO DE TAL', ['PIX ENVIADO - DES: FULANO DE TAL 28/08 - DOCTO: 1232065', 'PIX TRANSF FULANO DE TAL05/12', 'Transferência enviada|FULANO DE TAL', 'PIX QRS FULANO DE TAL 10/12']],
  ['COPEL DIS', ['PAGAMENTO DE BOLETO OUTROS BANCOS COPEL-DIS', 'PAG BOLETO COPEL-DIS 12/2026']], ['SPOTIFY', ['EBN *SPOTIFY', 'EBN*SPOTIFY', 'Spotify']], ['NETFLIX', ['NETFLIX.COM', 'NETFLIX.COM.BR', 'DL*NETFLIX']],
  ['CONDOMINIO SOL', ['PAG BOLETO CONDOMINIO SOL DEZ/26', 'PAG BOLETO CONDOMINIO SOL JANEIRO 2027']], ['ACADEMIA 24 7', ['ACADEMIA 24/7']], ['CLARO FLEX', ['CLARO FLEX']], ['CLARO', ['DA CLARO']], ['VINCI ESCOLA', ['DA VINCI ESCOLA']],
  ['ESCOLA SOL MENSALIDADE', ['PAG BOLETO ESCOLA SOL MENSALIDADE DEZEMBRO', 'PAG BOLETO ESCOLA SOL MENSALIDADE MARÇO']], ['MARCO LIMA', ['PIX ENVIADO MARCO LIMA']],
  ['ESCOLA SOL MENSALIDADE', ['PAG BOLETO ESCOLA SOL MENSALIDADE DEZEMBRO/2026', 'PAG BOLETO ESCOLA SOL MENSALIDADE JANEIRO/2027', 'PAG BOLETO ESCOLA SOL MENSALIDADE DEZEMBRO 10/12', 'PAG BOLETO ESCOLA SOL MENSALIDADE JANEIRO 10/01', 'PIX ENVIADO ESCOLA SOL MENSALIDADE DEZEMBRO 10:22']],
  ['ESCOLA SOL MENSALIDADE DE', ['PAG BOLETO ESCOLA SOL MENSALIDADE DE DEZEMBRO DE 2026', 'PAG BOLETO ESCOLA SOL MENSALIDADE DE JANEIRO DE 2027']],
  ['99 99', ['99* 99*']], ['1001', ['1001']], ['COND LUA', ['COND LUA 10.12.2026', 'COND LUA 10-01-27']],
  ['MARIA', ['PIX TRANSF MARIA 05/12', 'PIX ENVIADO MARIA 05/01']], ['ANA MARTINS', ['PIX ENVIADO ANA MARTINS 05/12', 'PIX ENVIADO - DES: ANA MARTINS 05/01 - DOCTO: 123456']],
  ['MARCO', ['PIX ENVIADO MARCO 05/12', 'PIX ENVIADO MARCO 05/01/2027', 'PIX ENVIADO MARCO 10:22']], ['EDITORA ABRIL', ['EDITORA ABRIL 12/2026', 'EDITORA ABRIL 01/2027']], ['SETOR 10', ['SETOR 10']],
  [null, ['PIX ENVIADO', 'PIX ENVIADO 05/12', 'PAGAMENTO DE BOLETO', 'PAG BOLETO ITAU UNIBANCO S/A', 'PAG TIT 12345678', 'APPLE.COM/BILL', 'GOOGLE *PLAY', 'TED', 'DEBITO AUTOMATICO',
    'INT PAG TIT BANCO 237', 'PAG TIT INT 237000111222', 'ENVIO PIX', 'DEB PIX CHAVE', 'Pix - Enviado', 'Pagamento de boleto efetuado', 'PIX QR CODE DINAMICO 05/12', 'INT TED', 'BOLETO PAGO', 'MOBILE PAG TIT 123']],
])('quem cobra: %s', (chave, textos) => {
  expect(textos.map(chaveDeQuemCobra)).toEqual(textos.map(() => chave));
});

describe('o que está em aberto', () => {
  const meses = (hoje: string, c = conta(), respondido: typeof nada | ReturnType<typeof respondidos> = nada) => aindaPesam(c, respondido, hoje, '2027-01-31').map((v) => v.dia);
  it('o atrasado vale até vencer o seguinte, e nunca há dois', () => {
    expect(meses('2026-12-14')).toEqual(['2026-11-15', '2026-12-15', '2027-01-15']);
    expect(meses('2026-12-15')).toEqual(['2026-12-15', '2027-01-15']);
    expect(meses('2027-01-14')).toEqual(['2026-12-15', '2027-01-15']);
  });
  it('respondido, de antes do cadastro ou de conta encerrada não conta; dia 31 cai no último do mês', () => {
    expect(meses('2026-12-14', conta(), respondidos('2026-11', '2026-12'))).toEqual(['2027-01-15']);
    expect(meses('2026-12-20', conta({ criadaEm: '2026-12-20' }))).toEqual(['2027-01-15']);
    expect(meses('2026-12-15', conta({ encerradaEm: '2026-12-10' }))).toEqual([]);
    expect(aindaPesam(conta({ dia: 31 }), nada, '2027-02-10', '2027-02-28').map((v) => v.dia)).toEqual(['2027-01-31', '2027-02-28']);
  });
  it('conta há quantos meses não aparece', () => {
    expect([mesesSemAparecer(conta(), nada, '2026-12-15'), mesesSemAparecer(conta(), nada, '2026-12-16'), mesesSemAparecer(conta(), respondidos('2026-11'), '2026-12-16')])
      .toEqual([['2026-11', '2026-10'], ['2026-12', '2026-11', '2026-10'], ['2026-12']]);
  });
});

describe('quando sai do bolso', () => {
  const sai = (hoje: string, ciclo: typeof CICLO | null = null, dia = '2026-12-15') => saiEm({ conta: conta({ ciclo }), mes: '2026-12', dia }, hoje);
  it('na conta, no vencimento, ou hoje se já passou', () => { expect([sai('2026-12-01'), sai('2026-12-20')]).toEqual(['2026-12-15', '2026-12-20']); });
  it('no crédito, com a fatura; a cobrança que não veio passa para a aberta', () => {
    expect([sai('2026-12-01', CICLO), sai('2026-12-20', CICLO), sai('2026-12-29', CICLO)]).toEqual(['2027-01-05', '2027-01-05', '2027-02-05']);
    expect([sai('2026-12-30', CICLO, '2026-12-27'), sai('2027-01-02', CICLO, '2026-12-27')]).toEqual(['2027-01-05', '2027-02-05']);
  });
});

describe('reconhecer o pagamento', () => {
  const contas = [conta()];
  const ver = (gasto: Pagamento, cs = contas, hoje = '2026-12-14') =>
    (reconhecerPagamentos([gasto], cs.flatMap((c) => aindaPesam(c, respondidos('2026-11'), hoje, '2027-02-28'))).get(gasto) ?? []).map((r) => `${r.conta.descricao} ${r.mes} ${r.certa ? 'certa' : 'talvez'}`);
  it.each([
    ['a luz que variou', { valor: 15000 }, ['Internet 2026-12 certa']], ['dois meses juntos', { valor: 19980 }, ['Internet 2026-12 talvez']], ['meio mês', { valor: 4995 }, ['Internet 2026-12 talvez']], ['outra coisa no mesmo lugar', { valor: 90000 }, []],
    ['adiantado demais para saber o mês', { dia: '2026-12-01' }, ['Internet 2026-12 talvez']], ['pago pelo cartão desta vez', { noCredito: true }, ['Internet 2026-12 talvez']],
    ['outra linha, com outro valor', { descricao: 'CLARO FLEX', valor: 6000 }, []], ['nome cortado, valor igual', { descricao: 'CLAR' }, ['Internet 2026-12 talvez']],
    ['boleto sem nome, valor perto', { descricao: 'PAG BOLETO', valor: 10100 }, ['Internet 2026-12 talvez']], ['boleto sem nome, longe do dia', { descricao: 'PAG BOLETO', dia: '2026-12-07' }, []],
    ['mercado do mesmo valor', { descricao: 'MERCADO BOM' }, []],
  ])('%s', (_, gasto, veio) => { expect(ver(pagou(gasto))).toEqual(veio); });

  it('a conta que nunca apareceu no banco pergunta pelo valor e pelo dia; a que já apareceu, não', () => {
    expect(ver(pagou({ descricao: 'EMPRESA QUALQUER' }), [conta(identidade('Internet', []))])).toEqual(['Internet 2026-12 talvez']);
    const conhecida = conta(identidade('Internet', [{ descricao: 'PAG BOLETO CLARO', documento: '11222333000181' }]));
    expect(ver(pagou({ descricao: 'MERCADO BOM' }), [conhecida])).toEqual([]);
    expect(ver(pagou({ descricao: 'PAG BOLETO', documento: '11222333000181' }), [conhecida])).toEqual(['Internet 2026-12 certa']);
    // A empresa de cobrança emite boletos de muita gente.
    expect(ver(pagou({ descricao: 'PAG BOLETO', documento: '11222333000181', valor: 15000 }), [conhecida])).toEqual(['Internet 2026-12 talvez']);
    expect(ver(pagou({ descricao: 'PAG BOLETO DENTISTA', documento: '11222333000181' }), [conhecida])).toEqual(['Internet 2026-12 talvez']);
  });
  it('texto que serve para qualquer um só liga com o valor exato', () => {
    const aluguel = conta({ descricao: 'Aluguel', valor: 150000, ...identidade('Aluguel', [{ descricao: 'PIX ENVIADO 15/11', documento: null }]) });
    expect([ver(pagou({ descricao: 'PIX ENVIADO 15/12', valor: 150000 }), [aluguel]), ver(pagou({ descricao: 'PIX ENVIADO', valor: 151000 }), [aluguel]), ver(pagou({ descricao: 'PIX ENVIADO', valor: 5000 }), [aluguel])])
      .toEqual([['Aluguel 2026-12 certa'], ['Aluguel 2026-12 talvez'], []]);
  });
  it('com o documento de outra pessoa, o nome igual só pergunta', () => {
    const aluguel = conta({ descricao: 'Aluguel', valor: 150000, ...identidade('Aluguel', [{ descricao: 'PIX TRANSF MARIA D05/11', documento: '982247' }]) });
    const paraMaria = (documento: string | null) => ver(pagou({ descricao: 'PIX TRANSF MARIA D13/12', valor: 80000, documento }), [aluguel]);
    expect([paraMaria('982247'), paraMaria(null), paraMaria('111222')]).toEqual([['Aluguel 2026-12 certa'], ['Aluguel 2026-12 certa'], ['Aluguel 2026-12 talvez']]);
  });
  it('no cartão, o reajuste pergunta', () => {
    const streaming = conta({ descricao: 'Streaming', valor: 5590, ciclo: CICLO, ...identidade('Streaming', [{ descricao: 'NETFLIX.COM', documento: null }]) });
    const cobrou = (valor: number) => ver(pagou({ descricao: 'NETFLIX.COM.BR', valor, noCredito: true }), [streaming]);
    expect([cobrou(5990), cobrou(6990)]).toEqual([['Streaming 2026-12 certa'], ['Streaming 2026-12 talvez']]);
  });
  it('duas linhas da mesma operadora: um vencimento tem um pagamento certo só', () => {
    const [a, b] = [pagou({ valor: 9990 }), pagou({ valor: 10990, dia: '2026-12-16' })];
    const veio = reconhecerPagamentos([b, a], aindaPesam(conta(), respondidos('2026-11'), '2026-12-14', '2026-12-31'));
    expect([veio.get(a)?.map((r) => r.certa), veio.get(b)]).toEqual([[true], undefined]);
  });
  describe('dois gastos disputando', () => {
    const quem = (gastos: Pagamento[], contas: ContaConhecida[]) => {
      const veio = reconhecerPagamentos(gastos, contas.flatMap((c) => aindaPesam(c, respondidos('2026-11'), '2026-12-14', '2026-12-31')));
      return gastos.map((g) => veio.get(g)?.map((r) => `${r.conta.descricao}${r.certa ? '' : '?'}`).join() ?? '');
    };
    const vivo = (descricao: string, valor: number, dia: number) => conta({ id: dia, descricao, valor, dia, ...identidade(descricao, [{ descricao: 'DA VIVO', documento: null }]) });
    const cobrou = (valor: number, dia: string, emDuvida = false) => pagou({ descricao: 'DA VIVO', valor, dia, emDuvida });

    it('o valor exato vale mais que o dia', () => {
      expect(quem([cobrou(10000, '2026-12-11'), cobrou(6000, '2026-12-12')], [vivo('Celular', 6000, 10), vivo('Internet', 10000, 12)])).toEqual(['Internet', 'Celular']);
    });
    it('sem valor exato, quem decide é o dia', () => {
      expect(quem([cobrou(16000, '2026-12-10'), cobrou(19000, '2026-12-20')], [vivo('Luz de casa', 20000, 10), vivo('Luz da loja', 15000, 20)])).toEqual(['Luz de casa', 'Luz da loja']);
    });
    it('a compra em dúvida fica com o que sobrar', () => {
      expect(quem([cobrou(10000, '2026-12-12', true), cobrou(10400, '2026-12-13')], [vivo('Internet', 10000, 12)])).toEqual(['', 'Internet']);
      expect(quem([cobrou(10000, '2026-12-12', true)], [vivo('Internet', 10000, 12)])).toEqual(['Internet']);
    });
  });
});

it('o próximo vencimento de uma conta que só começa mais para a frente', () => {
  const futura = conta({ criadaEm: '2027-01-15' });
  expect([proximoVencimento(futura, nada, '2026-12-10'), proximoVencimento(futura, respondidos('2027-01'), '2026-12-10')]).toEqual(['2027-01-15', '2027-02-15']);
});

it('o próximo vencimento pula o que já foi pago', () => {
  expect([proximoVencimento(conta(), nada, '2026-12-15'), proximoVencimento(conta(), nada, '2026-12-16'), proximoVencimento(conta(), respondidos('2026-12', '2027-01'), '2026-12-10')])
    .toEqual(['2026-12-15', '2027-01-15', '2027-02-15']);
});
