import { Pressable, StyleSheet, View } from 'react-native';
import { mesPorExtenso, nomeDoMes, type Competencia } from '@/dominio/datas';
import { formatarReais, valorCurto, type Centavos } from '@/dominio/dinheiro';
import type { TotalDoMes } from '@/dominio/gastos';
import { Texto } from './basico';
import { espaco, useCores } from './tema';

const ALTURA = 120;
/** O tracejado é feito de traços soltos: a borda tracejada de um lado só não aparece em todo Android. */
const TRACOS = Array.from({ length: 60 }, (_, i) => i);

/** Uma barra por mês. Tocar em uma mostra aquele mês. `limite` vira uma linha tracejada. */
export function BarrasPorMes({ meses, escolhido, limite = null, aoEscolher }: {
  meses: TotalDoMes[]; escolhido: Competencia; limite?: Centavos | null; aoEscolher: (mes: Competencia) => void;
}) {
  const cores = useCores();
  const maior = Math.max(limite ?? 0, ...meses.map((m) => m.total));
  // Uma barra só não compara nada.
  if (meses.length < 2 || maior <= 0) return null;
  const altura = (valor: Centavos) => (valor > 0 ? Math.max(2, Math.round((valor / maior) * ALTURA)) : 0);
  return (
    <View style={{ gap: espaco.p }}>
      <View accessibilityRole="radiogroup" style={{ flexDirection: 'row' }}>
        {limite === null ? null : (
          <View style={[estilos.limite, { top: ALTURA - altura(limite) }]}>
            {TRACOS.map((i) => <View key={i} style={{ width: 6, height: 1.5, backgroundColor: cores.suave }} />)}
          </View>
        )}
        {meses.map(({ mes, total }) => {
          const ativo = mes === escolhido;
          return (
            <Pressable key={mes} accessibilityRole="radio" accessibilityState={{ checked: ativo }}
              accessibilityLabel={`${mesPorExtenso(mes)}: ${formatarReais(total)}`} onPress={() => aoEscolher(mes)}
              style={({ pressed }) => [estilos.coluna, { opacity: pressed ? 0.6 : 1 }]}>
              <View style={[estilos.espacoDaBarra, { borderBottomColor: cores.linha }]}>
                <View style={[estilos.barra, { height: altura(total), backgroundColor: ativo ? cores.acento : cores.suave, opacity: ativo ? 1 : 0.55 }]} />
              </View>
              <Texto tipo="nota" cor={ativo ? 'tinta' : 'suave'} numberOfLines={1}>{nomeDoMes(mes).slice(0, 3)}</Texto>
              {/* Embaixo, e não sobre a barra: a linha do limite passaria por cima do número. */}
              <Texto tipo="nota" cor={ativo ? 'tinta' : 'suave'} numberOfLines={1} adjustsFontSizeToFit style={{ paddingHorizontal: 2 }}>{valorCurto(total)}</Texto>
            </Pressable>
          );
        })}
      </View>
      {limite === null ? null : <Texto tipo="nota" cor="suave">{`Linha tracejada: seu limite de ${formatarReais(limite)}`}</Texto>}
    </View>
  );
}

const estilos = StyleSheet.create({
  coluna: { flex: 1, alignItems: 'center' },
  espacoDaBarra: { height: ALTURA + 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'flex-end', borderBottomWidth: 1, marginBottom: 4 },
  barra: { width: 24, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  limite: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', gap: 4, overflow: 'hidden' },
});
