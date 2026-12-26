import { Pressable, View } from 'react-native';
import { comoEstaOLimite, fixasPorVir, quantoResta, type GastoDaCategoria } from '@/dominio/gastos';
import { formatarReais } from '@/dominio/dinheiro';
import { Barra, Dinheiro, Icone, Texto } from './basico';

/**
 * Uma categoria e quanto foi gasto nela. A barra só aparece com limite: cheia é o limite inteiro. `destaque` diz o que fica
 * em letra grande: para comparar meses, o gasto; na hora de comprar, quanto resta.
 */
export function LinhaDeGasto({ gasto: { nome, icone, total, limite, porVir }, detalhe, destaque = 'gasto', seta = false, aoTocar }: {
  gasto: Pick<GastoDaCategoria, 'nome' | 'icone' | 'total' | 'limite' | 'porVir'>; detalhe: string | null;
  destaque?: 'gasto' | 'resta'; seta?: boolean; aoTocar: () => void;
}) {
  const passou = limite !== null && total > limite;
  const resta = limite !== null && destaque === 'resta';
  return (
    <Pressable accessibilityRole="button" onPress={aoTocar}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}>
      <Icone nome={icone} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 }}>
          <Texto tipo="forte" numberOfLines={2} style={{ flexShrink: 1 }}>{nome}</Texto>
          {resta ? <Texto tipo="forte" cor={passou ? 'alerta' : 'tinta'} style={{ fontVariant: ['tabular-nums'] }}>{quantoResta(total, limite)}</Texto>
            : <Dinheiro tipo="forte" valor={total} />}
        </View>
        {limite === null ? null : (
          <>
            <Barra fracao={total / limite} cor={passou ? 'alerta' : 'suave'} />
            <Texto tipo="nota" cor={passou && !resta ? 'alerta' : 'suave'}>{resta ? `${formatarReais(total)} de ${formatarReais(limite)}` : comoEstaOLimite(total, limite)}</Texto>
            {porVir > 0 ? <Texto tipo="nota" cor="suave">{fixasPorVir(porVir)}</Texto> : null}
          </>
        )}
        {detalhe ? <Texto tipo="nota" cor="suave">{detalhe}</Texto> : null}
      </View>
      {seta ? <Icone nome="chevron-forward" /> : null}
    </Pressable>
  );
}
