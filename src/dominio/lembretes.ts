import type { Dia } from './datas';
import { somarDias } from './periodo';

/** Aparece com o app trancado e fica fora do banco cifrado: o texto nunca leva valor nem nome. */
export type Lembrete = { dia: Dia; texto: string };
/** Os vencimentos que ainda não foram pagos. */
export type Vencimentos = { faturas: Dia[]; contas: Dia[]; contasNoCartao: Dia[] };

const AVISOS: { de: keyof Vencimentos; antes: number; um: string; varios: string }[] = [
  { de: 'faturas', antes: 3, um: 'Uma fatura vence em 3 dias', varios: 'faturas vencem em 3 dias' },
  { de: 'faturas', antes: 1, um: 'Uma fatura vence amanhã', varios: 'faturas vencem amanhã' },
  { de: 'contas', antes: 1, um: 'Uma conta fixa vence amanhã', varios: 'contas fixas vencem amanhã' },
  { de: 'contasNoCartao', antes: 1, um: 'Uma conta fixa cai no cartão amanhã', varios: 'contas fixas caem no cartão amanhã' },
];

/** De hoje em diante, em ordem. Os do mesmo dia viram um só. A hora, e se o de hoje já apareceu, é `modules/lembretes` que sabe. */
export function lembretesDe(vencimentos: Vencimentos, hoje: Dia): Lembrete[] {
  return AVISOS.flatMap(({ de, antes, um, varios }) => {
    const quantos = new Map<Dia, number>();
    for (const vence of vencimentos[de]) {
      const dia = somarDias(vence, -antes);
      if (dia >= hoje) quantos.set(dia, (quantos.get(dia) ?? 0) + 1);
    }
    return [...quantos].map(([dia, n]) => ({ dia, texto: n === 1 ? um : `${n} ${varios}` }));
  }).sort((a, b) => (a.dia < b.dia ? -1 : a.dia > b.dia ? 1 : 0));
}
