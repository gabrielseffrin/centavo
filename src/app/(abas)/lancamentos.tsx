import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { prepararNovo } from '@/dados/rascunho';
import type { Lancamento, LancamentoComNomes, ParcelaDoMes } from '@/dados/repositorio';
import { nomeQueAchou, preparar, procurar, type Pronto } from '@/dominio/busca';
import { competenciaDoDia, diaCompleto, diaCurto, diaPorExtenso, hoje, mesPorExtenso, somarMeses } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { useConsulta } from '@/seguranca/Sessao';
import { Botao, BotaoDeIcone, Campo, Cartela, Dinheiro, Icone, Linha, Secao, SeletorDeMes, Tela, Texto } from '@/ui/basico';
import { FiltroDeDono, filtroQueServe, passa, type Filtro } from '@/ui/Dono';

export default function Lancamentos() {
  const [mes, setMes] = useState(competenciaDoDia(hoje()));
  const [termo, setTermo] = useState('');
  const [escolhido, setEscolhido] = useState<Filtro>(null);
  const procurando = termo.trim() !== '';

  return (
    <Tela topo rodape={<Botao titulo="Lançar gasto" aoTocar={() => { prepararNovo(); router.push('/lancamento'); }} />}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}><Campo rotulo="Buscar em todos os meses" value={termo} onChangeText={setTermo} autoCorrect={false} /></View>
        {procurando ? <BotaoDeIcone nome="close-outline" rotulo="Limpar busca" aoTocar={() => setTermo('')} /> : null}
      </View>
      {procurando ? <Achados termo={termo} escolhido={escolhido} aoFiltrar={setEscolhido} /> : (
        <DoMes mes={mes} aoMudar={setMes} escolhido={escolhido} aoFiltrar={setEscolhido} />
      )}
    </Tela>
  );
}

type PropsDoFiltro = { escolhido: Filtro; aoFiltrar: (filtro: Filtro) => void };

function DoMes({ mes, aoMudar, escolhido, aoFiltrar }: PropsDoFiltro & { mes: string; aoMudar: (mes: string) => void }) {
  const lidos = useConsulta((r) => Promise.all([r.lancamentosDoMes(mes), r.parcelasDoMes(mes)]), [mes]);
  if (!lidos) return null;

  const [doMes, deAntes] = lidos;
  const todos = [...doMes, ...deAntes];
  const filtro = filtroQueServe(escolhido, todos);
  const visiveis = doMes.filter((l) => passa(filtro, l));
  const parcelas = deAntes.filter((p) => passa(filtro, p));
  const dias = [...new Set(visiveis.map((l) => l.data))];

  return (
    <>
      <SeletorDeMes titulo={mesPorExtenso(mes)} aoVoltar={() => aoMudar(somarMeses(mes, -1))} aoAvancar={() => aoMudar(somarMeses(mes, 1))} />
      <FiltroDeDono itens={todos} filtro={filtro} aoFiltrar={aoFiltrar} />
      <Parcelas parcelas={parcelas} sempreAbertas={visiveis.length === 0} />
      {visiveis.length + parcelas.length === 0 ? (
        <Texto cor="suave" style={{ textAlign: 'center' }}>{todos.length === 0 ? 'Nada lançado neste mês.' : 'Nenhum lançamento seu neste mês.'}</Texto>
      ) : null}
      {dias.map((dia) => (
        <Secao key={dia} titulo={diaPorExtenso(dia)}>
          <Cartela>{visiveis.filter((l) => l.data === dia).map((l) => <LinhaDoLancamento key={l.id} lancamento={l} />)}</Cartela>
        </Secao>
      ))}
    </>
  );
}

/** Receita no cartão e no convênio é devolução. Sem a palavra, só a cor a separa da compra de mesmo nome. */
const ehEstorno = ({ tipo, meioTipo }: Lancamento) => tipo === 'receita' && (meioTipo === 'credito' || meioTipo === 'convenio');

function LinhaDoLancamento({ lancamento: l, antes, tambem }: { lancamento: Lancamento; antes?: string; tambem?: string | null }) {
  return (
    <Linha icone={l.categoriaIcone ?? 'help-outline'} titulo={l.descricao}
      detalhe={[antes, ehEstorno(l) && 'Estorno', l.meioNome, l.parcelas > 1 && `em ${l.parcelas}x`, l.donoNome, tambem && `“${tambem}”`].filter(Boolean).join(', ')}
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
              <LinhaDoLancamento key={l.id} lancamento={l} antes={diaCurto(l.data)} tambem={nomeQueAchou(l, [l.loja, l.noBanco], termo)} />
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
    <Cartela>
      <Linha icone="repeat-outline" titulo={`Parcelas: ${parcelas.length}`} detalhe="De compras anteriores"
        aoTocar={sempreAbertas ? undefined : () => setTocada(!tocada)}
        direita={(
          <>
            <Dinheiro tipo="forte" valor={parcelas.reduce((soma, p) => soma + p.valor, 0)} />
            {sempreAbertas ? null : <Icone nome={aberta ? 'chevron-up' : 'chevron-down'} />}
          </>
        )} />
      {aberta ? parcelas.map((p) => (
        <Linha key={p.lancamentoId} titulo={p.descricao}
          detalhe={[`${p.numero} de ${p.parcelas}`, p.meioNome, `comprado em ${p.numero > 12 ? diaCompleto(p.data) : diaCurto(p.data)}`, p.donoNome].filter(Boolean).join(', ')}
          aoTocar={() => router.push({ pathname: '/lancamento', params: { id: p.lancamentoId } })}
          direita={<Dinheiro valor={p.valor} cor={p.valor < 0 ? 'positivo' : 'tinta'} />} />
      )) : null}
    </Cartela>
  );
}
