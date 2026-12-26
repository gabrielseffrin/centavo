import { diaCurto, type Dia } from './datas';
import type { Centavos } from './dinheiro';
import type { Periodo } from './periodo';

/** O que vem embaixo do número grande do Resumo. `passado`: o período já terminou. */
export function fraseDaSobra({ sobra, comFixas, temPrevisao, passado }: {
  sobra: Centavos; comFixas: boolean; temPrevisao: boolean; passado: boolean;
}): string {
  if (passado) return sobra < 0 ? 'faltaram' : temPrevisao ? 'devem ter sobrado' : 'sobraram';
  if (sobra < 0) return comFixas ? 'faltam, contando as contas fixas' : 'faltam para cobrir o que já foi lançado';
  if (comFixas) return `${temPrevisao ? 'devem sobrar' : 'sobram'} depois das contas fixas`;
  return temPrevisao ? 'devem sobrar, com o que já foi lançado' : 'sobram até agora';
}

/** Sem salário não há sobra: o número grande é o que falta pagar ou, no mês que terminou, o que saiu. */
export function fraseDoMes({ dividido, comFixas, passado }: { dividido: boolean; comFixas: boolean; passado: boolean }): string {
  if (passado) return dividido ? 'saíram do seu bolso no mês' : 'saíram no mês';
  return `${dividido ? 'do seu bolso no mês' : 'a pagar no mês'}${comFixas ? ', com as contas fixas' : ''}`;
}

/** De que salário sai uma fatura. Sem isto, com a sobra logo acima, a pessoa descontaria de cabeça o que já saiu dela. */
export function deOndeSai(salario: Dia, { inicio, fim }: Pick<Periodo, 'inicio' | 'fim'>): string {
  if (salario === inicio) return 'já descontada da sobra';
  return salario === fim ? 'do próximo salário' : `do salário de ${diaCurto(salario)}`;
}
