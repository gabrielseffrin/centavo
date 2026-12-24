import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { carteira, type DoBanco } from '@/dados/panorama';
import { diaCompleto, hoje } from '@/dominio/datas';
import { descreverVencimento } from '@/dominio/investimento';
import { impostoDaPosicao } from '@/dominio/posicoes';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, mensagemDe } from '@/ui/avisos';
import { Cartela, Dinheiro, Interruptor, Linha, Tela, Texto, Total } from '@/ui/basico';
import { porQueEstaFora, tipoDaPosicao } from '@/ui/investimentos';
import { espaco } from '@/ui/tema';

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
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Dinheiro tipo="destaque" valor={p.valor} adjustsFontSizeToFit numberOfLines={1} />
        {[
          p.valor === 0 ? 'O banco não informou o valor em reais.'
            : p.contaId ? `Valor de ${diaCompleto(p.dia)}`
              : p.liquido === null ? `Valor bruto de ${diaCompleto(p.dia)}. O banco não informou o líquido.` : `Valor de ${diaCompleto(p.dia)}${imposto > 0 ? ', já sem o imposto' : ''}`,
          p.banco,
          p.vencimento && descreverVencimento(p.vencimento, hoje()),
          p.situacao === 'PENDING' && 'Em liquidação',
        ].filter((texto) => typeof texto === 'string').map((texto) => (
          <Texto key={texto} tipo="nota" cor="suave" style={{ textAlign: 'center' }}>{texto}</Texto>
        ))}
      </View>

      {p.aplicado !== null || imposto > 0 ? (
        <Cartela>
          {imposto > 0 ? <Total rotulo="Valor bruto" valor={p.bruto!} /> : null}
          {imposto > 0 ? <Total rotulo="Imposto se resgatar hoje" valor={imposto} /> : null}
          {p.aplicado !== null ? <Total rotulo="Aplicado" valor={p.aplicado} /> : null}
          {p.rendeu !== null ? <Total rotulo="Rendeu" valor={p.rendeu} cor={p.rendeu > 0 ? 'positivo' : 'tinta'} /> : null}
        </Cartela>
      ) : null}

      <Cartela>
        <Linha titulo="Somar no total"
          direita={<Interruptor rotulo="Somar no total" ligado={p.conta} aoMudar={(conta) => { if (!ocupado) void somar(conta); }} />} />
        {fora ? <Texto tipo="nota" cor="suave" style={{ paddingBottom: espaco.p }}>{fora.inteiro}</Texto> : null}
      </Cartela>

      <View style={{ gap: 4 }}>
        <Texto tipo="nota" cor="suave">{`No banco: ${p.nome}`}</Texto>
        <Texto tipo="nota" cor="suave">{`Tipo: ${tipoDaPosicao(p)}`}</Texto>
        {p.aplicadoEm ? <Texto tipo="nota" cor="suave">{`Aplicado em ${diaCompleto(p.aplicadoEm)}`}</Texto> : null}
      </View>
    </Tela>
  );
}
