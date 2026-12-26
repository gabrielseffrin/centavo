import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { comoPagamentoDe, nomeDaOcorrencia, ocorrenciaDe, type Conta } from '@/dados/contas';
import { aceitar, entrouNaConta, type Candidato } from '@/dados/entradas';
import { finaisSemDono, partes } from '@/dados/panorama';
import { ehConvenio, type Categoria } from '@/dados/repositorio';
import { ficaDeFora, type MotivoDeFora } from '@/dominio/comprasDoBanco';
import { valorPerto, type Reconhecida } from '@/dominio/contasFixas';
import { diaCurto, diaDeDate, diaPorExtenso, hoje, type Dia } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { somarDias } from '@/dominio/periodo';
import { buscarCompras, ultimaBusca } from '@/pluggy/busca';
import { comprasParaLancar, contaCerta, nomeNoBanco, type CompraParaLancar } from '@/pluggy/compras';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Cartela, Dinheiro, Icone, Linha, Secao, TelaDeBlocos, Texto, type Bloco } from '@/ui/basico';
import { Candidatos, ContasQuePaga, perguntarSeE } from '@/ui/Candidatos';
import { AvisoDeFinais, PAUSA_MS } from '@/ui/Dono';
import { espaco } from '@/ui/tema';

const DE_FORA: Record<MotivoDeFora, string> = {
  fatura: 'Pagamento de fatura', guardado: 'Guardado ou investido', transferencia: 'Entre contas suas',
};
function porQueFora(c: CompraParaLancar): string {
  if (c.situacao === 'lancada') return 'Você apagou o lançamento';
  if (c.parteDe !== null) return `Parte de ${c.parteDeNome}`;
  if (!ficaDeFora(c.motivo)) return 'Você deixou de fora';
  return entrouNaConta(c) && c.motivo === 'guardado' ? 'Veio de investimento. Toque se quiser somar à sobra' : DE_FORA[c.motivo as MotivoDeFora];
}
/** Por quantos dias ainda interessa rever o que já foi tratado. */
const DIAS_TRATADOS = 60;
/** Quantas das já tratadas aparecem de cada vez. */
const TRATADAS_POR_VEZ = 30;

