import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { fatura as carregarFatura, partes, regraDoCiclo } from '@/dados/panorama';
import { ehCartao } from '@/dados/repositorio';
import { diaCompleto, diaCurto, hoje, nomeDoMes, somarMeses } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra } from '@/dominio/fatura';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { Botao, BotaoDeIcone, Cartela, Dinheiro, Escolha, Linha, Secao, SeletorDeMes, Tela, Texto } from '@/ui/basico';
import { FiltroDeDono, filtroQueServe, PartesDaFatura, passa, PAUSA_MS, type Filtro } from '@/ui/Dono';
import { comoEstaAFatura, podePagar } from '@/ui/LinhaDeFatura';
import { espaco } from '@/ui/tema';

export default function TelaDoCartao() {
  const parametros = useLocalSearchParams<{ id: string; fatura?: string }>();
  const id = Number(parametros.id);
  const agora = hoje();
  const repo = useRepositorio();
  const [escolhida, setEscolhida] = useState(parametros.fatura ?? null);
  const [filtro, setFiltro] = useState<Filtro>(null);
  /** De quem são as compras tocadas, enquanto a pessoa separa a fatura. */
  const [marcando, setMarcando] = useState<number | null>(null);
  // Ao entrar e ao sair a lista muda de lugar, e o segundo toque de um toque duplo cairia em uma compra.
  const [parado, setParado] = useState(false);

  const tela = useConsulta(async (r) => {
    const meio = await r.meio(id);
    if (!meio || !ehCartao(meio)) return null;
    const competencia = escolhida ?? faturaDaCompra(agora, meio.ciclo);
    const [fatura, itens, pessoas, todas] = await Promise.all([
      carregarFatura(r, meio, competencia, agora, regraDoCiclo(await r.entradasFixas())),
      r.itensDaFatura(id, competencia), r.pessoas(), partes(r, agora),
    ]);
    return { fatura, itens, pessoas, dosOutros: todas.filter((p) => p.cartao.id === id && p.competencia === competencia) };
  }, [id, escolhida, agora]);
  if (!tela) return null;

  const { fatura, itens, pessoas, dosOutros } = tela;
  const { competencia, situacao } = fatura;
  const deQuem = pessoas.find((p) => p.id === marcando);
  const aplicado = filtroQueServe(filtro, itens);
  const visiveis = deQuem ? itens : itens.filter((i) => passa(aplicado, i));
  const detalhe = (i: (typeof itens)[number]) =>
    [diaCurto(i.data), i.parcelas > 1 && `parcela ${i.numero} de ${i.parcelas}`, i.donoNome].filter(Boolean).join(', ');

  function marcar(pessoaId: number | null) {
    setMarcando(pessoaId);
    setParado(true);
    setTimeout(() => setParado(false), PAUSA_MS);
  }

  function tocar({ lancamentoId, donoId }: (typeof itens)[number]) {
    if (parado) return;
    if (deQuem) void repo.definirDono(lancamentoId, donoId === deQuem.id ? null : deQuem.id);
    else router.push({ pathname: '/lancamento', params: { id: lancamentoId } });
  }

  return (
    <Tela rodape={deQuem ? <Botao titulo="Pronto" aoTocar={() => marcar(null)} /> : undefined}>
      <Stack.Screen options={{
        title: fatura.cartao.nome,
        headerRight: () => (
          <BotaoDeIcone nome="create-outline" rotulo="Editar cartão"
            aoTocar={() => router.push({ pathname: '/meio/editar', params: { id } })} />
        ),
      }} />
      <SeletorDeMes titulo={`Fatura de ${nomeDoMes(competencia)}`} detalhe={`vencimento em ${diaCompleto(datasDaFatura(competencia, fatura.cartao.ciclo).vencimento)}`}
        aoVoltar={() => setEscolhida(somarMeses(competencia, -1))} aoAvancar={() => setEscolhida(somarMeses(competencia, 1))} />
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Dinheiro tipo="destaque" valor={fatura.total} adjustsFontSizeToFit numberOfLines={1} />
        <Texto tipo="nota" cor={situacao === 'vencida' ? 'alerta' : 'suave'}>{comoEstaAFatura(fatura, agora)}</Texto>
        {fatura.previsto > 0 ? <Texto tipo="nota" cor="suave">{`Mais ${formatarReais(fatura.previsto)} previstos até fechar`}</Texto> : null}
        {fatura.salario ? <Texto tipo="nota" cor="suave">{`Sai do salário de ${diaCurto(fatura.salario)}`}</Texto> : null}
      </View>
      {podePagar(fatura) ? <Botao titulo="Marcar como paga" aoTocar={() => void repo.marcarFatura(id, competencia, true)} /> : null}
      <PartesDaFatura meu={fatura.meu} partes={dosOutros} />
      <Secao titulo="Compras" acao={!deQuem && pessoas.length > 0 && itens.length > 0
        ? <Botao justo titulo="Marcar de quem é" tipo="vazado" aoTocar={() => marcar(pessoas[0]!.id)} /> : undefined}>
        {deQuem ? (
          <View style={{ gap: espaco.p }}>
            {pessoas.length > 1 ? <Escolha opcoes={pessoas.map((p) => ({ valor: p.id, rotulo: p.nome }))} valor={deQuem.id} aoEscolher={setMarcando} /> : null}
            <Texto tipo="nota" cor="suave">{`Toque no que é de ${deQuem.nome}. Tocar de novo devolve para você.`}</Texto>
          </View>
        ) : <FiltroDeDono itens={itens} filtro={aplicado} aoFiltrar={setFiltro} />}
        {visiveis.length > 0 ? (
          <Cartela>
            {visiveis.map((i) => (
              <Linha key={`${i.lancamentoId}/${i.numero}`} titulo={i.descricao} detalhe={detalhe(i)}
                icone={deQuem ? (i.donoId === deQuem.id ? 'checkmark-circle' : 'ellipse-outline') : i.categoriaIcone ?? 'help-outline'}
                aoTocar={() => tocar(i)}
                direita={<Dinheiro tipo="forte" valor={i.valor} cor={i.valor < 0 ? 'positivo' : 'tinta'} />} />
            ))}
          </Cartela>
        ) : <Texto cor="suave">{itens.length > 0 ? 'Nenhuma compra sua nesta fatura.' : 'Nenhuma compra nesta fatura.'}</Texto>}
      </Secao>
      {situacao === 'paga' ? <Botao titulo="Desmarcar pagamento" tipo="vazado" aoTocar={() => void repo.marcarFatura(id, competencia, false)} /> : null}
    </Tela>
  );
}
