import { describe, expect, it } from 'vitest';
import { separarPerguntas } from '@/dominio/perguntas';
import { deOndeSai, fraseDaSobra, fraseDoMes } from '@/dominio/sobra';

describe('perguntas do Resumo', () => {
  const p = (nome: string, fixa = false) => ({ nome, fixa });
  const ver = (...perguntas: ReturnType<typeof p>[]) => {
    const { aVista, resto } = separarPerguntas(perguntas);
    return [aVista.map((q) => q.nome).join(''), resto.map((q) => q.nome).join('')];
  };

  it('mostra três e guarda o resto', () => {
    expect(ver()).toEqual(['', '']);
    expect(ver(p('a'), p('b'), p('c'))).toEqual(['abc', '']);
    expect(ver(p('a'), p('b'), p('c'), p('d'), p('e'))).toEqual(['abc', 'de']);
  });
  it('não esconde uma só', () => expect(ver(p('a'), p('b'), p('c'), p('d'))).toEqual(['abcd', '']));
  it('nunca esconde as fixas, e mantém a ordem', () => {
    expect(ver(p('a'), p('b'), p('c'), p('d'), p('X', true))).toEqual(['abX', 'cd']);
    expect(ver(p('X', true), p('a'), p('Y', true), p('b'), p('Z', true), p('W', true))).toEqual(['XYZW', 'ab']);
  });
});

describe('frase da sobra', () => {
  const dizer = (sobra: number, d: Partial<Parameters<typeof fraseDaSobra>[0]> = {}) => fraseDaSobra({ sobra, comFixas: false, temPrevisao: false, passado: false, ...d });

  it('diz se ainda é previsão e se conta as contas fixas', () => {
    expect(dizer(100, { comFixas: true })).toBe('sobram depois das contas fixas');
    expect(dizer(100, { comFixas: true, temPrevisao: true })).toBe('devem sobrar depois das contas fixas');
    expect(dizer(100)).toBe('sobram até agora');
    expect(dizer(100, { temPrevisao: true })).toBe('devem sobrar, com o que já foi lançado');
    expect(dizer(-100, { comFixas: true, temPrevisao: true })).toBe('faltam, contando as contas fixas');
    expect(dizer(-100)).toBe('faltam para cobrir o que já foi lançado');
  });
  it('o que já passou não sobra mais', () => {
    expect([dizer(100, { passado: true }), dizer(100, { passado: true, temPrevisao: true }), dizer(-100, { passado: true })]).toEqual(['sobraram', 'devem ter sobrado', 'faltaram']);
  });
  it('sem salário, o número é o que falta pagar', () => {
    const mes = (d: Partial<Parameters<typeof fraseDoMes>[0]>) => fraseDoMes({ dividido: false, comFixas: false, passado: false, ...d });
    expect([mes({ comFixas: true }), mes({ dividido: true })]).toEqual(['a pagar no mês, com as contas fixas', 'do seu bolso no mês']);
    expect([mes({ passado: true }), mes({ passado: true, dividido: true })]).toEqual(['saíram no mês', 'saíram do seu bolso no mês']);
  });
  it('a fatura diz de que salário sai', () => {
    const periodo = { inicio: '2026-12-01', fim: '2027-01-01' };
    expect(['2026-11-01', '2026-12-01', '2027-01-01', '2027-02-01'].map((dia) => deOndeSai(dia, periodo)))
      .toEqual(['do salário de 01/11', 'já descontada da sobra', 'do próximo salário', 'do salário de 01/02']);
  });
});
