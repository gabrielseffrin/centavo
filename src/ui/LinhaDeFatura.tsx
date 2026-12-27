import { router } from 'expo-router';
import { Pressable, useWindowDimensions, View } from 'react-native';
import type { Fatura } from '@/dados/panorama';
import { diaCurto, diasEntre, nomeDoMes, type Dia } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { datasDaFatura } from '@/dominio/fatura';
import type { Periodo } from '@/dominio/periodo';
import { deOndeSai } from '@/dominio/sobra';
import { comMaiuscula } from '@/dominio/texto';
import { useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from './avisos';
import { Botao, Dinheiro, Texto } from './basico';

const emDias = (n: number) => (n === 0 ? 'hoje' : n === 1 ? 'amanhã' : `em ${n} dias`);

export function descricaoDaFatura({ cartao, competencia, situacao }: Fatura, hoje: Dia): string {
  const { fechamento, vencimento } = datasDaFatura(competencia, cartao.ciclo);
  switch (situacao) {
    case 'aberta': return `Fecha ${emDias(diasEntre(hoje, fechamento))}, vence ${diaCurto(vencimento)}`;
    case 'fechada': return `Fechada, vence ${emDias(diasEntre(hoje, vencimento))}`;
    case 'vencida': return `Venceu em ${diaCurto(vencimento)}`;
    case 'paga': return `Paga, venceu em ${diaCurto(vencimento)}`;
    case 'futura': return `Fecha em ${diaCurto(fechamento)}, vence ${diaCurto(vencimento)}`;
  }
}

/** Para a tela da fatura, onde o vencimento já está no alto. */
export function comoEstaAFatura(fatura: Fatura, hoje: Dia): string {
  const { fechamento } = datasDaFatura(fatura.competencia, fatura.cartao.ciclo);
  switch (fatura.situacao) {
    case 'aberta': return `Fecha ${emDias(diasEntre(hoje, fechamento))}${fatura.previsto > 0 ? `, com mais ${formatarReais(fatura.previsto)} previstos` : ''}`;
    case 'futura': return `Fecha em ${diaCurto(fechamento)}`;
    case 'paga': return 'Paga';
    case 'vencida': return fatura.total > 0 ? 'Venceu e não está marcada como paga' : 'Nada a pagar';
    default: return descricaoDaFatura(fatura, hoje);
  }
}

export const podePagar = ({ situacao, total }: Fatura) => total > 0 && (situacao === 'fechada' || situacao === 'vencida');

/** Uma fatura em "A pagar". `periodo` é o que o Resumo mostra. */
export function LinhaDeFatura({ fatura, hoje, periodo, repetido }: {
  fatura: Fatura; hoje: Dia; periodo: Periodo;
  /** O mesmo cartão aparece duas vezes, com a fatura que falta pagar e a aberta. */
  repetido: boolean;
}) {
  const repo = useRepositorio();
  const { cartao, competencia, total, meu, situacao, salario } = fatura;
  // Na linha de baixo: depois do nome, em um cartão de nome comprido, o mês é que seria cortado.
  const qual = repetido ? `Fatura de ${nomeDoMes(competencia)}` : null;
  const dividida = meu !== total;
  const sai = salario && meu > 0 ? deOndeSai(salario, periodo) : null;
  const parte = [dividida ? `Sua parte: ${formatarReais(meu)}` : null, sai].filter(Boolean).join(', ');

  async function jaPaguei() {
    if (!(await confirmar(`Já pagou a fatura de ${nomeDoMes(competencia)}?`, `${cartao.nome}, ${formatarReais(total)}.`, 'Já paguei'))) return;
    try { await repo.marcarFatura(cartao.id, competencia, true); } catch (e) { avisar('Não foi possível salvar', mensagemDe(e)); }
  }

  const { fontScale } = useWindowDimensions();
  // O botão fica ao lado do detalhe, e não dentro da linha: lá o leitor de tela não o encontraria.
  const falta = podePagar(fatura);
  const abrir = () => router.navigate({ pathname: '/meio/[id]', params: { id: cartao.id, fatura: competencia } });

  // Sem nada a pagar, basta dizer que o cartão existe.
  if (total === 0) {
    return (
      <Pressable accessibilityRole="button" onPress={abrir}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44, opacity: pressed ? 0.6 : 1 })}>
        <Texto cor="suave" numberOfLines={qual ? undefined : 1} style={{ flex: 1 }}>{[cartao.nome, qual?.toLowerCase()].filter(Boolean).join(', ')}</Texto>
        <Dinheiro cor="suave" valor={0} />
      </Pressable>
    );
  }

  return (
    <View>
      <Pressable accessibilityRole="button" onPress={abrir}
        style={({ pressed }) => ({ paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
          <Texto tipo="forte" numberOfLines={2} style={{ flex: 1 }}>{cartao.nome}</Texto>
          <Dinheiro tipo="forte" valor={total} />
        </View>
        <View style={falta ? { minHeight: 40, paddingRight: 90 * fontScale } : undefined}>
          <Texto tipo="nota" cor={situacao === 'vencida' ? 'alerta' : 'suave'}>{[qual, descricaoDaFatura(fatura, hoje)].filter(Boolean).join('. ')}</Texto>
          {parte ? <Texto tipo="nota" cor="suave">{comMaiuscula(parte)}</Texto> : null}
        </View>
      </Pressable>
      {falta ? <View style={{ position: 'absolute', right: 0, bottom: 0 }}><Botao justo titulo="Já paguei" tipo="vazado" aoTocar={() => void jaPaguei()} /></View> : null}
    </View>
  );
}
