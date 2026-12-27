import { describe, expect, it } from 'vitest';
import { faturasDeAgora } from '@/dados/panorama';
import type { Cartao, Repositorio } from '@/dados/repositorio';
import { mesPorExtenso } from '@/dominio/datas';

const cartao = (id: number, nome: string, diaFechamento: number, diaVencimento: number): Cartao =>
  ({ id, nome, tipo: 'credito', criadoEm: '2026-01-01', ciclo: { diaFechamento, diaVencimento } });

describe('panorama', () => {
  const repo = (paga: boolean) => ({
    meios: async () => [cartao(1, 'Itaú', 28, 5), cartao(2, 'Mercado Pago', 15, 22)],
    totalDaFatura: async (id: number, c: string) => (id === 1 && c === '2026-12' ? 0 : 100),
    parteDosOutros: async () => 0,
    faturaEstaPaga: async () => paga,
    contasFixas: async () => [],
    pagamentosDeContas: async () => [],
    contasDispensadas: async () => [],
  }) as unknown as Repositorio;

  it('põe na frente a fatura fechada que falta pagar', async () => {
    const faturas = await faturasDeAgora(repo(false), '2026-12-22', null);
    expect(faturas.map((f) => [f.cartao.nome, f.competencia, f.situacao])).toEqual([
      ['Mercado Pago', '2026-12', 'fechada'],
      ['Itaú', '2027-01', 'aberta'],
      ['Mercado Pago', '2027-01', 'aberta'],
    ]);
  });
  it('esconde a fechada que já foi paga', async () => {
    expect((await faturasDeAgora(repo(true), '2026-12-22', null)).length).toBe(2);
  });
  it('escreve o mês como título', () => {
    expect(mesPorExtenso('2026-03')).toBe('Março de 2026');
  });
});
