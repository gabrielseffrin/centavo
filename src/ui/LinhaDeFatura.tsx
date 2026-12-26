import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import type { Fatura } from '@/dados/panorama';
import { diaCurto, diasEntre, type Dia } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { andamentoDoCiclo, datasDaFatura } from '@/dominio/fatura';
import { Barra, Cartela, Dinheiro, Texto } from './basico';
import { espaco } from './tema';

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

/** A barra mostra quanto do ciclo já passou: perto do fim, vale esperar o fechamento. */
export function LinhaDeFatura({ fatura, hoje }: { fatura: Fatura; hoje: Dia }) {
  const { cartao, competencia, total, meu, previsto, situacao, salario } = fatura;
  return (
    <Pressable accessibilityRole="button"
      onPress={() => router.push({ pathname: '/meio/[id]', params: { id: cartao.id, fatura: competencia } })}
      style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>
      <Cartela style={{ paddingVertical: espaco.m, gap: espaco.p }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: espaco.m }}>
          <Texto tipo="forte" numberOfLines={1} style={{ flex: 1 }}>{cartao.nome}</Texto>
          <Dinheiro tipo="forte" valor={total} />
        </View>
        {situacao === 'aberta' ? <Barra fracao={andamentoDoCiclo(competencia, cartao.ciclo, hoje)} /> : null}
        <View>
          <Texto tipo="nota" cor={situacao === 'vencida' ? 'alerta' : 'suave'}>{descricaoDaFatura(fatura, hoje)}</Texto>
          {previsto > 0 ? <Texto tipo="nota" cor="suave">{`Mais ${formatarReais(previsto)} previstos até fechar`}</Texto> : null}
          {meu !== total ? <Texto tipo="nota" cor="suave">{`Sua parte: ${formatarReais(meu)}`}</Texto> : null}
          {salario ? <Texto tipo="nota" cor="suave">{`Sai do salário de ${diaCurto(salario)}`}</Texto> : null}
        </View>
      </Cartela>
    </Pressable>
  );
}
