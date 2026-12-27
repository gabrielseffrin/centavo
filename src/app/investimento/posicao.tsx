import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { carteira, type DoBanco } from '@/dados/panorama';
import { diaCompleto, hoje } from '@/dominio/datas';
import { descreverVencimento } from '@/dominio/investimento';
import { impostoDaPosicao } from '@/dominio/posicoes';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, mensagemDe } from '@/ui/avisos';
import { Cartela, Dinheiro, LinhaDeLigar, Tela, Texto, Total } from '@/ui/basico';
import { nomeJaDiz, porQueEstaFora, tipoDaPosicao } from '@/ui/investimentos';
import { espaco } from '@/ui/tema';

const CABE_NO_TITULO = 20;

/** Uma aplicação que veio do banco: só o que ele diz, e a escolha de somar ou não. */
export default function TelaDaPosicao() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const lida = useConsulta(async (r) => {
    const { bancos, fora } = await carteira(r);
    return { posicao: [...bancos.flatMap((b) => b.posicoes), ...fora].find((p) => p.id === id) };
  }, [id]);
  if (!lida) return null;
  if (!lida.posicao) return <Tela><Texto cor="suave">O banco não mostra mais este investimento.</Texto></Tela>;
  return <Posicao posicao={lida.posicao} />;
}

function Posicao({ posicao: p }: { posicao: DoBanco }) {
  const repo = useRepositorio();
  const [ocupado, setOcupado] = useState(false);
  const imposto = impostoDaPosicao(p);
  const tipo = tipoDaPosicao(p);
  // Também quando a pessoa mandou somar: é o que ela precisa saber para mudar de ideia.
  const fora = porQueEstaFora(p);

  /** Escolher o mesmo que o app já faria devolve a decisão a ele. */
  async function somar(conta: boolean) {
    setOcupado(true);
    try { await repo.contarPosicao(p.id, conta === (p.fora === null) ? null : conta); } catch (e) { avisar('Não foi possível salvar', mensagemDe(e)); }
    setOcupado(false);
  }

  return (
    <Tela>
      <Stack.Screen options={{ title: p.nome }} />
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Dinheiro tipo="destaque" valor={p.valor} adjustsFontSizeToFit numberOfLines={1} />
        {[
          // No alto, o nome comprido aparece cortado.
          p.nome.length > CABE_NO_TITULO && p.nome,
          p.valor === 0 ? p.banco : `${p.banco}, ${!p.contaId && p.liquido === null ? 'valor bruto' : 'valor'} de ${diaCompleto(p.dia)}${imposto > 0 ? ', já sem o imposto' : ''}`,
          p.valor === 0 ? 'O banco não informou o valor em reais.' : !p.contaId && p.liquido === null && 'O banco não informou o líquido.',
          !nomeJaDiz(p.nome, tipo) && tipo,
          p.vencimento && descreverVencimento(p.vencimento, hoje()),
          p.aplicado === null && p.aplicadoEm && `Aplicado em ${diaCompleto(p.aplicadoEm)}`,
          p.situacao === 'PENDING' && 'Em liquidação',
        ].filter((texto) => typeof texto === 'string').map((texto) => (
          <Texto key={texto} tipo="nota" cor="suave" style={{ textAlign: 'center' }}>{texto}</Texto>
        ))}
      </View>

      {p.aplicado !== null || imposto > 0 ? (
        <Cartela>
          {p.rendeu !== null ? <Total rotulo={p.rendeu < 0 ? 'Perdeu' : 'Rendeu'} valor={Math.abs(p.rendeu)} cor={p.rendeu > 0 ? 'positivo' : 'tinta'} /> : null}
          {p.aplicado !== null ? <Total rotulo={p.aplicadoEm ? `Aplicado em ${diaCompleto(p.aplicadoEm)}` : 'Aplicado'} valor={p.aplicado} /> : null}
          {imposto > 0 ? <Total rotulo="Valor bruto" valor={p.bruto!} /> : null}
          {imposto > 0 ? <Total rotulo="Imposto se resgatar hoje" valor={imposto} /> : null}
        </Cartela>
      ) : null}

      <Cartela>
        <LinhaDeLigar titulo="Somar no total" ligado={p.conta} aoMudar={(conta) => { if (!ocupado) void somar(conta); }} />
        {fora ? <Texto tipo="nota" cor="suave" style={{ paddingBottom: espaco.p }}>{fora.inteiro}</Texto> : null}
      </Cartela>
    </Tela>
  );
}
