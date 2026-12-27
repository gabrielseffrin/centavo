import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { BackHandler, Pressable, View } from 'react-native';
import { previstasParaConfirmar, quantasDoBanco } from '@/dados/entradas';
import { lerGastos, verMes } from '@/dados/gastos';
import type { Lancamento, LancamentoComNomes, ParcelaDoMes } from '@/dados/repositorio';
import { nomeQueAchou, preparar, procurar, type Pronto } from '@/dominio/busca';
import { competenciaDoDia, diaBreve, diaCompleto, diaCurto, hoje, mesPorExtenso, somarMeses } from '@/dominio/datas';
import { dividirEmParcelas, formatarReais } from '@/dominio/dinheiro';
import { useConsulta } from '@/seguranca/Sessao';
import { Botao, BotaoDeIcone, Campo, Cartela, Dinheiro, Icone, Linha, Secao, SeletorDeMes, Tela, Texto } from '@/ui/basico';
import { FiltroDeDono, filtroQueServe, passa, type Filtro } from '@/ui/Dono';
import { iconeSemCategoria } from '@/ui/iconeSemCategoria';
import { RodapeDeLancar } from '@/ui/RodapeDeLancar';
import { espaco } from '@/ui/tema';

export default function Lancamentos() {
  const [mes, setMes] = useState(competenciaDoDia(hoje()));
  /** Null com a busca fechada. */
  const [termo, setTermo] = useState<string | null>(null);
  const [escolhido, setEscolhido] = useState<Filtro>(null);
  const buscando = termo !== null;
  // Voltar fecha a busca antes de sair da tela.
  useFocusEffect(useCallback(() => {
    if (!buscando) return;
    const escuta = BackHandler.addEventListener('hardwareBackPress', () => { setTermo(null); return true; });
    return () => escuta.remove();
  }, [buscando]));

  return (
    <Tela topo rodape={<RodapeDeLancar />}>
      {buscando ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Campo semRotulo autoFocus rotulo="Buscar em todos os meses" placeholder="Buscar em todos os meses" value={termo} onChangeText={setTermo} autoCorrect={false} />
            </View>
            <BotaoDeIcone nome="close-outline" rotulo="Fechar a busca" aoTocar={() => setTermo(null)} />
          </View>
          {termo.trim() === '' ? <Texto cor="suave">Procure pelo nome, categoria, cartão ou valor.</Texto>
            : <Achados termo={termo} escolhido={escolhido} aoFiltrar={setEscolhido} />}
        </>
      ) : <DoMes mes={mes} aoMudar={setMes} escolhido={escolhido} aoFiltrar={setEscolhido} aoBuscar={() => setTermo('')} />}
    </Tela>
  );
}

type PropsDoFiltro = { escolhido: Filtro; aoFiltrar: (filtro: Filtro) => void };

