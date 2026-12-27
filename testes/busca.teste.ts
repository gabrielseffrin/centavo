import { describe, expect, it } from 'vitest';
import { nomeQueAchou, preparar, procurar } from '@/dominio/busca';

const item = (id: string, textos: string[], valor: number, parcelas = 1, escondidos: (string | null)[] = []) =>
  ({ id, escondidos, busca: preparar({ textos, escondidos, valor, parcelas }) });
const itens = [
  item('padaria', ['Padaria do Largo', 'Restaurante', 'Cartão azul'], 1250),
  item('pão', ['Pão de queijo', 'Mercado', 'Conta'], 5000),
  item('bicicleta', ['Bicicleta', 'Lazer', 'Cartão azul'], 123456, 10, ['LOJA DO PEDAL LTDA', 'PG *PEDAL 01/10']),
  item('farmácia', ['Farmácia 50', 'Saúde', 'Cartão verde'], 4990),
];
const achar = (termo: string) => procurar(itens, termo).map((i) => i.id);

describe('busca', () => {
  it('não liga para acento, maiúscula nem ordem das palavras', () => {
    expect(achar('PAO')).toEqual(['pão']);
    expect(achar('farmacia')).toEqual(['farmácia']);
    expect(achar('azul padaria')).toEqual(['padaria']);
    expect(achar('padaria verde')).toEqual([]);
  });

  it('vazio não acha nada, e não acha tudo', () => {
    expect(achar('')).toEqual([]);
    expect(achar('   ')).toEqual([]);
    expect(achar('R$')).toEqual([]);
  });

  it('procura o valor da compra e o da parcela', () => {
    expect(achar('50')).toEqual(['pão', 'farmácia']);
    expect(achar('49,9')).toEqual(['farmácia']);
    expect(achar('1.234,56')).toEqual(['bicicleta']);
    expect(achar('R$ 1234')).toEqual(['bicicleta']);
    expect(achar('R$123,45')).toEqual(['bicicleta']);
    expect(achar('123,51')).toEqual(['bicicleta']);
    expect(achar('12')).toEqual(['padaria']);
    expect(achar('0,50')).toEqual([]);
  });

  it('acha pelo nome no banco ou na nota, e diz qual foi', () => {
    expect(achar('pedal')).toEqual(['bicicleta']);
    const bicicleta = itens[2]!;
    expect(nomeQueAchou(bicicleta, bicicleta.escondidos, 'pedal ltda')).toBe('LOJA DO PEDAL LTDA');
    expect(nomeQueAchou(bicicleta, bicicleta.escondidos, 'pg')).toBe('PG *PEDAL 01/10');
    expect(nomeQueAchou(bicicleta, bicicleta.escondidos, 'bici')).toBeNull();
    expect(nomeQueAchou(bicicleta, bicicleta.escondidos, '123,45')).toBeNull();
  });
});
