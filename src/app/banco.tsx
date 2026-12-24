import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ehConvenio, type Categoria } from '@/dados/repositorio';
import { ficaDeFora, nomeDaLoja, type MotivoDeFora } from '@/dominio/comprasDoBanco';
import { diaCurto, diaDeDate, diaPorExtenso, hoje, type Dia } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { somarDias } from '@/dominio/periodo';
import { buscarCompras, ultimaBusca } from '@/pluggy/busca';
import { finaisSemDono } from '@/dados/panorama';
import { comprasParaLancar, type CompraParaLancar } from '@/pluggy/compras';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Cartela, Dinheiro, Icone, Linha, Secao, TelaDeBlocos, Texto, type Bloco } from '@/ui/basico';
import { AvisoDeFinais, PAUSA_MS } from '@/ui/Dono';
import { espaco } from '@/ui/tema';

const DE_FORA: Record<MotivoDeFora, string> = {
  fatura: 'Pagamento de fatura', guardado: 'Guardado ou investido', transferencia: 'Transferência entre contas suas',
};
/** Por quantos dias ainda interessa rever o que já foi tratado. */
const DIAS_TRATADOS = 60;
/** Quantas das já tratadas aparecem de cada vez. */
const TRATADAS_POR_VEZ = 30;

export default function ComprasDoBanco() {
  const repo = useRepositorio();
  const lido = useConsulta(async (r) => {
    const [compras, meios, categorias, busca, contas, semDono] = await Promise.all(
      [comprasParaLancar(r), r.meios(), r.categorias(), ultimaBusca(r), r.contasLigadas(), finaisSemDono(r)]);
    return { compras, categorias, busca, semDono, temConta: contas.length > 0, meios: new Map(meios.filter((m) => !ehConvenio(m)).map((m) => [m.id, m.nome])) };
  });
  const [pedido, setPedido] = useState({ vez: 0, deNovo: false });
  const [buscando, setBuscando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<'lancando' | 'decidindo' | null>(null);
  useEffect(() => {
    let montado = true;
    buscarCompras(repo, pedido.deNovo).then(() => null, mensagemDe).then((falha) => {
      if (!montado) return;
      setErro(falha);
      setBuscando(false);
    });
    return () => { montado = false; };
  }, [repo, pedido]);
  if (!lido) return null;

  const { compras, meios, categorias, busca, temConta, semDono } = lido;
  const novas = compras.filter((c) => c.situacao === 'nova');
  // Uma já lançada também volta para cá quando o banco muda o valor.
  const [emDuvida, certas] = [compras.filter((c) => c.duvida), novas.filter((c) => !c.duvida)];
  const recentes = compras.filter((c) => c.tratadaEm && c.tratadaEm >= somarDias(hoje(), -DIAS_TRATADOS));
  const jaLancadas = recentes.filter((c) => c.lancamentoId && !c.lancadaDaqui && !c.duvida);
  const deFora = recentes.filter((c) => !c.lancamentoId);
  const nomeDo = (meioId: number) => meios.get(meioId) ?? 'Cartão removido';
  /** Onde a compra entra e, no cartão dividido, de quem ela é. */
  const entraEm = ({ meioId, donoNome }: CompraParaLancar) => [nomeDo(meioId), donoNome].filter(Boolean).join(', ');
  const porDia = new Map<Dia, CompraParaLancar[]>();
  for (const c of certas) porDia.set(c.dia, [...(porDia.get(c.dia) ?? []), c]);

  /** Uma gravação por vez: o segundo toque não pode lançar de novo. */
  async function fazer(o: 'lancando' | 'decidindo', tarefa: () => Promise<void>) {
    setOcupado(o);
    try { await tarefa(); } catch (e) { avisar('Não foi possível salvar', mensagemDe(e)); }
    setTimeout(() => setOcupado(null), PAUSA_MS);
  }

  async function lancarTodas() {
    const soma = certas.reduce((total, { dados }) => total + (dados.tipo === 'gasto' ? dados.valor : -dados.valor), 0);
    const sim = await confirmar(certas.length === 1 ? 'Lançar esta compra?' : `Lançar ${certas.length} compras?`,
      `${certas.length === 1 ? 'São' : 'Somam'} ${formatarReais(soma)}. Entram com o nome e a categoria da lista, e dá para corrigir depois.`, 'Lançar');
    if (sim) await repo.lancarNovas(certas.map(({ id, dados }) => ({ id, dados })));
  }

  const blocos: Bloco[] = [
    ...emDuvida.map((compra, i) => ({
      chave: `duvida ${compra.id}`, junto: i > 0,
      montar: () => (
        <Secao titulo={i === 0 ? 'Confira antes' : undefined}>
          <EmDuvida compra={compra} meio={entraEm(compra)} categorias={categorias} ocupado={ocupado !== null} nomeDo={nomeDo}
            aoLigar={(lancamentoId) => void fazer('decidindo', () => repo.ligarCompra(compra.id, lancamentoId))}
            aoManter={() => void fazer('decidindo', () => repo.manterValor(compra.id))}
            aoDeixar={() => void fazer('decidindo', () => repo.deixarDeFora(compra.id))} />
        </Secao>
      ),
    })),
    ...[...porDia].map(([dia, doDia]) => ({
      chave: dia,
      montar: () => (
        <Secao titulo={diaPorExtenso(dia)}>
          <Cartela>{doDia.map((c) => <LinhaDaCompra key={c.id} compra={c} detalhe={entraEm(c)} categorias={categorias} />)}</Cartela>
        </Secao>
      ),
    })),
  ];

  return (
    <>
      <Stack.Screen options={{
        headerRight: () => (temConta ? (
          <BotaoDeIcone nome="refresh-outline" rotulo="Buscar agora" desativado={buscando}
            aoTocar={() => { setBuscando(true); setErro(null); setPedido(({ vez }) => ({ vez: vez + 1, deNovo: true })); }} />
        ) : null),
      }} />
      <TelaDeBlocos blocos={blocos}
        antes={
          <>
            {[erro, ...busca.problemas].filter((p) => p !== null).map((problema) => (
              <Cartela key={problema} style={{ paddingVertical: espaco.m }}><Texto tipo="nota" cor="alerta">{problema}</Texto></Cartela>
            ))}
            <Texto tipo="nota" cor="suave" accessibilityLiveRegion="polite">
              {!temConta ? 'Falta dizer em qual cartão ou conta do Centavo entra cada conta do banco. Isso fica em Ajustes, Conexão com o banco.'
                : buscando ? 'Buscando no banco…' : `${busca.em ? `Busca de ${quando(busca.em)}. ` : ''}A Pluggy lê o banco uma vez por dia, e uma compra pode levar alguns dias para aparecer.`}
            </Texto>
            {semDono.length > 0 ? <View style={{ gap: espaco.p }}><AvisoDeFinais semDono={semDono} /></View> : null}
            {blocos.length === 0 && !buscando && !erro && busca.problemas.length === 0 && temConta
              ? <Texto cor="suave" style={{ textAlign: 'center' }}>Nenhuma compra para conferir.</Texto> : null}
          </>
        }
        depois={
          <>
            <Tratadas titulo="Já estavam lançadas" icone="checkmark-done-outline" compras={jaLancadas}
              detalhe={(c) => `${diaCurto(c.dia)}, ${entraEm(c)}`} />
            <Tratadas titulo="Deixadas de fora" icone="remove-circle-outline" compras={deFora}
              detalhe={(c) => `${diaCurto(c.dia)}. ${ficaDeFora(c.motivo) && c.situacao === 'fora' ? DE_FORA[c.motivo as MotivoDeFora]
                : c.situacao === 'lancada' ? 'Você apagou o lançamento' : 'Você deixou de fora'}`} />
          </>
        }
        rodape={certas.length > 0 ? (
          <Botao titulo={certas.length === 1 ? 'Lançar a nova' : `Lançar as ${certas.length} novas`} aoTocar={() => void fazer('lancando', lancarTodas)}
            ocupado={ocupado === 'lancando'} desativado={buscando || ocupado !== null} />
        ) : undefined} />
    </>
  );
}

function quando(em: number): string {
  const data = new Date(em);
  const [dia, hora] = [diaDeDate(data), `${data.getHours()}h${data.getMinutes().toString().padStart(2, '0')}`];
  return dia === hoje() ? `hoje às ${hora}` : `${diaCurto(dia)} às ${hora}`;
}

/** navigate: um toque duplo não abre dois formulários. Quando só o valor mudou, abre o lançamento que já existe. */
const abrir = ({ id, duvida, lancamentoId }: CompraParaLancar) =>
  router.navigate({ pathname: '/lancamento', params: duvida && lancamentoId ? { id: lancamentoId } : { compra: id } });

function LinhaDaCompra({ compra, detalhe, categorias }: { compra: CompraParaLancar; detalhe: string; categorias: Categoria[] }) {
  const { dados } = compra;
  // O nome que a pessoa deu à compra anterior pode não servir para esta: "Mercado Livre" vende de tudo.
  const noBanco = nomeDaLoja(compra.descricao);
  const partes = [dados.tipo === 'receita' && 'Estorno', detalhe, dados.parcelas > 1 && `em ${dados.parcelas}x`].filter(Boolean).join(', ');
  return (
    <Linha icone={categorias.find((c) => c.id === dados.categoriaId)?.icone ?? 'help-outline'} titulo={dados.descricao}
      detalhe={dados.descricao === noBanco ? partes : `${partes}. No banco: ${noBanco}`} aoTocar={() => abrir(compra)}
      direita={dados.valor > 0 ? <Dinheiro tipo="forte" valor={dados.valor} cor={dados.tipo === 'receita' ? 'positivo' : 'tinta'} /> : <Icone nome="chevron-forward" />} />
  );
}

function EmDuvida({ compra, meio, categorias, ocupado, nomeDo, aoLigar, aoManter, aoDeixar }: {
  compra: CompraParaLancar; meio: string; categorias: Categoria[]; ocupado: boolean; nomeDo: (meioId: number) => string;
  aoLigar: (lancamentoId: number) => void; aoManter: () => void; aoDeixar: () => void;
}) {
  const { lancamentoId } = compra;
  return (
    <Cartela>
      <LinhaDaCompra compra={compra} detalhe={`${diaCurto(compra.dia)}, ${meio}`} categorias={categorias} />
      <Texto tipo="nota" cor="alerta">{compra.duvida}</Texto>
      {compra.parecidos.map((l) => (
        <Linha key={l.id} icone="copy-outline" titulo={l.descricao}
          detalhe={`${formatarReais(l.valor)}${l.parcelas > 1 ? ` em ${l.parcelas}x` : ''} em ${diaCurto(l.data)}, ${nomeDo(l.meioId)}`}
          direita={<Botao titulo="É esta" tipo="vazado" aoTocar={() => aoLigar(l.id)} desativado={ocupado} />} />
      ))}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
        {lancamentoId ? (
          <>
            <Botao titulo="Manter o meu" tipo="vazado" aoTocar={aoManter} desativado={ocupado} />
            <Botao titulo="Usar o do banco" tipo="vazado" aoTocar={() => aoLigar(lancamentoId)} desativado={ocupado} />
          </>
        ) : (
          <>
            <Botao titulo="Deixar de fora" tipo="vazado" aoTocar={aoDeixar} desativado={ocupado} />
            <Botao titulo={compra.parecidos.length > 0 ? 'É outra compra' : 'Conferir'} tipo="vazado" aoTocar={() => abrir(compra)} desativado={ocupado} />
          </>
        )}
      </View>
    </Cartela>
  );
}

/** O que já foi resolvido fica recolhido, mas à mão: um engano do app se corrige daqui. */
function Tratadas({ titulo, icone, compras, detalhe }: {
  titulo: string; icone: string; compras: CompraParaLancar[]; detalhe: (compra: CompraParaLancar) => string;
}) {
  const [ate, setAte] = useState(0);
  if (compras.length === 0) return null;
  return (
    <Cartela>
      <Linha icone={icone} titulo={`${titulo}: ${compras.length}`} aoTocar={() => setAte(ate > 0 ? 0 : TRATADAS_POR_VEZ)} direita={<Icone nome={ate > 0 ? 'chevron-up' : 'chevron-down'} />} />
      {compras.slice(0, ate).map((c) => (
        <Linha key={c.id} titulo={c.dados.descricao} detalhe={detalhe(c)} aoTocar={() => abrir(c)}
          direita={c.dados.valor > 0 ? <Dinheiro valor={c.valor} /> : <Icone nome="chevron-forward" />} />
      ))}
      {ate > 0 && ate < compras.length ? <Botao titulo="Mostrar mais" tipo="vazado" aoTocar={() => setAte(ate + TRATADAS_POR_VEZ)} /> : null}
    </Cartela>
  );
}