function DoMes({ mes, aoMudar, escolhido, aoFiltrar, aoBuscar }: PropsDoFiltro & { mes: string; aoMudar: (mes: string) => void; aoBuscar: () => void }) {
  const agora = competenciaDoDia(hoje());
  const doMesEscolhido = useConsulta((r) => Promise.all([r.lancamentosDoMes(mes), r.parcelasDoMes(mes)]), [mes]);
  // À parte: trocar de mês não espera por elas, e o que vem do banco não pisca na volta.
  const geral = useConsulta(async (r) => {
    const [gastos, previstas, contas] = await Promise.all([lerGastos(r), previstasParaConfirmar(r, hoje()), r.contasLigadas()]);
    return { gastos, paraConferir: await quantasDoBanco(r, previstas), temBanco: contas.length > 0 };
  }, [agora]);
  if (!doMesEscolhido || !geral) return null;

  const [doMes, deAntes] = doMesEscolhido;
  const gastos = verMes(geral.gastos, mes, agora).total;
  const doBanco = mes === agora ? geral.paraConferir : 0;
  const todos = [...doMes, ...deAntes];
  const filtro = filtroQueServe(escolhido, todos);
  const visiveis = doMes.filter((l) => passa(filtro, l));
  const parcelas = deAntes.filter((p) => passa(filtro, p));
  const irAoBanco = () => router.navigate('/banco');

  return (
    <View style={{ gap: espaco.m }}>
      <View>
        <View style={{ flexDirection: 'row' }}>
          <View style={{ flex: 1 }}><SeletorDeMes titulo={mesPorExtenso(mes)} aoVoltar={() => aoMudar(somarMeses(mes, -1))} aoAvancar={() => aoMudar(somarMeses(mes, 1))} /></View>
          <BotaoDeIcone nome="search-outline" rotulo="Buscar em todos os meses" aoTocar={aoBuscar} />
        </View>
        {/* O gasto de outra pessoa não entra neste total. */}
        {gastos !== 0 && !filtro?.donoId ? (
          <Pressable accessibilityRole="button" onPress={() => router.navigate({ pathname: '/gastos', params: { mes } })}
            style={({ pressed }) => ({ minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, opacity: pressed ? 0.6 : 1 })}>
            <Texto cor="suave" style={{ flexShrink: 1 }}>{`Seus gastos${mes > agora ? ' já lançados' : ''}: `}<Texto>{formatarReais(gastos)}</Texto></Texto>
            <Icone nome="chevron-forward" tamanho={16} />
          </Pressable>
        ) : null}
      </View>
      <FiltroDeDono itens={todos} filtro={filtro} aoFiltrar={aoFiltrar} />
      {doBanco > 0 || parcelas.length > 0 ? (
        <Cartela>
          {doBanco > 0 ? (
            <Linha icone="business-outline" linhasDoTitulo={2} titulo={`${doBanco} do banco para conferir`} direita={<Icone nome="chevron-forward" />} aoTocar={irAoBanco} />
          ) : null}
          <Parcelas parcelas={parcelas} sempreAbertas={visiveis.length === 0} />
        </Cartela>
      ) : null}
      {visiveis.length > 0 ? <Cartela>{visiveis.map((l) => <LinhaDoLancamento key={l.id} lancamento={l} />)}</Cartela>
        : parcelas.length > 0 ? null
          : <Texto cor="suave" style={{ textAlign: 'center' }}>{todos.length === 0 ? 'Nada lançado neste mês.' : 'Nenhum lançamento seu neste mês.'}</Texto>}
      {doBanco === 0 && geral.temBanco && mes === agora ? <Botao titulo="Ver o que veio do banco" tipo="vazado" aoTocar={irAoBanco} /> : null}
    </View>
  );
}

/** Receita no cartão e no convênio é devolução. Sem a palavra, só a cor a separa da compra de mesmo nome. */
const ehEstorno = ({ tipo, meioTipo }: Lancamento) => tipo === 'receita' && (meioTipo === 'credito' || meioTipo === 'convenio');

function LinhaDoLancamento({ lancamento: l, tambem }: { lancamento: Lancamento; tambem?: string | null }) {
  // O valor à direita é o da compra inteira, e o que pesa no mês é a parcela.
  const parcelado = l.parcelas > 1 && `em ${l.parcelas}x de ${formatarReais(dividirEmParcelas(l.valor, l.parcelas).at(-1)!)}`;
  return (
    <Linha icone={l.categoriaIcone ?? iconeSemCategoria(l.tipo, !ehEstorno(l))} linhasDoTitulo={2} titulo={l.descricao}
      detalhe={[diaBreve(l.data), ehEstorno(l) && 'estorno', l.meioNome, l.donoNome, parcelado, tambem && `“${tambem}”`].filter(Boolean).join(', ')}
      aoTocar={() => router.push({ pathname: '/lancamento', params: { id: l.id } })}
      direita={<Dinheiro tipo="forte" valor={l.valor} cor={l.tipo === 'receita' ? 'positivo' : 'tinta'} />} />
  );
}

const POR_VEZ = 50;

