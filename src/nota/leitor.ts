import { requireOptionalNativeModule, type SharedRefType } from 'expo';
import type { LinhaLida } from '@/dominio/nota';
import { giroDoPapel } from '@/dominio/nota/fileiras';
import { MODO_DE_TESTE } from '@/seguranca/modoDeTeste';
import { NOTA_DE_EXEMPLO } from './exemplo';

export type Foto = SharedRefType<'image'>;

type LeitorNativo = { ler(foto: Foto, giro: number): Promise<LinhaLida[]> };

/** `modules/leitor-de-nota`. O Expo Go não o inclui: lá, toda foto vira a mesma nota inventada. */
const leitor = requireOptionalNativeModule<LeitorNativo>('LeitorDeNota');

/** Lê no próprio aparelho e não guarda nada. Quem tirou a foto é quem a solta da memória. */
export async function lerFoto(foto: Foto): Promise<LinhaLida[]> {
  if (!leitor) {
    if (MODO_DE_TESTE) return NOTA_DE_EXEMPLO;
    throw new Error('O leitor de notas não está neste app.');
  }
  const linhas = await leitor.ler(foto, 0);
  const { quarto } = giroDoPapel(linhas);
  if (quarto === 0) return linhas;
  // Papel deitado: com o texto de pé, a leitura sai melhor. Os cantos voltam sempre na posição
  // da foto original, então o papel continua deitado neles, do mesmo lado.
  const dePe = await leitor.ler(foto, 360 - quarto);
  return dePe.length > 0 && giroDoPapel(dePe).quarto === quarto ? dePe : linhas;
}
