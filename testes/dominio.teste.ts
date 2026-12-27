import { describe, expect, it } from 'vitest';
import { diaNoMes, diasEntre, diaPorExtenso, somarMeses } from '@/dominio/datas';
import { comTecla, dividirEmParcelas, formatarReais, type Tecla } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra, situacaoDaFatura } from '@/dominio/fatura';
import { problemaDaSenha } from '@/dominio/senha';
import { emDia, esperaRestante, type Tentativas } from '@/dominio/tentativas';

describe('dinheiro', () => {
  it('formata em reais', () => {
    expect(formatarReais(0)).toBe('R$\u00A00,00');
    expect(formatarReais(123456789)).toBe('R$\u00A01.234.567,89');
    expect(formatarReais(-5)).toBe('−R$\u00A00,05');
  });
  it('recebe os dígitos pela direita', () => {
    const digitar = (...teclas: Tecla[]) => teclas.reduce(comTecla, 0);
    expect(digitar('4', '5', '9', '9')).toBe(4599);
    expect(digitar('0', '00', '5', '00')).toBe(500);
    expect(digitar('1', '2', '3', 'apagar')).toBe(12);
    expect(digitar('1', 'apagar', 'apagar')).toBe(0);
    expect(digitar('1', '2', 'zerar', '7')).toBe(7);
  });
  it('para no maior valor em vez de estourar', () => {
    const maior = 99_999_999_999;
    expect(comTecla(maior, '9')).toBe(maior);
    expect(comTecla(1_000_000_000, '00')).toBe(1_000_000_000);
    expect(comTecla(1_000_000_000, '0')).toBe(10_000_000_000);
  });
  it('nunca perde centavos ao parcelar', () => {
    expect(dividirEmParcelas(10000, 3)).toEqual([3334, 3333, 3333]);
    for (const total of [1, 99, 100, 12345, 999999]) {
      for (let n = 1; n <= 48; n++) {
        expect(dividirEmParcelas(total, n).reduce((a, b) => a + b)).toBe(total);
      }
    }
  });
});

describe('datas', () => {
  it('soma meses atravessando o ano', () => {
    expect(somarMeses('2026-12', 1)).toBe('2027-01');
    expect(somarMeses('2026-01', -1)).toBe('2025-12');
    expect(somarMeses('2026-11', 14)).toBe('2028-01');
  });
  it('ajusta dia que não existe no mês', () => {
    expect(diaNoMes('2026-02', 31)).toBe('2026-02-28');
    expect(diaNoMes('2028-02', 31)).toBe('2028-02-29');
  });
  it('conta dias e descreve', () => {
    expect(diasEntre('2026-12-22', '2027-01-05')).toBe(14);
    expect(diaPorExtenso('2026-12-21', '2026-12-22')).toBe('Ontem');
    expect(diaPorExtenso('2025-03-04', '2026-12-22')).toBe('4 de março de 2025');
  });
});

