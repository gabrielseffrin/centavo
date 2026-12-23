import { router } from 'expo-router';
import { View } from 'react-native';
import { diaCurto, diasEntre, hoje } from '@/dominio/datas';
import { acompanhar, descreverVencimento, type Posicao } from '@/dominio/investimento';
import type { Investimento } from '@/dados/repositorio';
import { useConsulta } from '@/seguranca/Sessao';
import { Botao, Cartela, Dinheiro, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { frasesDeRendimento, ICONE_DO_INVESTIMENTO } from '@/ui/investimentos';

const DIAS_ATE_PEDIR_ATUALIZACAO = 30;

export default function Investimentos() {
  const investimentos = useConsulta((r) => r.investimentos());
  if (!investimentos) return null;

  const todos = investimentos.map((investimento) => ({ investimento, posicao: acompanhar(investimento.registros) }));
  const encerrados = todos.filter(({ posicao }) => posicao.passos.length > 0 && posicao.valor === 0);
  const ativos = todos.filter((i) => !encerrados.includes(i));
  const total = ativos.reduce((soma, { posicao }) => soma + posicao.valor, 0);
  const rendimento = todos.reduce((soma, { posicao }) => soma + posicao.rendimento, 0);

  return (
    <Tela topo rodape={<Botao titulo="Novo investimento" aoTocar={() => router.push('/investimento/editar')} />}>
      <Texto tipo="titulo">Investimentos</Texto>
      {todos.length === 0 ? (
        <Cartela style={{ paddingVertical: 16 }}>
          <Texto>Cadastre seus cofrinhos e CDBs para ver quanto você tem guardado e quanto já rendeu. O que você aplica sai da sobra do salário, sem contar como gasto.</Texto>
        </Cartela>
      ) : (
        <View style={{ alignItems: 'center' }}>
          <Dinheiro tipo="destaque" valor={total} adjustsFontSizeToFit numberOfLines={1} />
          <Texto tipo="nota" cor="suave">{frasesDeRendimento(rendimento).ateAgora}</Texto>
        </View>
      )}
      {ativos.length > 0 ? <Lista itens={ativos} /> : null}
      {encerrados.length > 0 ? <Secao titulo="Já resgatados"><Lista itens={encerrados} /></Secao> : null}
    </Tela>
  );
}

function Lista({ itens }: { itens: { investimento: Investimento; posicao: Posicao }[] }) {
  return (
    <Cartela>
      {itens.map(({ investimento: i, posicao }) => (
        <Linha key={i.id} icone={ICONE_DO_INVESTIMENTO[i.tipo]} titulo={i.nome} detalhe={detalhe(i, posicao)}
          direita={<Dinheiro tipo="forte" valor={posicao.valor} />}
          aoTocar={() => router.push({ pathname: '/investimento/[id]', params: { id: i.id } })} />
      ))}
    </Cartela>
  );
}

function detalhe({ instituicao, vencimento }: Investimento, { valor, passos, rendimento, informadoEm }: Posicao): string {
  if (passos.length === 0) return 'Nada aplicado ainda';
  const partes = [instituicao, frasesDeRendimento(rendimento).curta];
  if (valor > 0) {
    const conhecidoEm = informadoEm ?? passos[0]!.data;
    if (diasEntre(conhecidoEm, hoje()) > DIAS_ATE_PEDIR_ATUALIZACAO) partes.push(`valor de ${diaCurto(conhecidoEm)}`);
    // Por último, porque é o que pode ser cortado: o Resumo avisa quando estiver perto.
    if (vencimento) partes.push(descreverVencimento(vencimento, hoje()).toLowerCase());
  }
  return partes.filter(Boolean).join(', ');
}
