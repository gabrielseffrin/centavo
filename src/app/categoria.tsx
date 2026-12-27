import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { lerGastos, verGrafico, verMes } from '@/dados/gastos';
import { competenciaDoDia, diaCompleto, diaCurto, hoje, mesPorExtenso, somarMeses, type Competencia } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { comoEstaOLimite, comoFoiOAnterior, fixasPorVir, oQueEOTotal } from '@/dominio/gastos';
import { useConsulta } from '@/seguranca/Sessao';
import { BarrasPorMes } from '@/ui/BarrasPorMes';
import { Cartela, Dinheiro, Icone, Linha, SeletorDeMes, Tela, Texto } from '@/ui/basico';
import { espaco } from '@/ui/tema';

/** Uma categoria, mês a mês. Sem `id`, é o que ficou sem categoria. */
export default function Categoria() {
  const parametros = useLocalSearchParams<{ id?: string; mes?: string }>();
  const id = parametros.id ? Number(parametros.id) : null;
  const agora = competenciaDoDia(hoje());
  const [mes, setMes] = useState<Competencia>(parametros.mes ?? agora);
  const lidos = useConsulta(lerGastos);
  const itens = useConsulta((r) => r.itensDoGasto(mes, id), [mes, id]);
  if (!lidos || !itens) return null;

  const categoria = lidos.categorias.find((c) => c.id === id);
  if (id !== null && !categoria) return <Tela><Texto>Você tirou esta categoria.</Texto></Tela>;
  const { total = 0, anterior = null, porVir = 0 } = verMes(lidos, mes, agora).categorias.find((c) => c.id === id) ?? {};
  const limite = categoria?.limite ?? null;
  const passou = limite !== null && total > limite;
  const meses = verGrafico(lidos, mes, agora, id);

  return (
    <Tela>
      <Stack.Screen options={{ title: categoria?.nome ?? 'Sem categoria' }} />
      <View style={{ gap: espaco.p }}>
        <SeletorDeMes titulo={mesPorExtenso(mes)} aoVoltar={() => setMes(somarMeses(mes, -1))} aoAvancar={() => setMes(somarMeses(mes, 1))} />
        <View style={{ alignItems: 'center' }}>
          <Dinheiro tipo="destaque" valor={total} adjustsFontSizeToFit numberOfLines={1} />
          {limite !== null && mes === agora ? <Texto tipo="nota" cor={passou ? 'alerta' : 'suave'} style={{ textAlign: 'center' }}>{comoEstaOLimite(total, limite)}</Texto> : null}
          {porVir > 0 ? <Texto tipo="nota" cor="suave" style={{ textAlign: 'center' }}>{fixasPorVir(porVir)}</Texto> : null}
          <Texto tipo="nota" cor="suave" style={{ textAlign: 'center' }}>{mes > agora || total < 0 ? oQueEOTotal(total, mes, agora) : comoFoiOAnterior(total, anterior, mes, agora) ?? ''}</Texto>
        </View>
      </View>
      <BarrasPorMes meses={meses} escolhido={mes} limite={limite} aoEscolher={setMes} />
      {categoria?.tipo === 'gasto' ? (
        <Cartela>
          <Linha icone="speedometer-outline" titulo="Limite por mês" aoTocar={() => router.push({ pathname: '/limite', params: { id: categoria.id } })}
            detalhe={limite === null ? 'Sem limite' : `${formatarReais(limite)}${meses.length > 1 ? ', a linha tracejada' : ''}`} direita={<Icone nome="chevron-forward" />} />
        </Cartela>
      ) : null}
      {itens.length > 0 ? (
        <Cartela>
          {itens.map((p) => (
            <Linha key={`${p.lancamentoId}/${p.numero}`} titulo={p.descricao}
              detalhe={[p.numero > 11 ? diaCompleto(p.data) : diaCurto(p.data), p.parcelas > 1 && `${p.numero} de ${p.parcelas}`, p.meioNome].filter(Boolean).join(', ')}
              aoTocar={() => router.push({ pathname: '/lancamento', params: { id: p.lancamentoId } })}
              direita={<Dinheiro valor={p.valor} cor={p.valor < 0 ? 'positivo' : 'tinta'} />} />
          ))}
        </Cartela>
      ) : <Texto cor="suave" style={{ textAlign: 'center' }}>Nada nesta categoria neste mês.</Texto>}
    </Tela>
  );
}
