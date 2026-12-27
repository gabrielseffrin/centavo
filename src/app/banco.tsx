import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { comoPagamentoDe, nomeDaOcorrencia, ocorrenciaDe, type Conta } from '@/dados/contas';
import { aceitar, entrouNaConta, type Candidato } from '@/dados/entradas';
import { finaisSemDono, partes } from '@/dados/panorama';
import { ehConvenio, type Categoria } from '@/dados/repositorio';
import { ficaDeFora, type MotivoDeFora } from '@/dominio/comprasDoBanco';
import { valorPerto, type Reconhecida } from '@/dominio/contasFixas';
import { diaBreve, diaCompleto, diaCurto, diaDeDate, diasEntre, hoje, type Dia } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { somarDias } from '@/dominio/periodo';
import { comMaiuscula } from '@/dominio/texto';
import { buscarCompras, ultimaBusca } from '@/pluggy/busca';
import { comprasParaLancar, contaCerta, nomeNoBanco, type CompraParaLancar } from '@/pluggy/compras';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, avisoCurto, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Cartela, Dinheiro, Icone, Linha, Secao, TelaDeBlocos, Texto, type Bloco } from '@/ui/basico';
import { Candidatos, ContasQuePaga, perguntarSeE } from '@/ui/Candidatos';
import { PAUSA_MS } from '@/ui/Dono';
import { iconeSemCategoria } from '@/ui/iconeSemCategoria';
import { ParaResponder, perguntaDosFinais } from '@/ui/ParaResponder';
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
/** A lista das prontas é montada aos pedaços: centenas de linhas de uma vez travam o celular. */
const POR_PEDACO = 8;
const DEMORA = 'Uma compra pode levar alguns dias para aparecer.';