export default function DoBanco() {
  const repo = useRepositorio();
  const lido = useConsulta(async (r) => {
    const [compras, meios, categorias, busca, contas, semDono, daFatura] = await Promise.all(
      [comprasParaLancar(r), r.meios(), r.categorias(), ultimaBusca(r), r.contasLigadas(), finaisSemDono(r), partes(r, hoje())]);
    const devem = [...new Set(daFatura.filter((p) => p.falta !== null && p.falta > 0).map((p) => p.nome))];
    return { compras, categorias, busca, semDono, devem, temConta: contas.length > 0, meios: new Map(meios.filter((m) => !ehConvenio(m)).map((m) => [m.id, m.nome])) };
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

  const { compras, meios, categorias, busca, temConta, semDono, devem } = lido;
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
    const entradas = certas.filter(entrouNaConta);
    const entra = entradas.reduce((total, { dados }) => total + dados.valor, 0);
    const sai = certas.filter((c) => !entrouNaConta(c)).reduce((total, { dados }) => total + (dados.tipo === 'gasto' ? dados.valor : -dados.valor), 0);
    const somas = [sai > 0 && `saem ${formatarReais(sai)}`, sai < 0 && `voltam ${formatarReais(-sai)} em estornos`, entra > 0 && `entram ${formatarReais(entra)}`].filter(Boolean).join(' e ');
    // O app pode não ter reconhecido quem mandou, e a parte de alguém não é receita.
    const cuidado = entradas.length > 0 && devem.length > 0 ? ` Se algum é a parte de ${devem.join(' ou de ')}, toque nele antes.` : '';
    const sim = await confirmar(certas.length === 1 ? 'Lançar?' : `Lançar ${certas.length} de uma vez?`,
      `${somas ? `${somas[0]!.toUpperCase()}${somas.slice(1)}. ` : ''}${certas.length === 1 ? 'Vai' : 'Vão'} com o nome e a categoria da lista, e dá para corrigir depois.${cuidado}`, 'Lançar');
    if (sim) await repo.lancarNovas(certas.map(({ id, dados }) => ({ id, dados })));
  }

  /** O que já foi lançado também paga a conta que o banco reconhece. Se o valor é outro, só a pessoa sabe. */
  async function ligar(compra: CompraParaLancar, lancamentoId: number) {
    const paga = compra.parecidos.some((l) => l.id === lancamentoId && l.contaFixaId) ? null : contaCerta(compra);
    const sim = paga && !valorPerto(compra.valor, paga.conta) ? await perguntarSeE(paga) : true;
    if (sim !== null) await repo.ligarCompra(compra.id, lancamentoId, paga && sim ? ocorrenciaDe(paga) : null);
  }

  async function naoEraDe({ id, parteDeNome }: CompraParaLancar) {
    if (await confirmar(`Não é a parte de ${parteDeNome}?`, `Ela deixa de contar no acerto de ${parteDeNome}. O que você marcou à mão continua marcado.`, 'Desfazer')) {
      await fazer('decidindo', () => repo.desfazerParte(id));
    }
  }

  const blocos: Bloco[] = [
    ...emDuvida.map((compra, i) => ({
      chave: `duvida ${compra.id}`, junto: i > 0,
      montar: () => (
        <Secao titulo={i === 0 ? 'Confira antes' : undefined}>
          <EmDuvida compra={compra} meio={entraEm(compra)} categorias={categorias} ocupado={ocupado !== null} nomeDo={nomeDo}
            aoLigar={(lancamentoId) => void fazer('decidindo', () => ligar(compra, lancamentoId))}
            aoManter={() => void fazer('decidindo', () => repo.manterValor(compra.id))}
            aoAceitar={(c) => void fazer('decidindo', () => aceitar(repo, compra, c))}
            aoPagar={(c) => void fazer('decidindo', () => repo.lancarCompra(compra, comoPagamentoDe(compra.dados, c)))}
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
              ? <Texto cor="suave" style={{ textAlign: 'center' }}>Nada para conferir.</Texto> : null}
          </>
        }
        depois={
          <>
            <Tratadas titulo="Já estavam lançados" icone="checkmark-done-outline" compras={jaLancadas}
              detalhe={(c) => `${diaCurto(c.dia)}, ${entraEm(c)}`} aoTocar={abrir} />
            <Tratadas titulo="Ficaram de fora" icone="remove-circle-outline" compras={deFora}
              detalhe={(c) => `${diaCurto(c.dia)}. ${porQueFora(c)}`} aoTocar={(c) => (c.parteDe === null ? abrir(c) : void naoEraDe(c))} />
          </>
        }
        rodape={certas.length > 0 ? (
          <Botao titulo={certas.length === 1 ? 'Lançar' : `Lançar ${certas.length} de uma vez`} aoTocar={() => void fazer('lancando', lancarTodas)}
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
  const noBanco = nomeNoBanco(compra);
  const partes = [entrouNaConta(compra) ? 'Entrou' : dados.tipo === 'receita' && 'Estorno', detalhe, dados.parcelas > 1 && `em ${dados.parcelas}x`].filter(Boolean).join(', ');
  // Já diz de que mês é: na conta fixa, o nome sozinho não conta que ela fica paga.
  const [titulo, resto] = compra.paga ? [nomeDaOcorrencia(compra.paga.conta.descricao, compra.paga.mes), `Conta fixa, ${partes}`] : [dados.descricao, partes];
  return (
    <Linha icone={categorias.find((c) => c.id === dados.categoriaId)?.icone ?? 'help-outline'} titulo={titulo}
      detalhe={dados.descricao === noBanco ? resto : `${resto}. No banco: ${noBanco}`} aoTocar={() => abrir(compra)}
      direita={dados.valor > 0 ? <Dinheiro tipo="forte" valor={dados.valor} cor={dados.tipo === 'receita' ? 'positivo' : 'tinta'} /> : <Icone nome="chevron-forward" />} />
  );
}

function EmDuvida({ compra, meio, categorias, ocupado, nomeDo, aoLigar, aoManter, aoAceitar, aoPagar, aoDeixar }: {
  compra: CompraParaLancar; meio: string; categorias: Categoria[]; ocupado: boolean; nomeDo: (meioId: number) => string;
  aoLigar: (lancamentoId: number) => void; aoManter: () => void; aoAceitar: (c: Candidato) => void; aoPagar: (c: Reconhecida<Conta>) => void; aoDeixar: () => void;
}) {
  const { lancamentoId } = compra;
  const temOpcao = compra.parecidos.length + compra.candidatos.length + compra.contas.length > 0;
  return (
    <Cartela>
      <LinhaDaCompra compra={compra} detalhe={`${diaCurto(compra.dia)}, ${meio}`} categorias={categorias} />
      <Texto tipo="nota" cor="alerta">{compra.duvida}</Texto>
      <Candidatos candidatos={compra.candidatos} ocupado={ocupado} aoAceitar={aoAceitar} />
      {/* Com o que já foi lançado na lista, um segundo "É esta" confundiria. A conta aparece em "É outra compra". */}
      {compra.parecidos.length === 0 ? <ContasQuePaga contas={compra.contas} ocupado={ocupado} aoPagar={aoPagar} /> : null}
      {compra.parecidos.map((l) => (
        <Linha key={l.id} icone="copy-outline" titulo={l.descricao}
          detalhe={`${formatarReais(l.valor)}${l.parcelas > 1 ? ` em ${l.parcelas}x` : ''} em ${diaCurto(l.data)}, ${nomeDo(l.meioId)}`}
          direita={<Botao titulo={entrouNaConta(compra) ? 'É este' : 'É esta'} tipo="vazado" aoTocar={() => aoLigar(l.id)} desativado={ocupado} />} />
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
            <Botao titulo={!temOpcao ? 'Conferir' : entrouNaConta(compra) ? 'É outro' : 'É outra compra'} tipo="vazado" aoTocar={() => abrir(compra)} desativado={ocupado} />
          </>
        )}
      </View>
    </Cartela>
  );
}

/** O que já foi resolvido fica recolhido, mas à mão: um engano do app se corrige daqui. */
function Tratadas({ titulo, icone, compras, detalhe, aoTocar }: {
  titulo: string; icone: string; compras: CompraParaLancar[]; detalhe: (compra: CompraParaLancar) => string; aoTocar: (compra: CompraParaLancar) => void;
}) {
  const [ate, setAte] = useState(0);
  if (compras.length === 0) return null;
  return (
    <Cartela>
      <Linha icone={icone} titulo={`${titulo}: ${compras.length}`} aoTocar={() => setAte(ate > 0 ? 0 : TRATADAS_POR_VEZ)} direita={<Icone nome={ate > 0 ? 'chevron-up' : 'chevron-down'} />} />
      {compras.slice(0, ate).map((c) => (
        <Linha key={c.id} titulo={c.dados.descricao} detalhe={detalhe(c)} aoTocar={() => aoTocar(c)}
          direita={c.dados.valor > 0 ? <Dinheiro valor={c.valor} /> : <Icone nome="chevron-forward" />} />
      ))}
      {ate > 0 && ate < compras.length ? <Botao titulo="Mostrar mais" tipo="vazado" aoTocar={() => setAte(ate + TRATADAS_POR_VEZ)} /> : null}
    </Cartela>
  );
}
