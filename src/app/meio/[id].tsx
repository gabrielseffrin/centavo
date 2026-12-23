import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { fatura as carregarFatura, regraDoCiclo } from '@/dados/panorama';
import { ehCartao } from '@/dados/repositorio';
import { diaCurto, hoje, mesPorExtenso, somarMeses } from '@/dominio/datas';
import { faturaDaCompra } from '@/dominio/fatura';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { Botao, BotaoDeIcone, Cartela, Dinheiro, Linha, SeletorDeMes, Tela, Texto } from '@/ui/basico';
import { descricaoDaFatura } from '@/ui/LinhaDeFatura';
import { espaco } from '@/ui/tema';

export default function TelaDoCartao() {
  const parametros = useLocalSearchParams<{ id: string; fatura?: string }>();
  const id = Number(parametros.id);
  const agora = hoje();
  const repo = useRepositorio();
  const [escolhida, setEscolhida] = useState(parametros.fatura ?? null);

  const tela = useConsulta(async (r) => {
    const meio = await r.meio(id);
    if (!meio || !ehCartao(meio)) return null;
    const competencia = escolhida ?? faturaDaCompra(agora, meio.ciclo);
    const [fatura, itens] = await Promise.all([
      carregarFatura(r, meio, competencia, agora, regraDoCiclo(await r.entradasFixas())),
      r.itensDaFatura(id, competencia),
    ]);
    return { fatura, itens };
  }, [id, escolhida, agora]);
  if (!tela) return null;

  const { fatura, itens } = tela;
  const { competencia, situacao } = fatura;
  const podePagar = situacao === 'fechada' || situacao === 'vencida';

  return (
    <Tela>
      <Stack.Screen options={{
        title: fatura.cartao.nome,
        headerRight: () => (
          <BotaoDeIcone nome="create-outline" rotulo="Editar cartão"
            aoTocar={() => router.push({ pathname: '/meio/editar', params: { id } })} />
        ),
      }} />
      <SeletorDeMes titulo={mesPorExtenso(competencia)}
        aoVoltar={() => setEscolhida(somarMeses(competencia, -1))} aoAvancar={() => setEscolhida(somarMeses(competencia, 1))} />
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Dinheiro tipo="destaque" valor={fatura.total} adjustsFontSizeToFit numberOfLines={1} />
        <Texto tipo="nota" cor={situacao === 'vencida' ? 'alerta' : 'suave'}>{descricaoDaFatura(fatura, agora)}</Texto>
        {fatura.salario ? <Texto tipo="nota" cor="suave">{`Sai do salário de ${diaCurto(fatura.salario)}`}</Texto> : null}
      </View>
      {podePagar ? <Botao titulo="Marcar como paga" aoTocar={() => void repo.marcarFatura(id, competencia, true)} /> : null}
      {itens.length > 0 ? (
        <Cartela style={{ marginTop: -espaco.p }}>
          {itens.map((i) => (
            <Linha key={`${i.lancamentoId}/${i.numero}`} icone={i.categoriaIcone ?? 'help-outline'} titulo={i.descricao}
              detalhe={i.parcelas > 1 ? `${diaCurto(i.data)}, parcela ${i.numero} de ${i.parcelas}` : diaCurto(i.data)}
              aoTocar={() => router.push({ pathname: '/lancamento', params: { id: i.lancamentoId } })}
              direita={<Dinheiro tipo="forte" valor={i.valor} cor={i.valor < 0 ? 'positivo' : 'tinta'} />} />
          ))}
        </Cartela>
      ) : <Texto cor="suave" style={{ textAlign: 'center' }}>Nenhuma compra nesta fatura.</Texto>}
      {situacao === 'paga' ? <Botao titulo="Desmarcar pagamento" tipo="vazado" aoTocar={() => void repo.marcarFatura(id, competencia, false)} /> : null}
    </Tela>
  );
}
