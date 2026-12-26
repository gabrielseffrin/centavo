import { Pressable, View } from 'react-native';
import { comoEstaOLimite, fixasPorVir, type GastoDaCategoria } from '@/dominio/gastos';
import { Barra, Dinheiro, Icone, Texto } from './basico';

/** Uma categoria e quanto foi gasto nela. A barra só aparece com limite: cheia é o limite inteiro. */
export function LinhaDeGasto({ gasto: { nome, icone, total, limite, porVir }, detalhe, seta = false, aoTocar }: {
  gasto: Pick<GastoDaCategoria, 'nome' | 'icone' | 'total' | 'limite' | 'porVir'>; detalhe: string | null; seta?: boolean; aoTocar: () => void;
}) {
  const passou = limite !== null && total > limite;
  return (
    <Pressable accessibilityRole="button" onPress={aoTocar}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}>
      <Icone nome={icone} />
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
          <Texto tipo="forte" numberOfLines={2} style={{ flexShrink: 1 }}>{nome}</Texto>
          <Dinheiro tipo="forte" valor={total} />
        </View>
        {limite === null ? null : (
          <>
            <Barra fracao={total / limite} cor={passou ? 'alerta' : 'acento'} />
            <Texto tipo="nota" cor={passou ? 'alerta' : 'suave'}>{comoEstaOLimite(total, limite)}</Texto>
            {porVir > 0 ? <Texto tipo="nota" cor="suave">{fixasPorVir(porVir)}</Texto> : null}
          </>
        )}
        {detalhe ? <Texto tipo="nota" cor="suave">{detalhe}</Texto> : null}
      </View>
      {seta ? <Icone nome="chevron-forward" /> : null}
    </Pressable>
  );
}