describe('fatura', () => {
  const viraOMes = { diaFechamento: 28, diaVencimento: 5 };
  const mesmoMes = { diaFechamento: 3, diaVencimento: 10 };

  it('identifica a fatura pelo mês do vencimento', () => {
    expect(faturaDaCompra('2026-12-22', viraOMes)).toBe('2027-01');
    expect(faturaDaCompra('2026-12-02', mesmoMes)).toBe('2026-12');
  });
  it('compra no dia do fechamento vai para a próxima', () => {
    expect(faturaDaCompra('2026-12-27', viraOMes)).toBe('2027-01');
    expect(faturaDaCompra('2026-12-28', viraOMes)).toBe('2027-02');
    expect(faturaDaCompra('2026-12-03', mesmoMes)).toBe('2027-01');
  });
  it('respeita o ajuste manual', () => {
    expect(faturaDaCompra('2026-12-27', viraOMes, 1)).toBe('2027-02');
  });
  it('fecha no último dia em meses curtos', () => {
    const dia31 = { diaFechamento: 31, diaVencimento: 10 };
    expect(faturaDaCompra('2026-02-27', dia31)).toBe('2026-03');
    expect(faturaDaCompra('2026-02-28', dia31)).toBe('2026-04');
  });
  it('as datas e a regra da compra concordam em qualquer ciclo', () => {
    for (let f = 1; f <= 31; f++) {
      for (let v = 1; v <= 31; v++) {
        const ciclo = { diaFechamento: f, diaVencimento: v };
        for (const dia of ['2026-01-31', '2026-02-28', '2026-03-01', '2026-12-31', '2028-02-29']) {
          const { abertura, fechamento, vencimento } = datasDaFatura(faturaDaCompra(dia, ciclo), ciclo);
          expect(dia >= abertura && dia < fechamento, `${dia} ${f}/${v}`).toBe(true);
          expect(vencimento >= fechamento, `${dia} ${f}/${v}`).toBe(true);
        }
      }
    }
  });
  it('classifica a situação', () => {
    const s = (fatura: string, paga = false) => situacaoDaFatura(fatura, viraOMes, '2026-12-30', paga);
    expect(s('2027-03')).toBe('futura');
    expect(s('2027-02')).toBe('aberta');
    expect(s('2027-01')).toBe('fechada');
    expect(s('2026-12')).toBe('vencida');
    expect(s('2026-12', true)).toBe('paga');
  });
});

describe('tentativas de senha', () => {
  const agora = 1_000_000_000;
  it('libera as cinco primeiras e depois aumenta a espera', () => {
    expect(esperaRestante({ falhas: 4, quando: agora }, agora)).toBe(0);
    expect(esperaRestante({ falhas: 5, quando: agora }, agora)).toBe(30_000);
    expect(esperaRestante({ falhas: 7, quando: agora }, agora + 60_000)).toBe(240_000);
    expect(esperaRestante({ falhas: 50, quando: agora }, agora)).toBe(3_600_000);
  });
  it('religar o aparelho recomeça a espera, sem perdoar as falhas', () => {
    const religado = emDia({ falhas: 7, quando: agora }, 20_000);
    expect(religado).toEqual({ falhas: 7, quando: 20_000 });
    expect(esperaRestante(religado, 20_000)).toBe(300_000);
    expect(esperaRestante(religado, 320_000)).toBe(0);
  });
  it('o que foi guardado antes, com a hora do Android, também recomeça', () => {
    const antigas = { falhas: 5, ultimaFalha: 1_700_000_000_000 } as unknown as Tentativas;
    expect(emDia(antigas, 9_000)).toEqual({ falhas: 5, quando: 9_000 });
  });
  it('a espera cumprida não volta ao religar, e a falha seguinte continua a crescer', () => {
    const correndo = { falhas: 7, quando: agora };
    expect(emDia(correndo, agora + 299_999)).toBe(correndo);
    const cumprida = emDia(correndo, agora + 300_000);
    expect(cumprida.falhas).toBe(7);
    for (const ligadoHa of [0, 20_000, agora * 2]) {
      expect(emDia(cumprida, ligadoHa)).toBe(cumprida);
      expect(esperaRestante(cumprida, ligadoHa)).toBe(0);
    }
    expect(esperaRestante({ falhas: cumprida.falhas + 1, quando: 20_000 }, 20_000)).toBe(900_000);
  });
});

describe('senha', () => {
  it('recusa o que é fácil', () => {
    expect(problemaDaSenha('curta', 'curta')).toMatch(/8 caracteres/);
    expect(problemaDaSenha('12345678', '12345678')).toMatch(/adivinhar/);
    expect(problemaDaSenha('aaaaaaaa', 'aaaaaaaa')).toMatch(/adivinhar/);
    expect(problemaDaSenha('café com pão', 'cafe com pão')).toMatch(/diferentes/);
    expect(problemaDaSenha('café com pão', 'café com pão')).toBeNull();
  });
});