function Achados({ termo, escolhido, aoFiltrar }: PropsDoFiltro & { termo: string }) {
  const [mostrar, setMostrar] = useState({ termo, quantos: POR_VEZ });
  const quantos = mostrar.termo === termo ? mostrar.quantos : POR_VEZ;
  const prontos = useConsulta(async (r) => (await r.todosOsLancamentos()).map((l): LancamentoComNomes & { busca: Pronto } => ({
    ...l, busca: preparar({ textos: [l.descricao, l.categoriaNome, l.meioNome, l.donoNome, ehEstorno(l) ? 'Estorno' : null], escondidos: [l.loja, l.noBanco], valor: l.valor, parcelas: l.parcelas }),
  })));
  const achados = useMemo(() => procurar(prontos ?? [], termo), [prontos, termo]);
  if (!prontos) return null;

  const filtro = filtroQueServe(escolhido, achados);
  const visiveis = achados.filter((l) => passa(filtro, l));
  const gastos = visiveis.reduce((soma, l) => (l.daFolhaDeOutro ? soma : l.tipo === 'gasto' ? soma + l.valor : ehEstorno(l) ? soma - l.valor : soma), 0);
  const naTela = visiveis.slice(0, quantos);
  const meses = [...new Set(naTela.map((l) => competenciaDoDia(l.data)))];
  return (
    <>
      <FiltroDeDono itens={achados} filtro={filtro} aoFiltrar={aoFiltrar} />
      <Texto cor="suave" accessibilityLiveRegion="polite">
        {visiveis.length === 0 ? (achados.length === 0 ? 'Nenhum lançamento encontrado.' : 'Nenhum lançamento seu com esse texto.')
          : `${visiveis.length === 1 ? '1 lançamento' : `${visiveis.length} lançamentos`}${gastos === 0 ? '' : `, ${formatarReais(Math.abs(gastos))} em ${gastos > 0 ? 'gastos' : 'estornos'}`}`}
      </Texto>
      {meses.map((mes) => (
        <Secao key={mes} titulo={mesPorExtenso(mes)}>
          <Cartela>
            {naTela.filter((l) => competenciaDoDia(l.data) === mes).map((l) => (
              <LinhaDoLancamento key={l.id} lancamento={l} tambem={nomeQueAchou(l, [l.loja, l.noBanco], termo)} />
            ))}
          </Cartela>
        </Secao>
      ))}
      {visiveis.length > quantos ? <Botao titulo="Mostrar mais" tipo="vazado" aoTocar={() => setMostrar({ termo, quantos: quantos + POR_VEZ })} /> : null}
    </>
  );
}

/** Numa linha só, para não empurrar para baixo o que foi comprado neste mês. */
function Parcelas({ parcelas, sempreAbertas }: { parcelas: ParcelaDoMes[]; sempreAbertas: boolean }) {
  const [tocada, setTocada] = useState(false);
  if (parcelas.length === 0) return null;
  const aberta = sempreAbertas || tocada;
  return (
    <>
      <Linha icone="layers-outline" linhasDoTitulo={2} titulo={parcelas.length === 1 ? '1 parcela de antes' : `${parcelas.length} parcelas de antes`}
        aoTocar={sempreAbertas ? undefined : () => setTocada(!tocada)} aberta={sempreAbertas ? undefined : aberta}
        direita={<Dinheiro tipo="forte" valor={parcelas.reduce((soma, p) => soma + p.valor, 0)} />} />
      {aberta ? parcelas.map((p) => (
        <Linha key={p.lancamentoId} titulo={p.descricao}
          detalhe={[`${p.numero} de ${p.parcelas}`, p.meioNome, `comprado em ${p.numero > 12 ? diaCompleto(p.data) : diaCurto(p.data)}`, p.donoNome].filter(Boolean).join(', ')}
          aoTocar={() => router.push({ pathname: '/lancamento', params: { id: p.lancamentoId } })}
          direita={<Dinheiro valor={p.valor} cor={p.valor < 0 ? 'positivo' : 'tinta'} />} />
      )) : null}
    </>
  );
}
