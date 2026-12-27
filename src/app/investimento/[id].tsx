import { router, Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { diaCompleto, hoje } from '@/dominio/datas';
import { acompanhar, descreverVencimento, type Passo, type TipoDeRegistro } from '@/dominio/investimento';
import { useConsulta } from '@/seguranca/Sessao';
import { Botao, BotaoDeIcone, Cartela, Dinheiro, Linha, Secao, Tela, Texto, Total } from '@/ui/basico';
import { dizerRendimento, NOME_DO_REGISTRO } from '@/ui/investimentos';
import { espaco } from '@/ui/tema';

export default function TelaDoInvestimento() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const investimento = useConsulta((r) => r.investimento(id), [id]);
  if (!investimento) return null;

  const { nome, instituicao, vencimento, registros, noBanco } = investimento;
  const { valor, aplicado, resgatado, rendimento, informadoEm, passos } = acompanhar(registros);
  const vazio = passos.length === 0;
  /** Onde está já aparece ao lado do dia. */
  const mostraOnde = !noBanco && valor > 0 && informadoEm !== null;
  const registrar = (tipo: TipoDeRegistro) =>
    router.push({ pathname: '/investimento/registro', params: { investimento: id, tipo } });

  return (
    <Tela rodape={valor > 0 && !noBanco
      ? <Botao titulo="Atualizar valor" aoTocar={() => registrar('atualizacao')} />
      : <Botao titulo="Aplicar" aoTocar={() => registrar('aplicacao')} />}>
      <Stack.Screen options={{
        title: nome,
        headerRight: () => (
          <BotaoDeIcone nome="create-outline" rotulo="Editar investimento"
            aoTocar={() => router.push({ pathname: '/investimento/editar', params: { id } })} />
        ),
      }} />

      <View style={{ alignItems: 'center', gap: 4 }}>
        {noBanco ? null : <Dinheiro tipo="destaque" valor={valor} adjustsFontSizeToFit numberOfLines={1} />}
        <Texto tipo="nota" cor="suave" style={{ textAlign: 'center' }}>
          {noBanco && !passos.at(-1)?.total ? 'O valor vem do banco. Aqui fica o que você aplicou e resgatou, para acertar a sobra.'
            : vazio ? 'Nada aplicado ainda.'
            : valor === 0 ? (passos.at(-1)!.total ? 'Já resgatado.' : 'Pelas contas, não sobrou nada. Se ainda há dinheiro lá, atualize o valor.')
              : informadoEm ? `${instituicao ? `${instituicao}, atualizado` : 'Atualizado'} em ${diaCompleto(informadoEm)}` : 'Só o que você aplicou. Atualize para ver o rendimento.'}
        </Texto>
        {[mostraOnde ? '' : instituicao, vencimento ? descreverVencimento(vencimento, hoje()) : ''].filter((texto) => texto !== '').map((texto) => (
          <Texto key={texto} tipo="nota" cor="suave">{texto}</Texto>
        ))}
      </View>

      {vazio || noBanco ? null : (
        <Cartela>
          <Total rotulo="Aplicado" valor={aplicado} />
          {resgatado > 0 ? <Total rotulo="Resgatado" valor={resgatado} /> : null}
          <Total rotulo={rendimento < 0 ? 'Perdeu' : 'Rendeu'} valor={Math.abs(rendimento)} cor={rendimento > 0 ? 'positivo' : 'tinta'} />
        </Cartela>
      )}

      {noBanco ? <Botao titulo="Resgatar" tipo="claro" aoTocar={() => registrar('resgate')} /> : valor > 0 ? (
        <View style={{ flexDirection: 'row', gap: espaco.p }}>
          <View style={{ flex: 1 }}><Botao titulo="Aplicar" tipo="claro" aoTocar={() => registrar('aplicacao')} /></View>
          <View style={{ flex: 1 }}><Botao titulo="Resgatar" tipo="claro" aoTocar={() => registrar('resgate')} /></View>
        </View>
      ) : vazio ? null : <Botao titulo="Atualizar valor" tipo="claro" aoTocar={() => registrar('atualizacao')} />}

      {vazio ? null : (
        <Secao titulo="Histórico">
          <Cartela>
            {[...passos].reverse().map((p) => (
              <Linha key={p.id} titulo={p.total ? 'Resgate total' : NOME_DO_REGISTRO[p.tipo]} detalhe={noBanco ? diaCompleto(p.data) : detalheDoPasso(p)}
                direita={<Dinheiro tipo="forte" valor={p.valor} />}
                aoTocar={() => router.push({ pathname: '/investimento/registro', params: { investimento: id, registro: p.id } })} />
            ))}
          </Cartela>
        </Secao>
      )}
    </Tela>
  );
}

function detalheDoPasso({ data, rendeu }: Passo): string {
  return rendeu === 0 ? diaCompleto(data) : `${diaCompleto(data)}, ${dizerRendimento(rendeu)}`;
}
