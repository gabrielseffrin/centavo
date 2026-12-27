import { describe, expect, it } from 'vitest';
import { diaBreve } from '@/dominio/datas';
import { categoriasDaFrente, juntarDetalhes, quandoFoi } from '@/dominio/detalhes';
import { iconeSemCategoria } from '@/ui/iconeSemCategoria';

const plano = (texto: string) => texto.replaceAll('\u00A0', ' ');

describe('categorias da frente', () => {
  const todas = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => ({ id }));
  const ids = (usos: [number, number][], escolhida: number | null = null) => categoriasDaFrente(todas, new Map(usos), escolhida).frente.map((c) => c.id);

  it('são as quatro mais usadas, na ordem da lista: quem passa à frente em uso não troca de lugar', () => {
    expect(ids([[8, 9], [2, 1], [5, 30], [3, 4]])).toEqual([2, 3, 5, 8]);
    expect(ids([[8, 90], [2, 1], [5, 3], [3, 4]])).toEqual([2, 3, 5, 8]);
  });
  it('sem uso nenhum, são as primeiras', () => {
    expect(ids([])).toEqual([1, 2, 3, 4]);
    expect(ids([[7, 2]])).toEqual([1, 2, 3, 7]);
  });
  it('a escolhida aparece sempre, uma vez só', () => {
    expect(ids([], 6)).toEqual([1, 2, 3, 4, 6]);
    expect(ids([], 3)).toEqual([1, 2, 3, 4]);
    expect(ids([], 99)).toEqual([1, 2, 3, 4]);
  });
  it('com poucas, aparecem todas e não há o que abrir', () => {
    expect(categoriasDaFrente(todas.slice(0, 5), new Map(), null)).toEqual({ frente: todas.slice(0, 5), temMais: false });
    expect(categoriasDaFrente(todas.slice(0, 6), new Map(), null)).toMatchObject({ temMais: true });
  });
});

describe('a linha fechada do lançamento', () => {
  it('diz o dia e as parcelas', () => {
    expect(quandoFoi('2026-12-20', 1, 5000, '2026-12-20')).toBe('Hoje, à vista');
    expect(quandoFoi('2026-12-19', null, 5000, '2026-12-20')).toBe('Ontem');
    expect(plano(quandoFoi('2026-09-19', 12, 215880, '2026-12-20'))).toBe('19 de setembro, em 12x de R$ 179,90');
  });
  it('nas parcelas que não dividem certo, mostra a que se repete, e não a primeira', () => {
    expect(plano(quandoFoi('2026-12-20', 3, 10000, '2026-12-20'))).toBe('Hoje, em 3x de R$ 33,33');
  });
  it('junta só o que existe', () => {
    expect(juntarDetalhes(['fatura vence 05/01', false, null, 'repete todo mês'])).toBe('Fatura vence 05/01, repete todo mês');
    expect(juntarDetalhes([undefined, false, ''])).toBeUndefined();
  });
});

describe('linhas das listas', () => {
  it('o dia cabe em uma palavra', () => {
    expect(['2026-12-20', '2026-12-19', '2026-12-18', '2026-12-21'].map((d) => diaBreve(d, '2026-12-20'))).toEqual(['Hoje', 'Ontem', '18/12', '21/12']);
  });
  it('sem categoria, só o gasto parece pendente', () => {
    expect([iconeSemCategoria('gasto', false), iconeSemCategoria('receita', true), iconeSemCategoria('receita', false)]).toEqual(['help-outline', 'cash-outline', 'arrow-undo-outline']);
  });
});
