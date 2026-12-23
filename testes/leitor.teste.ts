import { afterEach, describe, expect, it, vi } from 'vitest';
import { lerNota, type LinhaLida } from '@/dominio/nota';
import { lerFoto, type Foto } from '@/nota/leitor';
import { leitorFalso } from './falsos/expo';
import { papel } from './falsos/papel';

const TEXTO = `
VIA CLIENTE
PADARIA DO LARGO
CNPJ: 11.222.333/0001-81
23/12/2026 08:00
CREDITO A VISTA        R$ 12,50`;

const BORRADO = TEXTO.replace('12,50', '12.S');

/** O ML Kit devolve os cantos na posição da foto original, mesmo com o giro; só o texto melhora. */
function fotografar(graus: number, ler = (giro: number): LinhaLida[] => papel((graus + giro + 45) % 360 < 90 ? TEXTO : BORRADO, graus)) {
  const espiao = vi.spyOn(leitorFalso, 'ler').mockImplementation(async (_foto, giro) => ler(giro));
  return { linhas: lerFoto({} as Foto), giros: () => espiao.mock.calls.map(([, giro]) => giro) };
}

afterEach(() => vi.restoreAllMocks());

describe('lê a foto', () => {
  it.each([[0, [0]], [5, [0]], [90, [0, 270]], [178, [0, 180]], [270, [0, 90]]])('papel a %i° é lido com os giros %j', async (graus, esperados) => {
    const { linhas, giros } = fotografar(graus);
    expect(lerNota(await linhas, '2026-12-23').total).toMatchObject({ valor: 1250 });
    expect(giros()).toEqual(esperados);
  });

  it('fica com a primeira leitura se a segunda vier vazia', async () => {
    const { linhas } = fotografar(90, (giro) => (giro === 0 ? papel(TEXTO, 90) : []));
    expect(await linhas).toHaveLength(papel(TEXTO).length);
  });

  it('sem texto na foto, não tenta de novo', async () => {
    const { linhas, giros } = fotografar(0, () => []);
    expect(await linhas).toEqual([]);
    expect(giros()).toEqual([0]);
  });
});