export default function ParaConferir() {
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
  const nomeDo = (meioId: number) => meios.get(meioId) ?? 'Cartão ou conta que você tirou';
  /** Onde a compra entra e, no cartão dividido, de quem ela é. */
  const entraEm = ({ meioId, donoNome }: CompraParaLancar) => [nomeDo(meioId), donoNome].filter(Boolean).join(', ');
  const pedacos = Array.from({ length: Math.ceil(certas.length / POR_PEDACO) }, (_, i) => certas.slice(i * POR_PEDACO, (i + 1) * POR_PEDACO));
  const temOsDois = certas.length > 0 && emDuvida.length > 0;
  const entradas = certas.filter(entrouNaConta);
  const sai = certas.filter((c) => !entrouNaConta(c)).reduce((total, { dados }) => total + (dados.tipo === 'gasto' ? dados.valor : -dados.valor), 0);
  const quantas = certas.length === 1 ? 'Lançar' : `Lançar as ${certas.length}`;

  /** Uma gravação por vez: o segundo toque não pode lançar de novo. */
  async function fazer(o: 'lancando' | 'decidindo', tarefa: () => Promise<void>) {
    setOcupado(o);
    try { await tarefa(); } catch (e) { avisar('Não foi possível salvar', mensagemDe(e)); }
    setTimeout(() => setOcupado(null), PAUSA_MS);
  }

  async function lancarTodas() {
    const [uma] = certas;
    const semCategoria = certas.filter((c) => c.dados.categoriaId === null).length;
    // Uma só, sem nada a completar, já foi vista: perguntar de novo só atrasa.
    const direto = certas.length === 1 && semCategoria === 0 && entradas.length === 0;
    const entra = entradas.reduce((total, { dados }) => total + dados.valor, 0);
    const somas = [sai > 0 && `saem ${formatarReais(sai)}`, sai < 0 && `voltam ${formatarReais(-sai)} em estornos`, entra > 0 && `entram ${formatarReais(entra)}`].filter(Boolean).join(' e ');
    const avisos = [
      somas && `${comMaiuscula(somas)}.`,
      semCategoria > 0 && (certas.length === 1 ? 'Vai sem categoria.' : `${semCategoria} ${semCategoria === 1 ? 'vai' : 'vão'} sem categoria.`),
      // O app pode não ter reconhecido quem mandou, e a parte de alguém não é receita.
      entradas.length > 0 && devem.length > 0 && `Se ${certas.length === 1 ? 'é' : 'algum é'} a parte de ${devem.join(' ou de ')}, toque nele antes.`,
    ];
    if (!direto && !(await confirmar(`${quantas}?`, avisos.filter(Boolean).join(' '), 'Lançar'))) return;
    const lancou = await repo.lancarNovas(certas.map(({ id, dados }) => ({ id, dados })));
    if (lancou > 0) avisoCurto(certas.length === 1 && uma ? `Lançado em ${nomeDo(uma.meioId)}` : lancou === 1 ? '1 lançada' : `${lancou} lançadas`);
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
    ...pedacos.map((pedaco, i): Bloco => ({
      chave: `prontas ${i}`, junto: i > 0 && 'colado',
      montar: () => (
        <Secao titulo={i === 0 && temOsDois ? 'Prontas' : undefined}>
          <Cartela emenda={{ acima: i > 0, abaixo: i < pedacos.length - 1 }}>
            {pedaco.map((c) => <LinhaDaCompra key={c.id} compra={c} onde={entraEm(c)} categorias={categorias} />)}
          </Cartela>
        </Secao>
      ),
    })),
    ...emDuvida.map((compra, i): Bloco => ({
      chave: `duvida ${compra.id}`, junto: i > 0,
      montar: () => (
        <Secao titulo={i === 0 && temOsDois ? 'Para responder' : undefined}>
          <EmDuvida compra={compra} onde={entraEm(compra)} categorias={categorias} ocupado={ocupado !== null} nomeDo={nomeDo}
            aoLigar={(lancamentoId) => void fazer('decidindo', () => ligar(compra, lancamentoId))}
            aoManter={() => void fazer('decidindo', () => repo.manterValor(compra.id))}
            aoAceitar={(c) => void fazer('decidindo', () => aceitar(repo, compra, c))}
            aoPagar={(c) => void fazer('decidindo', () => repo.lancarCompra(compra, comoPagamentoDe(compra.dados, c)))}
            aoDeixar={() => void fazer('decidindo', () => repo.deixarDeFora(compra.id))} />
        </Secao>
      ),
    })),
  ];
  // As dúvidas ficam embaixo: sem o número delas no alto, sumiriam em um dia com muitas prontas.
  const contagem = [certas.length > 0 && `${certas.length} ${certas.length === 1 ? 'pronta' : 'prontas'}`, emDuvida.length > 0 && `${emDuvida.length} para responder`].filter(Boolean).join(', ');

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
            {erro ? <Cartela><Texto tipo="nota" cor="alerta">{erro}</Texto></Cartela> : null}
            {busca.problemas.length > 0 ? (
              <Cartela>
                {busca.problemas.map((problema) => (
                  <Linha key={problema} icone="alert-circle-outline" titulo="O banco precisa de atenção" detalhe={problema} alerta
                    aoTocar={() => router.navigate('/pluggy')} direita={<Icone nome="chevron-forward" />} />
                ))}
              </Cartela>
            ) : null}
            {temConta ? (
              <Texto tipo="nota" cor="suave" accessibilityLiveRegion="polite">
                {buscando ? 'Buscando no banco…' : [busca.em && `Buscado ${quando(busca.em)}.`, contagem && `${contagem}.`].filter(Boolean).join(' ')}
              </Texto>
            ) : (
              <Cartela>
                <Texto style={{ paddingVertical: espaco.p }}>Falta dizer onde entra cada conta do banco.</Texto>
                <Botao titulo="Escolher" tipo="vazado" aoTocar={() => router.navigate('/pluggy')} />
              </Cartela>
            )}
            {semDono.length > 0 ? <ParaResponder perguntas={semDono.map(perguntaDosFinais)} /> : null}
            {blocos.length === 0 && !buscando && !erro && busca.problemas.length === 0 && temConta
              ? <Texto cor="suave" style={{ textAlign: 'center' }}>Nada para conferir. {DEMORA}</Texto> : null}
          </>
        }
        depois={
          <>
            {blocos.length > 0 && temConta && !buscando ? <Texto tipo="nota" cor="suave">{DEMORA}</Texto> : null}
            <Tratadas titulo="Já estavam lançados" icone="checkmark-done-outline" compras={jaLancadas}
              detalhe={(c) => `${diaCurto(c.dia)}, ${entraEm(c)}`} aoTocar={abrir} />
            <Tratadas titulo="Ficaram de fora" icone="remove-circle-outline" compras={deFora}
              detalhe={(c) => `${diaCurto(c.dia)}. ${porQueFora(c)}`} aoTocar={(c) => (c.parteDe === null ? abrir(c) : void naoEraDe(c))} />
          </>
        }
        rodape={certas.length > 0 ? (
          <Botao titulo={certas.length > 1 && entradas.length === 0 && sai > 0 ? `${quantas}, ${formatarReais(sai)}` : quantas} aoTocar={() => void fazer('lancando', lancarTodas)}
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

/** A parcelada de um ano atrás ainda chega, e só com o dia e o mês pareceria uma compra de agora. */
const quandoFoi = (dia: Dia) => (diasEntre(dia, hoje()) > 180 ? diaCompleto(dia) : diaBreve(dia));

/** navigate: um toque duplo não abre dois formulários. Quando só o valor mudou, abre o lançamento que já existe. */
const abrir = ({ id, duvida, lancamentoId }: CompraParaLancar) =>
  router.navigate({ pathname: '/lancamento', params: duvida && lancamentoId ? { id: lancamentoId } : { compra: id } });

function LinhaDaCompra({ compra, onde, categorias }: { compra: CompraParaLancar; onde: string; categorias: Categoria[] }) {
  const { dados } = compra;
  // O nome que a pessoa deu à compra anterior pode não servir para esta: "Mercado Livre" vende de tudo.
  const noBanco = nomeNoBanco(compra);
  const entrou = entrouNaConta(compra);
  const antes = [quandoFoi(compra.dia), compra.paga && 'conta fixa', entrou ? 'entrou' : dados.tipo === 'receita' && 'estorno'].filter(Boolean).join(', ');
  const depois = `${onde}${dados.parcelas > 1 ? `, em ${dados.parcelas}x` : ''}${dados.descricao === noBanco ? '' : `. No banco: ${noBanco}`}`;
  return (
    <Linha icone={categorias.find((c) => c.id === dados.categoriaId)?.icone ?? iconeSemCategoria(dados.tipo, entrou)}
      // Já diz de que mês é: na conta fixa, o nome sozinho não conta que ela fica paga.
      titulo={compra.paga ? nomeDaOcorrencia(compra.paga.conta.descricao, compra.paga.mes) : dados.descricao}
      detalhe={<>{antes}, {dados.categoriaId === null ? <><Texto tipo="nota" cor="alerta">sem categoria</Texto>, </> : null}{depois}</>} aoTocar={() => abrir(compra)}
      direita={dados.valor > 0 ? <Dinheiro tipo="forte" valor={dados.valor} cor={dados.tipo === 'receita' ? 'positivo' : 'tinta'} /> : <Icone nome="chevron-forward" />} />
  );
}

function EmDuvida({ compra, onde, categorias, ocupado, nomeDo, aoLigar, aoManter, aoAceitar, aoPagar, aoDeixar }: {
  compra: CompraParaLancar; onde: string; categorias: Categoria[]; ocupado: boolean; nomeDo: (meioId: number) => string;
  aoLigar: (lancamentoId: number) => void; aoManter: () => void; aoAceitar: (c: Candidato) => void; aoPagar: (c: Reconhecida<Conta>) => void; aoDeixar: () => void;
}) {
  const { lancamentoId, resposta } = compra;
  const este = entrouNaConta(compra) ? 'É este' : 'É esta';
  // Com o que já foi lançado na lista, um segundo "É esta" confundiria. A conta aparece em "Não, é outra".
  const contas = compra.parecidos.length === 0 ? compra.contas : [];
  const temOpcao = compra.parecidos.length + compra.candidatos.length + contas.length > 0;

  function sim() {
    const [parecido, candidato, conta] = [compra.parecidos[0], compra.candidatos[0], contas[0]];
    if (parecido) aoLigar(parecido.id);
    else if (candidato) aoAceitar(candidato);
    else if (conta) aoPagar(conta);
  }

  return (
    <Cartela>
      <LinhaDaCompra compra={compra} onde={onde} categorias={categorias} />
      <Texto cor={resposta ? 'tinta' : 'alerta'} tipo={resposta ? 'corpo' : 'nota'}>{compra.duvida}</Texto>
      {resposta === 'sim-ou-nao' ? null : (
        <>
          <Candidatos candidatos={compra.candidatos} ocupado={ocupado} aoAceitar={aoAceitar} />
          <ContasQuePaga contas={contas} ocupado={ocupado} aoPagar={aoPagar} />
          {compra.parecidos.map((l) => (
            <Linha key={l.id} icone="copy-outline" titulo={l.descricao}
              detalhe={`${formatarReais(l.valor)}${l.parcelas > 1 ? ` em ${l.parcelas}x` : ''} em ${diaCurto(l.data)}, ${nomeDo(l.meioId)}`}
              direita={<Botao titulo={este} tipo="vazado" aoTocar={() => aoLigar(l.id)} desativado={ocupado} />} />
          ))}
        </>
      )}
      {lancamentoId ? (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <Botao titulo="Manter o meu" tipo="vazado" aoTocar={aoManter} desativado={ocupado} />
          <Botao titulo="Usar o do banco" tipo="vazado" aoTocar={() => aoLigar(lancamentoId)} desativado={ocupado} />
        </View>
      ) : (
        // "Deixar de fora" longe das respostas: na pressa, passaria por "não", e a compra sumiria.
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <View style={{ marginLeft: -espaco.p }}><Botao justo discreto titulo="Deixar de fora" tipo="vazado" aoTocar={aoDeixar} desativado={ocupado} /></View>
          {/* "Sim" grava na hora: longe o bastante para um escorregão não cair nele. */}
          <View style={{ flexDirection: 'row', gap: espaco.g, marginLeft: 'auto' }}>
            <Botao justo titulo={!temOpcao ? 'Conferir' : `Não, é ${entrouNaConta(compra) ? 'outro' : 'outra'}`} tipo="vazado" aoTocar={() => abrir(compra)} desativado={ocupado} />
            {resposta === 'sim-ou-nao' ? <Botao justo titulo="Sim" tipo="vazado" aoTocar={sim} desativado={ocupado} /> : null}
          </View>
        </View>
      )}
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
      <Linha icone={icone} titulo={`${titulo}: ${compras.length}`} aoTocar={() => setAte(ate > 0 ? 0 : TRATADAS_POR_VEZ)} aberta={ate > 0} />
      {compras.slice(0, ate).map((c) => (
        <Linha key={c.id} titulo={c.dados.descricao} detalhe={detalhe(c)} aoTocar={() => aoTocar(c)}
          direita={c.dados.valor > 0 ? <Dinheiro valor={c.valor} /> : <Icone nome="chevron-forward" />} />
      ))}
      {ate > 0 && ate < compras.length ? <Botao titulo="Mostrar mais" tipo="vazado" aoTocar={() => setAte(ate + TRATADAS_POR_VEZ)} /> : null}
    </Cartela>
  );
}
