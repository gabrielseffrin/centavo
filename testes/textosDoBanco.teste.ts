import { describe, expect, it } from 'vitest';
import {
  documentoCurto, ehEstorno, guardou, levouOSalario, nomeDaEntrada, pagouFatura, quemPagou, sinalDaEntrada, veioDe, type SinalDaEntrada,
} from '@/dominio/textosDoBanco';

// Os formatos são os dos bancos; nomes, documentos e valores são inventados.
const sinais = (motivo: SinalDaEntrada['motivo'], salario: SinalDaEntrada['salario'], ...textos: string[]) => {
  for (const t of textos) expect(sinalDaEntrada(t, null), t).toEqual({ motivo, salario });
};

describe('o que é cada dinheiro que entrou', () => {
  it('salário, e o que só parece', () => {
    sinais(null, 'do-mes', 'SISPAG SALARIO', 'REMUNERACAO/SALARIO', 'SALARIO EMPRESA XYZ LTDA', 'CRED SAL', 'HOLERITE NOV', 'Pró-labore', 'PRO LABORE EMPRESA X',
      'TED (RECEBIDA) PORTABILIDADE SALARIO', 'SALÁRIO RECEBIDO - PORTABILIDADE -', 'PIX RECEBIDO - SALARIO', 'CRED FOLHA PAGAMENTO', 'CRED INSS 2112', 'CREDITO APOSENTADORIA');
    sinais(null, 'extra', 'PAGTO 13O SALARIO', '13º SALARIO', 'DECIMO TERCEIRO SALARIO PRIMEIRA PARCELA', 'ADIANTAMENTO SALARIAL', 'SALARIO FERIAS', 'CRED ADTO SALARIO', 'PAGTO FERIAS', 'PAGTO 13O', 'PAGAMENTO DE PLR');
    sinais(null, null, 'PIX RECEBIDO PRO LABORE CONTABILIDADE LTDA', 'CRED SALDO ANTERIOR', 'CRED SALAO BELEZA', 'ESTORNO FOLHA DA CIDADE', 'PIX RECEBIDO SALA RIO EVENTOS', 'DEVOLUCAO INSS', 'PIX RECEBIDO FERIAS NA SERRA', 'CRED 13/12 FULANO DE TAL');
    expect(sinalDaEntrada('CREDITO EM CONTA', 'FOLHA_PAGAMENTO')).toEqual({ motivo: null, salario: 'do-mes' });
    expect(sinalDaEntrada('ADIANTAMENTO QUINZENAL', 'FOLHA_PAGAMENTO')).toEqual({ motivo: null, salario: 'extra' });
  });

  it('empréstimo é dívida, mesmo com salário no nome', () => {
    sinais('emprestimo', null, 'ANTECIPACAO 13 SALARIO', 'ANTECIPACAO SALARIAL', 'EMPRESTIMO CONSIGNADO SALARIO', 'CREDITO EMPRESTIMO PESSOAL', 'CRED PESS', 'ANTECIPACAO SAQUE ANIVERSARIO FGTS',
      'CREDITO DO TRABALHADOR', 'CREDIARIO AUTOMATICO', 'LIBERACAO DE CREDITO', 'OPERACOES DE CREDITO', 'Dinheiro emprestado');
    expect(sinalDaEntrada('CREDITO SALARIO', 'OPERACAO_CREDITO').motivo).toBe('emprestimo');
  });

  it('rendimento da conta, e o que tem essa palavra mas é dinheiro novo', () => {
    sinais('rendeu', null, 'REND PAGO APLIC AUT MAIS', 'RENDIMENTOS', 'REMUNERACAO APLICACAO AUTOMATICA', 'RENTAB.INVEST FACILCRED* - DOCTO: 6520162', 'RENDIMENTO POUPANCA', 'CRED JUROS POUPANCA', 'REM BASICA', 'RENDIMENTO CDB');
    sinais(null, null, 'TED RECEBIDA BANCO RENDIMENTO S A', 'RENDIMENTOS DE CLIENTES ABCD11 S/ 20', 'REND. PAGO ABCD4', 'RENDIMENTO FII', 'RENDIMENTO ALUGUEL SALA', 'PIX RECEBIDO REND MOVEIS LTDA', 'PIX RECEBIDO ANA RENDA');
    expect(sinalDaEntrada('Rendimentos', 'RESGATE_APLIC_FINANCEIRA').motivo).toBe('rendeu');
    expect(sinalDaEntrada('CREDITO DIARIO', 'RENDIMENTO_APLIC_FINANCEIRA').motivo).toBe('rendeu');
    for (const t of ['RENDIMENTOS ABCD11', 'DIVIDENDOS', 'JUROS S/CAPITAL', 'JUROS SOBRE O CAPITAL PROPRIO']) expect(sinalDaEntrada(t, 'RENDIMENTO_APLIC_FINANCEIRA').motivo, t).toBeNull();
    expect(sinalDaEntrada('BB ACOES DIVIDENDOS', 'RESGATE_APLIC_FINANCEIRA').motivo).toBe('guardado');
  });

  it('volta de investimento: quem decide é o verbo do banco', () => {
    sinais('guardado', null, 'RES APLIC AUT MAIS', 'Resgate - Cdb Porq Obj Banco X S A', 'RESGATE CDB AUTOMATICO | PIX', 'INT RESGATE CDB', 'RESGATE FUNDO DI', 'RESG.AUTOM.INVEST FACIL', 'RESGATE CONTAMAX AUTOMATICO',
      'BX AUTOM POUPANCA', 'REND.FACIL Rende Facil', 'RESGATE TESOURO DIRETO', 'Resgate caixinha viagem', 'Dinheiro retirado Cofrinho X', 'ESTORNO APLICACAO', 'VENCIMENTO CDB');
    sinais('talvez-guardado', null, 'CREDITO LCA CONTABILIDADE LTDA', 'TRANSF LCI ENGENHARIA', 'PIX RECEBIDO CAIXINHA DOS PROFESSORES', 'TRANSF POUPANCA', 'RESGATE AUTOMATICO', 'RESGATE DE SEGURO', 'TED CORRETORA EXEMPLO CV', 'Liberação de dinheiro');
    sinais(null, null, 'PIX RECEBIDO RESENDE MATERIAIS', 'PIX RECEBIDO RESTAURANTE SOL', 'PIX RECEBIDO JOAO TESOURO', 'PIX RECEBIDO CORRETORA DE SEGUROS SOL', 'LOJA RESGATE PET', 'ESTORNO COMPRA LOJA X', 'DEP DINHEIRO ATM');
    expect(sinalDaEntrada('QUALQUER TEXTO', 'TRANSFERENCIA_SALDO_RESERVADO').motivo).toBe('guardado');
    expect(sinalDaEntrada('CRED AUTOMATICO', 'RESGATE_APLIC_FINANCEIRA').motivo).toBe('guardado');
  });

  it('a fatura que voltou para a conta', () => {
    sinais('talvez-fatura', null, 'ESTORNO PAGAMENTO FATURA', 'DEVOLUCAO PAGTO CARTAO', 'DEV PAGAMENTO CARTAO DE CREDITO', 'SALDO CREDOR CARTAO');
  });
});

