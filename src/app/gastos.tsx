import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { lerGastos, verGrafico, verMes } from '@/dados/gastos';
import { competenciaDoDia, hoje, mesPorExtenso, somarMeses, type Competencia } from '@/dominio/datas';
import { comoFoiOAnterior, oQueEOTotal } from '@/dominio/gastos';
import { useConsulta } from '@/seguranca/Sessao';
import { BarrasPorMes } from '@/ui/BarrasPorMes';
import { Cartela, Dinheiro, SeletorDeMes, Tela, Texto } from '@/ui/basico';
import { LinhaDeGasto } from '@/ui/LinhaDeGasto';
import { espaco } from '@/ui/tema';

export default function Gastos() {
  const parametros = useLocalSearchParams<{ mes?: string }>();
  const agora = competenciaDoDia(hoje());
  const [mes, setMes] = useState<Competencia>(parametros.mes ?? agora);
  const lidos = useConsulta(lerGastos);
  if (!lidos) return null;
  const { total, anterior, categorias } = verMes(lidos, mes, agora);

  return (
    <Tela>
      <View style={{ gap: espaco.p }}>
        <SeletorDeMes titulo={mesPorExtenso(mes)} aoVoltar={() => setMes(somarMeses(mes, -1))} aoAvancar={() => setMes(somarMeses(mes, 1))} />
        <View style={{ alignItems: 'center' }}>
          <Dinheiro tipo="destaque" valor={total} adjustsFontSizeToFit numberOfLines={1} />
          <Texto tipo="nota" cor="suave">{oQueEOTotal(total, mes, agora)}</Texto>
          <Texto tipo="nota" cor="suave" style={{ textAlign: 'center' }}>{comoFoiOAnterior(total, anterior, mes, agora) ?? ''}</Texto>
        </View>
      </View>
      <BarrasPorMes meses={verGrafico(lidos, mes, agora)} escolhido={mes} aoEscolher={setMes} />
      {categorias.length > 0 ? (
        <Cartela>
          {categorias.map((c) => (
            <LinhaDeGasto key={c.id ?? 'sem'} gasto={c} detalhe={comoFoiOAnterior(c.total, c.anterior, mes, agora)}
              aoTocar={() => router.push({ pathname: '/categoria', params: { id: c.id ?? undefined, mes } })} />
          ))}
        </Cartela>
      ) : <Texto cor="suave" style={{ textAlign: 'center' }}>Nenhum gasto neste mês.</Texto>}
      <Texto tipo="nota" cor="suave">
        Aqui cada compra conta no mês em que foi feita, e a parcelada, uma parcela por mês. No Resumo, conta quando o dinheiro sai.
      </Texto>
    </Tela>
  );
}
