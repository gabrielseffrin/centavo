import { router, Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { comoPagamentoDe, contaDoGasto, nomeDaOcorrencia, ocorrenciaDe } from '@/dados/contas';
import { aceitar, emAberto, type Candidato } from '@/dados/entradas';
import { rascunho, type RascunhoDeLancamento } from '@/dados/rascunho';
import {
  cobraDepois, ehCartao, ehConta, ehConvenio, MUDOU_NO_BANCO, type Cartao, type Categoria, type Cobranca, type ContaGravada, type Convenio, type DadosDoLancamento, type EntradaFixa,
  type EntradaRecebida, type Lancamento, type Meio, type Pessoa, type Repositorio,
} from '@/dados/repositorio';
import { parecidos, type Lancado } from '@/dominio/comprasDoBanco';
import { competenciaDoDia, diaCurto, diaNoMes, diaPorExtenso, hoje, somarMeses, type Competencia, type Dia } from '@/dominio/datas';
import { categoriasDaFrente, juntarDetalhes, quandoFoi } from '@/dominio/detalhes';
import { dividirEmParcelas, formatarReais, MAXIMO_DE_PARCELAS } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra } from '@/dominio/fatura';
import { diaDoPagamento, mesDoDesconto, somarDias } from '@/dominio/periodo';
import type { AConferir, Duvida } from '@/nota/preencher';
import { enviarLeitura } from '@/nota/relatorio';
import { comoParteDe, compraParaLancar, conferirDaCompra, type CompraParaLancar } from '@/pluggy/compras';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { VERSAO_DE_TESTE } from '@/seguranca/versaoDeTeste';
import { avisar, avisoCurto, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Campo, CampoDeValor, Cartela, Dinheiro, Escolha, Icone, Interruptor, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { Candidatos, ContasQuePaga, perguntarSeE } from '@/ui/Candidatos';
import { EscolhaDeDono } from '@/ui/Dono';
import { escolherDia } from '@/ui/escolherDia';
import { espaco } from '@/ui/tema';

const CAMPOS: Record<keyof AConferir, string> = { valor: 'valor', descricao: 'descrição', meioId: 'pagamento', data: 'data', parcelas: 'parcelas' };

export default function TelaDeLancamento() {
  /**
   * `foto` muda a cada leitura da câmera: o formulário recomeça do topo, com o que ela deixou no rascunho. Com `conta` e `mes`,
   * é o pagamento de uma conta fixa.
   */
  const { id, foto, compra: compraId, conta: contaId, mes } = useLocalSearchParams<{ id?: string; foto?: string; compra?: string; conta?: string; mes?: Competencia }>();
  const carregado = useConsulta(async (r) => {
    const [ativos, categorias, existente, ultimoMeio, entradas, recebidas, cobranca, pessoas, donos, donoGravado, contas, usos] = await Promise.all([
      r.meios(), r.categorias(), id ? r.lancamento(Number(id)) : null, r.preferencia('ultimo-meio'),
      r.entradasFixas(), r.entradasRecebidas(), id ? r.cobrancaGravada(Number(id)) : null, r.pessoas(), r.donosDosFinais(),
      id ? r.donoGravado(Number(id)) : null, r.contasFixas(), usosDeAntes(r),
    ]);
    const conta = contas.find((c) => c.id === Number(contaId));
    // Uma compra continua podendo ser corrigida depois que o cartão ou o convênio dela saiu da lista.
    const arquivado = existente && !ativos.some((m) => m.id === existente.meioId) ? await r.meio(existente.meioId) : null;
    const meios = arquivado ? [...ativos, arquivado] : ativos;
    const compra = compraId ? await compraParaLancar(r, Number(compraId)) : null;
    const ligada = compra?.lancamentoId ? await r.lancamento(compra.lancamentoId) : null;
    return { meios, categorias, existente, ultimoMeio: Number(ultimoMeio) || null, entradas, recebidas, cobranca, compra, ligada, pessoas, donos, donoGravado, contas, usos, aPagar: conta && mes ? { conta, mes } : null };
  }, [id, compraId, contaId, mes]);

  return (
    <>
      <Stack.Screen options={{ title: id ? 'Editar lançamento' : 'Novo lançamento' }} />
      {carregado && compraId && !carregado.compra ? <Tela><Texto>{MUDOU_NO_BANCO}</Texto></Tela>
        : carregado ? <Formulario key={foto} id={id ? Number(id) : null} {...carregado} /> : null}
    </>
  );
}

/** `compra` veio do banco, e `ligada` é o lançamento que ela já tem. `aPagar` é a conta fixa que a pessoa disse que já pagou. */
function Formulario({ id, meios, categorias, existente, ultimoMeio, entradas, recebidas, cobranca, compra, ligada, pessoas, donos, donoGravado, contas, usos, aPagar }: {
  id: number | null; meios: Meio[]; categorias: Categoria[]; existente: Lancamento | null; ultimoMeio: number | null;
  entradas: EntradaFixa[]; recebidas: EntradaRecebida[]; cobranca: Cobranca | null; compra: CompraParaLancar | null; ligada: Lancamento | null;
  pessoas: Pessoa[]; donos: { meioId: number; final: string; donoId: number | null }[];
  donoGravado: { final: string | null; escolhido: number } | null;
  contas: ContaGravada[]; usos: Map<number, number>; aPagar: { conta: ContaGravada; mes: Competencia } | null;
}) {
  const repo = useRepositorio();
  const navegacao = useNavigation();
  const aMao = id === null && !compra;
  const avulso = aMao && !aPagar;
  const daCompra = compra && { dados: compra.dados, nota: null, conferir: conferirDaCompra(compra), digitado: {} };
  const [emEdicao, setEmEdicao] = useState<RascunhoDeLancamento>(() => (avulso ? rascunho.ler() : daCompra) ?? {
    dados: existente ?? (aPagar ? pagamentoDe(aPagar) : {
      tipo: 'gasto', descricao: '', valor: 0, data: hoje(),
      meioId: (meios.find((m) => m.id === ultimoMeio) ?? meios[0])?.id ?? 0,
      categoriaId: null, parcelas: 1, ajusteFatura: 0,
    }),
    nota: null, conferir: {}, digitado: {},
  });
  const { dados, nota, conferir } = emEdicao;
  const [mudouOMes, setMudouOMes] = useState(false);
  const [tipoAoAbrir] = useState(dados.tipo);
  // O que a foto ou o banco deixou em dúvida não pode ficar escondido.
  const [detalhes, setDetalhes] = useState(!!(conferir.data || conferir.parcelas));
  const [todas, setTodas] = useState(false);
  /** A entrada do banco é a parte desta pessoa no cartão, e não receita. */
  const [parteDe, setParteDe] = useState<Pessoa | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // A busca pode terminar com o formulário aberto e trazer outro valor.
  const [aoAbrir] = useState(compra);
  // Em outra moeda, a lista não tinha o valor em reais para comparar com o que já foi lançado.
  const semReais = aoAbrir?.motivo === 'moeda' && !aoAbrir.lancamentoId ? aoAbrir : null;
  useEffect(() => { if (avulso) rascunho.guardar(emEdicao); }, [avulso, emEdicao]);
  const jaLancados = useConsulta(async (r) => {
    const { valor, data } = dados;
    if (valor === 0) return null;
    if (semReais) return { valor, data, achados: parecidos({ ...semReais, ...dados, dia: data, motivo: null }, await r.lancamentosLivres(somarDias(data, -3))) };
    const igual = aMao && dados.tipo === 'gasto' ? await r.gastoIgual(dados, nota?.cnpj ?? null) : null;
    // O que já paga outra conta fixa não é o pagamento desta.
    return { valor, data, achados: igual && !(aPagar && igual.contaFixaId) ? [igual] : [] };
  }, [semReais, aMao, aPagar, dados.tipo, dados.valor, dados.data, dados.meioId, dados.parcelas, nota]);
  // Enquanto a consulta não termina, a resposta ainda é do valor anterior.
  const iguais = !ocupado && jaLancados?.valor === dados.valor && jaLancados.data === dados.data ? jaLancados.achados : [];

  /** Quem mexe em um campo já o conferiu. Escolher uma das opções mantém as outras à vista, para poder trocar. */
  const mudar = (parte: Partial<DadosDoLancamento>) => setEmEdicao((e) => ({
    ...e,
    dados: { ...e.dados, ...parte },
    digitado: { ...e.digitado, ...parte },
    conferir: Object.fromEntries(Object.entries(e.conferir).flatMap(([campo, duvida]) => {
      const novo = parte[campo as keyof AConferir];
      if (novo === undefined) return [[campo, duvida]];
      return duvida?.opcoes.some((opcao) => opcao === novo) ? [[campo, { ...duvida, lembrete: true }]] : [];
    })),
  }));
  const meio = meios.find((m) => m.id === dados.meioId);
  const cartao = meio && ehCartao(meio) ? meio : null;
  const convenio = meio && ehConvenio(meio) ? meio : null;
  // Enquanto ninguém escolhe, vale o que está gravado ou o que o final do cartão diz.
  const final = donoGravado ? donoGravado.final : compra ? compra.final : nota?.finalDoCartao;
  const doFinal = donos.find((d) => d.meioId === dados.meioId && d.final === final)?.donoId ?? null;
  // A resposta sobre o final é de cada cartão, e a devolução é de quem comprou só enquanto é devolução.
  const mesmo = (de: { meioId: number; tipo: string } | null) => de?.meioId === dados.meioId && de.tipo === dados.tipo;
  const sugerido = existente && (donoGravado?.escolhido || mesmo(existente)) ? existente.donoId : mesmo(compra) ? compra?.sugerido?.id ?? null : doFinal;
  const donoId = dados.pessoaId !== undefined ? dados.pessoaId : sugerido;
  // Quem já saiu da lista continua podendo aparecer no que era seu, até na devolução que chega depois.
  const jaEra = existente?.donoId ? { id: existente.donoId, nome: existente.donoNome! } : compra?.sugerido;
  const podemSer = jaEra && !pessoas.some((p) => p.id === jaEra.id) ? [...pessoas, jaEra] : pessoas;
  // Receita no cartão ou no convênio é estorno: abate a categoria do que foi devolvido.
  const estorno = dados.tipo === 'receita' && !!meio && cobraDepois(meio);
  const daVez = categorias.filter((c) => (estorno ? c.tipo === 'gasto' || c.nome === 'Estorno' || c.id === (existente ?? aoAbrir?.dados)?.categoriaId : c.tipo === dados.tipo));
  // Quem troca entre gasto e receita pode ter deixado escolhida uma que não é deste tipo.
  const categoria = daVez.find((c) => c.id === dados.categoriaId);
  const { frente, temMais } = categoriasDaFrente(daVez, usos, dados.categoriaId);
  const entrada = aoAbrir && emAberto(aoAbrir) ? aoAbrir : null;
  const comoParte = useConsulta(async (r) => (entrada && parteDe ? { pessoaId: parteDe.id, opcoes: await comoParteDe(r, entrada, parteDe.id) } : null), [entrada, parteDe]);
  // Trocar de meio ou de tipo não apaga o número lido ou escolhido: ele só não vale onde não há parcelas.
  const parcelavel = dados.tipo === 'gasto' && (cartao ?? convenio) !== null;
  const parcelas = parcelavel ? dados.parcelas : 1;
  // Só o que o dono do app paga de uma vez, com o dinheiro dele, se repete como conta fixa.
  const podeSerConta = dados.tipo === 'gasto' && parcelas === 1 && !donoId && !!meio && (ehCartao(meio) || ehConta(meio));
  const daConta = dados.contaFixa === undefined ? existente?.contaFixaId ? { contaId: existente.contaFixaId, mes: existente.contaFixaMes! } : null
    : dados.contaFixa === 'nova' ? null : dados.contaFixa;
  const nomeDaConta = daConta && contas.find((c) => c.id === daConta.contaId)?.descricao;
  const falta = (Object.keys(CAMPOS) as (keyof AConferir)[])
    .filter((c) => conferir[c] && !conferir[c].lembrete && (c !== 'parcelas' || parcelavel)).map((c) => CAMPOS[c]).join(', ');

  const escolherMeio = (meioId: number) => {
    const novo = meios.find((m) => m.id === meioId);
    mudar({ meioId, ajusteFatura: novo?.tipo === meio?.tipo ? dados.ajusteFatura : 0 });
  };

  /**
   * A conta fixa que este gasto parece pagar. Quem liga "Repete todo mês" de novo no mês seguinte criaria a mesma conta duas
   * vezes. Quem abriu um gasto pronto e não mexeu nisso já respondeu antes.
   */
  async function contaParecida(nome: string) {
    const procura = podeSerConta && (dados.contaFixa === 'nova' || (dados.contaFixa === undefined && (avulso || semReais)));
    if (!procura) return null;
    const { descricao, documento } = semReais ?? { descricao: nome, documento: null };
    return contaDoGasto(repo, { descricao, documento, valor: dados.valor, dia: dados.data, noCredito: cartao !== null }, hoje(), dados.contaFixa === 'nova').catch(() => null);
  }

  /** O nome e a categoria da conta saem com ela. O que a pessoa mudou, fica. */
  function naoEhDaConta() {
    const veio = aoAbrir?.dados;
    mudar({
      contaFixa: null,
      ...(veio && dados.descricao === veio.descricao ? { descricao: aoAbrir.semConta.descricao } : {}),
      ...(veio && dados.categoriaId === veio.categoriaId ? { categoriaId: aoAbrir.semConta.categoriaId } : {}),
    });
  }

  async function salvar() {
    setOcupado(true);
    const prontos: DadosDoLancamento = {
      ...dados,
      parcelas,
      categoriaId: categoria?.id ?? null,
      descricao: dados.descricao.trim() || (estorno && categoria?.tipo === 'gasto' ? `Estorno de ${categoria.nome}` : categoria?.nome) || (dados.tipo === 'gasto' ? 'Gasto' : 'Receita'),
      contaFixa: podeSerConta || dados.contaFixa === null ? dados.contaFixa : undefined,
    };
    const parecida = await contaParecida(prontos.descricao);
    const sim = parecida ? await perguntarSeE(parecida) : false;
    if (sim === null) return setOcupado(false);
    if (parecida && sim) {
      prontos.contaFixa = ocorrenciaDe(parecida);
      prontos.categoriaId ??= parecida.conta.categoriaId;
    }
    await sairDepoisDe(async () => {
      await gravar(prontos);
      if (id === null && meio) avisoCurto(cobrado?.lancado ?? `Lançado em ${meio.nome}`);
    });
  }

  async function gravar(prontos: DadosDoLancamento) {
    if (aoAbrir) {
      await repo.lancarCompra(aoAbrir, prontos);
    } else if (id === null) {
      await repo.criarLancamento(prontos, nota);
      if (avulso) rascunho.descartar();
    } else {
      await repo.editarLancamento(id, prontos, mudouOMes);
    }
  }

  /** O que a pessoa pediu para a conta fixa vale para o gasto que já existe. */
  async function ficarComOQueExiste(igual: Lancado | Lancamento) {
    setOcupado(true);
    const descricao = dados.descricao.trim() || igual.descricao;
    const parecida = igual.contaFixaId ? null : await contaParecida(descricao);
    const sim = parecida ? await perguntarSeE(parecida) : false;
    if (sim === null) return setOcupado(false);
    const paga = parecida && sim ? ocorrenciaDe(parecida) : daConta;
    await sairDepoisDe(async () => {
      // Primeiro a que pode não servir, para nada ficar pela metade.
      if (dados.contaFixa === 'nova' && podeSerConta && !paga && !igual.contaFixaId) {
        await repo.criarContaFixa({ ...dados, descricao, categoriaId: categoria?.id ?? null, dia: Number(dados.data.slice(8)) }, { lancamentoId: igual.id, mes: competenciaDoDia(dados.data) });
      }
      if (compra) await repo.ligarCompra(compra.id, igual.id, paga);
      else if (paga) await repo.pagarConta(igual.id, paga);
      if (nota) await repo.completarComNota(igual.id, nota);
      if (avulso) rascunho.descartar();
    });
  }

  async function sairDepoisDe(tarefa: () => Promise<void>) {
    setOcupado(true);
    try {
      await tarefa();
      // Com a busca gravando, salvar demora, e a pessoa pode já ter voltado.
      if (navegacao.isFocused()) router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  async function enviar() {
    try { await enviarLeitura({ ...dados, parcelas }); } catch (e) { avisar('Não deu para enviar', mensagemDe(e)); }
  }

  async function remover() {
    const parcelado = parcelas > 1 ? ` Todas as parcelas saem ${convenio ? 'dos descontos' : 'das faturas'}.` : '';
    if (!(await confirmar('Apagar este lançamento?', `Não dá para desfazer.${parcelado}`, 'Apagar'))) return;
    await sairDepoisDe(() => repo.removerLancamento(id!));
  }

  // Enquanto a cobrança não muda, vale a que está gravada, mesmo que o cartão ou Ajustes tenha mudado depois.
  const cobrancaIgual = !mudouOMes && existente?.parcelas === parcelas
    && (['data', 'meioId', 'ajusteFatura'] as const).every((c) => existente[c] === dados[c]);
  const gravada = cobrancaIgual ? cobranca : null;

  /** As setas partem do dia que a tela mostra, e o ajuste é sempre em relação à regra de agora. */
  function setas(mostrado: Dia, diaCom: (ajuste: number) => Dia, anterior: string, proximo: string) {
    const seta = (nome: string, rotulo: string, ajusteFatura: number | undefined) => (
      <BotaoDeIcone nome={nome} rotulo={rotulo} desativado={ajusteFatura === undefined} aoTocar={() => {
        // O ajuste só vale neste meio: vai junto para a foto não levá-lo a outro.
        mudar({ meioId: dados.meioId, ajusteFatura });
        setMudouOMes(true);
      }} />
    );
    return (
      <View style={{ flexDirection: 'row' }}>
        {seta('chevron-back', anterior, [1, 0, -1].find((ajuste) => diaCom(ajuste) < mostrado))}
        {seta('chevron-forward', proximo, [-1, 0, 1].find((ajuste) => diaCom(ajuste) > mostrado))}
      </View>
    );
  }

  /** Quando sai do bolso: `resumo` é o da linha fechada, e `lancado`, o do aviso depois de salvar. */
  type Cobrado = { icone: string; titulo: string; detalhe?: string; direita?: ReactNode; resumo?: string; lancado?: string };

  function noCartao({ ciclo }: Cartao): Cobrado {
    const diaCom = (ajuste: number) => datasDaFatura(faturaDaCompra(dados.data, ciclo, ajuste), ciclo).vencimento;
    const vencimento = gravada ? datasDaFatura(gravada.mes, ciclo).vencimento : diaCom(dados.ajusteFatura);
    const qual = `${parcelas > 1 ? 'primeira fatura' : 'fatura'} vence ${diaCurto(vencimento)}`;
    const ajustada = dados.ajusteFatura !== 0;
    return {
      icone: 'receipt-outline', titulo: `${qual[0]!.toUpperCase()}${qual.slice(1)}`, detalhe: ajustada ? 'Ajustada por você' : undefined,
      direita: setas(vencimento, diaCom, 'Fatura anterior', 'Próxima fatura'), resumo: `${qual}${ajustada ? ', ajustada por você' : ''}`,
      lancado: parcelas > 1 ? `Lançado. A primeira fatura vence ${diaCurto(vencimento)}` : `${estorno ? 'Estorno lançado' : 'Lançado'} na fatura de ${diaCurto(vencimento)}`,
    };
  }

  function noConvenio({ desconto: { doMeuSalario, entradaId, diaFechamento } }: Convenio): Cobrado {
    const icone = 'briefcase-outline';
    const jaCaiu = 'Esse já caiu: o valor recebido não muda';
    const primeira = parcelas > 1;
    const doSalario = (dia: Dia, caiu = false) => [primeira && 'a primeira', caiu ? 'no' : dados.tipo === 'gasto' ? 'sai do' : 'volta no', `salário de ${diaCurto(dia)}${caiu ? ', que já caiu' : ''}`].filter(Boolean).join(' ');
    const salarioDe = (dia: Dia) => `${primeira ? 'Primeira no salário' : 'Salário'} de ${diaCurto(dia)}`;
    if (gravada?.descontadaEm) {
      return { icone, titulo: salarioDe(gravada.descontadaEm), detalhe: jaCaiu, resumo: doSalario(gravada.descontadaEm, true) };
    }
    if (!gravada && !doMeuSalario) {
      return { icone, titulo: 'Descontado de outra pessoa', detalhe: 'Fica no histórico e não mexe na sua sobra', resumo: 'descontado de outra pessoa' };
    }
    const doConvenio = entradas.find((e) => e.id === entradaId);
    const salario = gravada ? entradas.find((e) => e.id === gravada.entradaId) : doConvenio;
    if (!salario) return { icone, titulo: 'Falta dizer de qual salário sai', detalhe: 'Toque para escolher. Até lá, fica só no histórico.' };
    const mesCom = (pagador: EntradaFixa, ajuste: number) =>
      mesDoDesconto(dados.data, pagador, diaFechamento, ajuste, recebidas.filter((r) => r.entradaId === pagador.id));
    const mes = gravada?.mes ?? mesCom(salario, dados.ajusteFatura);
    const dia = diaDoPagamento(mes, salario);
    const ajustado = dados.ajusteFatura !== 0;
    const caiu = recebidas.some((r) => r.entradaId === salario.id && r.mes === mes);
    return {
      icone, titulo: salarioDe(dia), resumo: `${doSalario(dia, caiu)}${ajustado ? ', ajustado por você' : ''}`,
      detalhe: caiu ? jaCaiu : ajustado ? 'Ajustado por você' : undefined,
      direita: doConvenio && setas(dia, (ajuste) => diaDoPagamento(mesCom(doConvenio, ajuste), doConvenio), 'Salário anterior', 'Próximo salário'),
    };
  }

  const cobrado = cartao ? noCartao(cartao) : convenio ? noConvenio(convenio) : null;

  const repete = podeSerConta && dados.contaFixa === 'nova';
  const foraDoSaldo = meio?.tipo === 'vale' && dados.data < meio.criadoEm && 'antes do cadastro: não muda o saldo';
  // No crédito, o estorno é raro e fica nos detalhes. Na conta, é daqui que se anota o que entrou.
  const tipoAVista = !meio || !cobraDepois(meio) || tipoAoAbrir === 'receita';
  const escolhaDoTipo = (
    <Escolha valor={dados.tipo} aoEscolher={(tipo) => mudar({ tipo })}
      opcoes={[{ valor: 'gasto', rotulo: 'Gasto' }, { valor: 'receita', rotulo: cartao || convenio ? 'Estorno' : meio?.tipo === 'vale' ? 'Recarga' : 'Receita' }]} />
  );

  if (meios.length === 0) {
    return (
      <Tela>
        <Texto>Adicione antes o cartão ou a conta com que você paga.</Texto>
        <Botao titulo="Adicionar" aoTocar={() => router.replace('/meio/editar')} />
      </Tela>
    );
  }

  const deQuem = entrada && pessoas.length > 0 ? (
    <Secao titulo="É a parte de alguém no cartão?">
      <Escolha valor={parteDe?.id ?? 0} aoEscolher={(pessoaId) => setParteDe(pessoas.find((p) => p.id === pessoaId) ?? null)}
        opcoes={[{ valor: 0, rotulo: 'Não' }, ...pessoas.map((p) => ({ valor: p.id, rotulo: p.nome }))]} />
    </Secao>
  ) : null;

  // O que é de outra pessoa não vira lançamento: nome, dia e categoria não servem para nada.
  if (entrada && parteDe) {
    // Ao trocar de pessoa, a consulta ainda responde pela anterior.
    const opcoes = comoParte?.pessoaId === parteDe.id ? comoParte.opcoes : [];
    const [unica, ...outras] = opcoes;
    const guardar = (c: Candidato) => void sairDepoisDe(() => aceitar(repo, entrada, c));
    return (
      <Tela rodape={outras.length > 0 ? undefined : <Botao titulo="Salvar" ocupado={ocupado} desativado={!unica} aoTocar={() => guardar(unica!)} />}>
        <Texto tipo="nota" cor="suave">{`No banco: “${entrada.descricao}”, em ${diaCurto(entrada.dia)}.`}</Texto>
        <Dinheiro tipo="destaque" valor={entrada.valor} adjustsFontSizeToFit numberOfLines={1} style={{ textAlign: 'center' }} />
        {deQuem}
        {outras.length > 0 ? <Cartela><Candidatos candidatos={opcoes} ocupado={ocupado} aoAceitar={guardar} /></Cartela>
          : unica?.tipo === 'parte' ? <Texto cor="suave">{`${unica.detalhe}. Não conta como receita.`}</Texto> : null}
      </Tela>
    );
  }

  return (
    <Tela rodape={<Botao aoTocar={() => void salvar()} ocupado={ocupado} desativado={dados.valor === 0 || !meio}
      titulo={dados.valor === 0 ? 'Falta o valor' : !meio ? 'Falta o cartão ou a conta' : id === null ? `Salvar em ${meio.nome}` : 'Salvar'} />}>
      {avulso ? (
        <Stack.Screen options={{
          headerRight: () => (
            <BotaoDeIcone nome="camera-outline" rotulo={nota ? 'Fotografar de novo' : 'Fotografar a nota'}
              aoTocar={() => router.navigate({ pathname: '/nota', params: { doLancamento: '1' } })} />
          ),
        }} />
      ) : null}
      {nota ? (
        <Texto tipo="nota" cor={falta ? 'alerta' : 'suave'}>
          {falta ? `Lido da foto. Falta conferir: ${falta}.` : 'Lido da foto. Confira com o papel.'}
        </Texto>
      ) : null}
      {compra ? (
        <Texto tipo="nota" cor={falta ? 'alerta' : 'suave'}>
          {`No banco: “${compra.descricao}”.${falta ? ` Falta conferir: ${falta}.` : ''}${ligada
            ? ` Já ${compra.tipo === 'gasto' ? 'está ligada' : 'está ligado'} a ${ligada.descricao}, ${formatarReais(ligada.valor)} em ${diaCurto(ligada.data)}. Salvar aqui cria outro lançamento.` : ''}`}
        </Texto>
      ) : null}
      <View style={{ gap: espaco.p }}>
        <CampoDeValor valor={dados.valor} aoMudar={(valor) => mudar({ valor })}
          jaAberto={id === null && dados.valor === 0 && !conferir.valor?.opcoes.length} />
        <AvisoDeDuvida de={conferir.valor} atual={dados.valor} mostrar={formatarReais} aoEscolher={(valor) => mudar({ valor })} />
      </View>

      {entrada && entrada.candidatos.length > 0 ? (
        <Cartela>
          <Candidatos candidatos={entrada.candidatos} ocupado={ocupado} aoAceitar={(c) => void sairDepoisDe(() => aceitar(repo, entrada, c))} />
        </Cartela>
      ) : null}
      {deQuem}
      {aoAbrir && !daConta && podeSerConta && dados.valor > 0 && aoAbrir.contas.length > 0 ? (
        <Cartela>
          <ContasQuePaga contas={aoAbrir.contas} ocupado={ocupado} aoPagar={(c) => void sairDepoisDe(() => repo.lancarCompra(aoAbrir, comoPagamentoDe({ ...dados, parcelas, categoriaId: categoria?.id ?? null }, c)))} />
        </Cartela>
      ) : null}

      {iguais.map((igual) => (
        <Cartela key={igual.id}>
          <Linha icone="copy-outline" titulo={`Já existe um lançamento ${igual.valor === dados.valor ? 'igual' : 'parecido'}`}
            detalhe={`${igual.descricao}, ${formatarReais(igual.valor)} em ${meios.find((m) => m.id === igual.meioId)?.nome ?? 'outro cartão'}, ${
              igual.data === dados.data ? 'no mesmo dia' : `em ${diaCurto(igual.data)}${aMao ? ', vindo do banco' : ''}`}.`} />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Botao titulo="É o mesmo, não salvar" tipo="vazado" aoTocar={() => void ficarComOQueExiste(igual)} />
          </View>
        </Cartela>
      ))}

      <Secao titulo={estorno ? 'Categoria da compra devolvida' : undefined}>
        <Escolha valor={dados.categoriaId} aoEscolher={(c) => mudar({ categoriaId: c === dados.categoriaId ? null : c })}
          opcoes={(todas ? daVez : frente).map((c) => ({ valor: c.id, rotulo: c.nome, icone: c.icone }))} aoAbrir={temMais && !todas ? () => setTodas(true) : undefined} />
      </Secao>

      <View style={{ gap: espaco.p }}>
        <Campo semRotulo rotulo="Descrição" placeholder="Onde ou o quê (opcional)" value={dados.descricao} maxLength={80}
          onChangeText={(descricao) => mudar({ descricao })} />
        <AvisoDeDuvida de={conferir.descricao} atual={dados.descricao} aoEscolher={(descricao) => mudar({ descricao })} />
      </View>

      <Secao titulo={dados.tipo === 'gasto' ? 'Pago com' : 'Recebido em'}>
        <Escolha valor={dados.meioId} aoEscolher={escolherMeio} opcoes={meios.map((m) => ({ valor: m.id, rotulo: m.nome }))} />
        <AvisoDeDuvida de={conferir.meioId ?? (meio ? undefined : { texto: 'Escolha com o que lançar.', opcoes: [] })} atual={dados.meioId} />
        {tipoAVista ? escolhaDoTipo : null}
      </Secao>

      {cartao && podemSer.length > 0 ? (
        <Secao titulo="De quem é">
          <EscolhaDeDono pessoas={podemSer} valor={donoId} aoEscolher={(pessoaId) => mudar({ pessoaId })} />
          {donoId ? <Texto tipo="nota" cor="suave">Fica na fatura, mas não entra nos seus gastos.</Texto> : null}
        </Secao>
      ) : null}

      <Cartela>
        <Linha icone="calendar-outline" titulo={quandoFoi(dados.data, parcelavel ? parcelas : null, dados.valor, hoje())} linhasDoTitulo={3} aberta={detalhes} aoTocar={() => setDetalhes(!detalhes)}
          detalhe={juntarDetalhes([foraDoSaldo, !tipoAVista && estorno && 'estorno', cobrado?.resumo, repete && 'repete todo mês'])} />
        {detalhes ? (
          <View style={{ gap: espaco.p, paddingBottom: espaco.p }}>
            <Texto tipo="nota" cor="suave">{dados.tipo === 'receita' && !cartao && !convenio ? 'Dia em que caiu' : 'Dia da compra'}</Texto>
            <EscolhaDoDia dia={dados.data} aoEscolher={(data) => mudar({ data })} />
            <AvisoDeDuvida de={conferir.data} atual={dados.data} mostrar={(data) => diaPorExtenso(data)} aoEscolher={(data) => mudar({ data })} />
            {parcelavel ? (
              <>
                <Linha icone="layers-outline" titulo={parcelas === 1 ? 'À vista' : `Em ${parcelas}x`}
                  detalhe={parcelas > 1 ? `${formatarReais(dividirEmParcelas(dados.valor, parcelas).at(-1)!)} por mês` : undefined}
                  direita={
                    <View style={{ flexDirection: 'row' }}>
                      <BotaoDeIcone nome="remove" rotulo="Menos parcelas" aoTocar={() => mudar({ parcelas: Math.max(1, parcelas - 1) })} />
                      <BotaoDeIcone nome="add" rotulo="Mais parcelas" aoTocar={() => mudar({ parcelas: Math.min(MAXIMO_DE_PARCELAS, parcelas + 1) })} />
                    </View>
                  } />
                <Escolha valor={parcelas} aoEscolher={(n) => mudar({ parcelas: n })} opcoes={PARCELAS_COMUNS.map((n) => ({ valor: n, rotulo: n === 1 ? 'À vista' : `${n}x` }))} />
                <AvisoDeDuvida de={conferir.parcelas} atual={parcelas} mostrar={(n) => (n === 1 ? 'À vista' : `${n}x`)} aoEscolher={(n) => mudar({ parcelas: n })} />
              </>
            ) : null}
            {cobrado?.resumo ? <Linha {...cobrado} linhasDoTitulo={2} /> : null}
            {podeSerConta && !nomeDaConta ? (
              <Linha icone="repeat-outline" titulo="Repete todo mês" detalhe={repete ? `Conta fixa, todo dia ${Number(dados.data.slice(8))}` : 'Vira conta fixa'}
                direita={<Interruptor rotulo="Repete todo mês" ligado={repete} aoMudar={(sim) => mudar({ contaFixa: sim ? 'nova' : existente?.contaFixaId ? null : undefined })} />} />
            ) : null}
            {tipoAVista ? null : escolhaDoTipo}
          </View>
        ) : null}
        {cobrado && !cobrado.resumo ? <Linha {...cobrado} linhasDoTitulo={2} alerta direita={<Icone nome="chevron-forward" />} aoTocar={() => router.navigate('/convenio')} /> : null}
        {podeSerConta && daConta && nomeDaConta ? (
          <Linha icone="repeat-outline" titulo={nomeDaOcorrencia(nomeDaConta, daConta.mes)} detalhe="Conta fixa"
            direita={<Botao titulo="Não é" tipo="vazado" aoTocar={naoEhDaConta} />} />
        ) : null}
      </Cartela>

      {id !== null ? <Botao titulo="Apagar lançamento" tipo="perigo" aoTocar={remover} desativado={ocupado} /> : null}
      {compra?.situacao === 'nova' ? <Botao titulo="Deixar de fora" tipo="vazado" aoTocar={() => void sairDepoisDe(() => repo.deixarDeFora(compra.id))} desativado={ocupado} /> : null}

      {nota && VERSAO_DE_TESTE ? (
        <Secao titulo="A leitura saiu errada?">
          <Texto tipo="nota" cor="suave">Corrija acima e envie. Vai o texto do papel, sem a foto, o CPF, a chave e o final do cartão. Nomes podem aparecer.</Texto>
          <Botao titulo="Enviar esta leitura" tipo="vazado" aoTocar={() => void enviar()} />
        </Secao>
      ) : null}
    </Tela>
  );
}

const PARCELAS_COMUNS = [1, 2, 3, 6, 10, 12];

/** Os três meses encerrados: durante o mês, as categorias da frente ficam no mesmo lugar. */
function usosDeAntes(repo: Repositorio): Promise<Map<number, number>> {
  const mes = competenciaDoDia(hoje());
  return repo.usoDasCategorias(`${somarMeses(mes, -3)}-01`, `${mes}-01`);
}

function EscolhaDoDia({ dia, aoEscolher }: { dia: Dia; aoEscolher: (dia: Dia) => void }) {
  const [agora, ontem] = [hoje(), somarDias(hoje(), -1)];
  const outro = dia !== agora && dia !== ontem;
  return (
    <Escolha valor={outro ? 'outro' : dia} aoEscolher={(d) => (d === 'outro' ? escolherDia(dia, aoEscolher) : aoEscolher(d))}
      opcoes={[{ valor: agora, rotulo: 'Hoje' }, { valor: ontem, rotulo: 'Ontem' }, { valor: 'outro', rotulo: outro ? diaPorExtenso(dia) : 'Outro dia', icone: 'calendar-outline' }]} />
  );
}

/** O dia é o do vencimento, ou o de hoje para quem pagou antes. */
function pagamentoDe({ conta, mes }: { conta: ContaGravada; mes: Competencia }): DadosDoLancamento {
  const [vence, agora] = [diaNoMes(mes, conta.dia), hoje()];
  return {
    tipo: 'gasto', descricao: conta.descricao, valor: conta.valor, data: vence < agora ? vence : agora, meioId: conta.meioId, categoriaId: conta.categoriaId,
    parcelas: 1, ajusteFatura: 0, contaFixa: ocorrenciaDe({ conta, mes }),
  };
}

/** O que a foto não deixou claro, ao lado do campo, com o que o papel oferece de opção. */
function AvisoDeDuvida<T extends string | number>({ de, atual, mostrar = String, aoEscolher }: {
  de?: Duvida<T>; atual: T; mostrar?: (opcao: T) => string; aoEscolher?: (opcao: T) => void;
}) {
  if (!de) return null;
  return (
    <View style={{ gap: espaco.p, paddingBottom: espaco.p }}>
      <Texto tipo="nota" cor={de.lembrete ? 'suave' : 'alerta'}>{de.texto}</Texto>
      {aoEscolher && de.opcoes.length > 0
        ? <Escolha valor={atual} aoEscolher={aoEscolher} opcoes={de.opcoes.map((valor) => ({ valor, rotulo: mostrar(valor) }))} /> : null}
    </View>
  );
}