describe('o que sai da conta e não é gasto', () => {
  it.each([['TED PORTABILIDADE SALARIO', null, true], ['PORTABILIDADE', null, true], ['QUALQUER', 'PORTABILIDADE_SALARIO', true], ['PORTABILIDADE CLARO FIXO', null, false], ['PIX ENVIADO SALARIO MARIA', null, false]])(
    'levou o salário: %s', (t, operacao, certo) => { expect(levouOSalario(t, operacao)).toBe(certo); });
  it.each([['RENDE FACIL Rende Facil', true], ['Aplicação Rende Fácil', true], ['APL FUNDO DI', true], ['APLICACAO CONTAMAX', true], ['PIX ENVIADO FUNDO SOL', false], ['PAG BOLETO LCA CONTABILIDADE', false], ['PADARIA RENDER', false],
    ['PAG BOLETO INVESTIMENTO CURSOS', false]])('guardou: %s', (t, certo) => { expect(guardou(t)).toBe(certo); });
  it.each([['PAGAMENTO CARTAO CREDITO BCE 31/10 12:14 CARTAO X', 'fatura'], ['Pagamento efetuado - Pagamento Fatura - FULANO DE TAL', 'talvez-fatura'], ['PAGAMENTO CARTAO DE TODOS', null], ['PAG BOLETO FATURA ENERGIA', null]])(
    'pagou fatura: %s', (t, certo) => { expect(pagouFatura(t)).toBe(certo); });
});

it.each([['PIX DEVOLUCAO 1/3', true], ['PIX DEVOLUC', true], ['Reembolso recebido pelo Pix', true], ['PIX RECEBIDO ESTEVAO', false], ['PIX RECEBIDO DEVOTO MOVEIS', false], ['CREDITO ESTORNO', true]])(
  'estorno: %s', (t, certo) => { expect(ehEstorno(t)).toBe(certo); });

it.each([
  ['529.982.247-25', '982247'], ['52998224725', '982247'], ['***.982.247-**', '982247'], ['•••.982.247-••', '982247'], ['xxx982247xx', '982247'], ['11.222.333/0001-81', '11222333000181'],
  ['12.ABC.345/01DE-36', '12ABC34501DE36'], ['X2.ABC.345/01DE-36', 'X2ABC34501DE36'], ['00052998224725', '982247'], ['00.000.000/0001-91', '00000000000191'], ['982247', null], ['00000000000', null], ['', null], [null, null],
])('documento %s vira %s', (cru, certo) => { expect(documentoCurto(cru)).toBe(certo); });

