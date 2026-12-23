import type { Convenio } from '@/dados/repositorio';

export function descreverConvenio({ desconto }: Convenio): string {
  if (!desconto.doMeuSalario) return 'Descontado do salário de outra pessoa';
  return desconto.entradaId === null ? 'Falta dizer de qual salário sai' : 'Descontado do seu salário';
}
