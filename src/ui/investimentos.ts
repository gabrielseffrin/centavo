import { formatarReais, type Centavos } from '@/dominio/dinheiro';
import type { TipoDeInvestimento, TipoDeRegistro } from '@/dominio/investimento';

export const ICONE_DO_INVESTIMENTO: Record<TipoDeInvestimento, string> = {
  cofrinho: 'wallet-outline',
  cdb: 'trending-up-outline',
};

export const NOME_DO_REGISTRO: Record<TipoDeRegistro, string> = {
  inicial: 'Já estava aplicado',
  aplicacao: 'Aplicação',
  resgate: 'Resgate',
  atualizacao: 'Valor atualizado',
};

/** Pode cair: o valor líquido desconta imposto, e um resgate antecipado pode render menos. */
export function frasesDeRendimento(valor: Centavos): { curta: string; ateAgora: string } {
  if (valor === 0) return { curta: 'sem rendimento ainda', ateAgora: 'Sem rendimento registrado ainda.' };
  const curta = `${valor > 0 ? 'rendeu' : 'perdeu'} ${formatarReais(Math.abs(valor))}`;
  return { curta, ateAgora: `${curta[0]!.toUpperCase()}${curta.slice(1)} até agora.` };
}