describe('de quem veio', () => {
  it.each([
    ['Pix recebido - Fulano de Tal', 'Fulano de Tal'], ['Transferência Recebida|FULANO DE TAL', 'Fulano de Tal'], ['PIX RECEBIDO Empresa Exemplo Ltda', 'Empresa Exemplo'],
    ['PIX RECEBIDO - REM: EMPRESA TESTE LTDA 05/10', 'Empresa Teste'], ['PIX RECEBIDO - REM FULANO DE TAL 06/10 - DOCTO: 000000', 'Fulano de Tal'], ['PIX TRANSF FULANO04/09', 'Fulano'],
    ['CRED PIX CHAVE', 'Pix recebido'], ['CRED PIX CHAVE BELTRANA SOUZA', 'Beltrana Souza'], ['PIX RECEBIDO PIX RECEBIDO', 'Pix recebido'], ['Pix recebido Cp :12345678-FULANO DE TAL', 'Fulano de Tal'],
    ['Pix - Recebido 26/10 12:34 52998224725 FULANO DE TAL', 'Fulano de Tal'], ['Transferência recebida pelo Pix - FULANO DE TAL - •••.982.247-•• - BANCO X (0001) Agência: 1 Conta: 123-4', 'Fulano de Tal'],
    ['TED 001.1234.FULANO DE TAL', 'Fulano de Tal'], ['TED 11.222.333/0001-80', 'Transferência recebida'], ['PIX RECEBIDO DEPOSITO DA CONSTRUCAO', 'Deposito da Construcao'],
    ['Depósito J Silva 28/11', 'J Silva'], ['DEP DINHEIRO ATM', 'Depósito em dinheiro'], ['DEP CHEQUE CAIXA AG', 'Depósito em cheque'], ['SALARIO EMPRESA XYZ LTDA', 'Salario Empresa Xyz'],
    ['PIX RECEBIDO MESMA TITULARIDADE', 'Pix recebido'], ['PIX RECEBIDO 0710 FULANO', 'Fulano'], ['PIX RECEBIDO 99 TECNOLOGIA', '99 Tecnologia'], ['PIX DEVOLUCAO 1/3', 'Pix devolvido'], ['***', 'Entrada'],
    ['Pix - Recebido 26/10 12:34 ***.982.247-** FULANO DE TAL', 'Fulano de Tal'], ['CRED PIX QR COD EST', 'Pix recebido'], ['PIX QR CODE DINAMICO FULANO', 'Fulano'],
    ['Transferência recebida 26/10 4711 16812-2 FULANO DE', 'Fulano De'], ['Pix recebido: "FULANO DE TAL"', 'Fulano de Tal'], ['CRED TED FULANO', 'Fulano'], ['CRED PIX QR CODE ESTER LIMA', 'Ester Lima'],
  ])('%s vira %s', (texto, nome) => { expect(nomeDaEntrada(texto)).toBe(nome); });

  it('diz quando o texto não traz o nome', () => {
    expect(['PIX RECEBIDO', 'CRED PIX CHAVE', 'TED', 'SISPAG SALARIO', 'PIX RECEBIDO BIA'].map(quemPagou)).toEqual(['', '', '', null, 'Bia']);
  });

  it.each([
    ['Ana', 'PIX RECEBIDO ANA PAULA SOUZA', true], ['Ana', 'PIX RECEBIDO BANANA MIX', false], ['Ana', 'PIX RECEBIDO MARIANA LIMA', false], ['Ana', 'PIX RECEBIDO DROGARIA SANTA ANA', false],
    ['Ana Souza', 'PIX RECEBIDO ANA PAULA SOUZ', true], ['Ana Souza', 'PIX RECEBIDO ANA LIMA', false], ['Ju', 'PIX RECEBIDO JU MODAS', false], ['Ju', 'CRED JUROS', false], ['Mãe', 'PIX RECEBIDO MARIA', false],
    ['Ana Sá', 'PIX TRANSF ANA SA18/12', true], ['Ana Sá', 'PIX TRANSF ANA PAU18/12', false], ['João Santos', 'PIX TRANSF JOAO SA18/12', true], ['João', 'PIX TRANSF JOAO S25/12', true], ['Rosa', 'PIX RECEBIDO CASA DA ROSA', false], ['Ana', 'ANA', false],
  ])('%s em %s: %s', (pessoa, texto, certo) => { expect(veioDe(pessoa, texto)).toBe(certo); });
});
