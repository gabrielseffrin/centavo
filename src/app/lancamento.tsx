import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { rascunho } from '@/dados/rascunho';
import {
  cobraDepois, ehCartao, ehConvenio, type Cartao, type Categoria, type Cobranca, type Convenio, type DadosDoLancamento, type EntradaFixa,
  type EntradaRecebida, type Meio,
} from '@/dados/repositorio';
import { diaCurto, diaPorExtenso, hoje, type Dia } from '@/dominio/datas';
import { dividirEmParcelas, formatarReais } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra } from '@/dominio/fatura';
import { diaDoPagamento, mesDoDesconto } from '@/dominio/periodo';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Campo, CampoDeValor, Cartela, Escolha, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { escolherDia } from '@/ui/escolherDia';

const MAXIMO_DE_PARCELAS = 48;

export default function TelaDeLancamento() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const carregado = useConsulta(async (r) => {
    const [ativos, categorias, existente, ultimoMeio, entradas, recebidas, cobranca] = await Promise.all([
      r.meios(), r.categorias(), id ? r.lancamento(Number(id)) : null, r.preferencia('ultimo-meio'),
      r.entradasFixas(), r.entradasRecebidas(), id ? r.cobrancaGravada(Number(id)) : null,
    ]);
    // Uma compra continua podendo ser corrigida depois que o cartão ou o convênio dela saiu da lista.
    const arquivado = existente && !ativos.some((m) => m.id === existente.meioId) ? await r.meio(existente.meioId) : null;
    const meios = arquivado ? [...ativos, arquivado] : ativos;
    return { meios, categorias, existente, ultimoMeio: Number(ultimoMeio) || null, entradas, recebidas, cobranca };
  }, [id]);

  return (
    <>
      <Stack.Screen options={{ title: id ? 'Editar lançamento' : 'Novo lançamento' }} />
      {carregado ? <Formulario id={id ? Number(id) : null} {...carregado} /> : null}
    </>
  );
}

function Formulario({ id, meios, categorias, existente, ultimoMeio, entradas, recebidas, cobranca }: {
  id: number | null; meios: Meio[]; categorias: Categoria[]; existente: DadosDoLancamento | null; ultimoMeio: number | null;
  entradas: EntradaFixa[]; recebidas: EntradaRecebida[]; cobranca: Cobranca | null;
}) {
  const repo = useRepositorio();
  const [dados, setDados] = useState<DadosDoLancamento>(() => existente ?? (id === null ? rascunho.ler() : null) ?? {
    tipo: 'gasto', descricao: '', valor: 0, data: hoje(),
    meioId: (meios.find((m) => m.id === ultimoMeio) ?? meios[0])?.id ?? 0,
    categoriaId: null, parcelas: 1, ajusteFatura: 0,
  });
  const [mudouOMes, setMudouOMes] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (id === null) rascunho.guardar(dados); }, [id, dados]);

  const mudar = (parte: Partial<DadosDoLancamento>) => setDados((d) => ({ ...d, ...parte }));
  const meio = meios.find((m) => m.id === dados.meioId);
  const cartao = meio && ehCartao(meio) ? meio : null;
  const convenio = meio && ehConvenio(meio) ? meio : null;
  const daVez = categorias.filter((c) => c.tipo === dados.tipo);

  const escolherMeio = (meioId: number) => {
    const novo = meios.find((m) => m.id === meioId);
    mudar({
      meioId,
      parcelas: novo && cobraDepois(novo) ? dados.parcelas : 1,
      ajusteFatura: novo?.tipo === meio?.tipo ? dados.ajusteFatura : 0,
    });
  };

  async function salvar() {
    setOcupado(true);
    try {
      const categoria = daVez.find((c) => c.id === dados.categoriaId);
      const prontos: DadosDoLancamento = {
        ...dados,
        categoriaId: categoria?.id ?? null,
        descricao: dados.descricao.trim() || categoria?.nome || (dados.tipo === 'gasto' ? 'Gasto' : 'Receita'),
      };
      if (id === null) {
        await repo.criarLancamento(prontos);
        rascunho.descartar();
      } else {
        await repo.editarLancamento(id, prontos, mudouOMes);
      }
      router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  async function remover() {
    const parcelado = dados.parcelas > 1 ? ` Todas as parcelas saem ${convenio ? 'dos descontos' : 'das faturas'}.` : '';
    if (!(await confirmar('Apagar este lançamento?', `Não dá para desfazer.${parcelado}`, 'Apagar'))) return;
    await repo.removerLancamento(id!);
    router.back();
  }

  // Enquanto a cobrança não muda, vale a que está gravada, mesmo que o cartão ou Ajustes tenha mudado depois.
  const cobrancaIgual = !mudouOMes && (['data', 'meioId', 'parcelas', 'ajusteFatura'] as const).every((c) => existente?.[c] === dados[c]);
  const gravada = cobrancaIgual ? cobranca : null;

  /** As setas partem do dia que a tela mostra, e o ajuste é sempre em relação à regra de agora. */
  function setas(mostrado: Dia, diaCom: (ajuste: number) => Dia, anterior: string, proximo: string) {
    const seta = (nome: string, rotulo: string, ajusteFatura: number | undefined) => (
      <BotaoDeIcone nome={nome} rotulo={rotulo} desativado={ajusteFatura === undefined} aoTocar={() => {
        mudar({ ajusteFatura });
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

  function linhaDoCartao({ ciclo }: Cartao) {
    const diaCom = (ajuste: number) => datasDaFatura(faturaDaCompra(dados.data, ciclo, ajuste), ciclo).vencimento;
    const vencimento = gravada ? datasDaFatura(gravada.mes, ciclo).vencimento : diaCom(dados.ajusteFatura);
    return (
      <Linha icone="receipt-outline" titulo={`Fatura vence ${diaCurto(vencimento)}`}
        detalhe={dados.ajusteFatura === 0 ? 'Mude se o banco pôs em outra' : 'Ajustada por você'}
        direita={setas(vencimento, diaCom, 'Fatura anterior', 'Próxima fatura')} />
    );
  }

  function linhaDoConvenio({ desconto: { doMeuSalario, entradaId, diaFechamento } }: Convenio) {
    const jaCaiu = 'Esse já caiu: o valor recebido não muda';
    if (gravada?.descontadaEm) {
      return <Linha icone="briefcase-outline" titulo={`Salário de ${diaCurto(gravada.descontadaEm)}`} detalhe={jaCaiu} />;
    }
    if (!gravada && !doMeuSalario) {
      return <Linha icone="briefcase-outline" titulo="Descontado de outra pessoa" detalhe="Fica no histórico e não mexe na sua sobra" />;
    }
    const doConvenio = entradas.find((e) => e.id === entradaId);
    const salario = gravada ? entradas.find((e) => e.id === gravada.entradaId) : doConvenio;
    if (!salario) {
      return <Linha icone="briefcase-outline" titulo="Falta dizer de qual salário sai" detalhe="Escolha em Ajustes, Convênio. Até lá, fica só no histórico." />;
    }
    const mesCom = (pagador: EntradaFixa, ajuste: number) =>
      mesDoDesconto(dados.data, pagador, diaFechamento, ajuste, recebidas.filter((r) => r.entradaId === pagador.id));
    const mes = gravada?.mes ?? mesCom(salario, dados.ajusteFatura);
    const dia = diaDoPagamento(mes, salario);
    const detalhe = dados.ajusteFatura !== 0 ? 'Ajustado por você'
      : `Mude se a empresa ${dados.tipo === 'gasto' ? 'descontar' : 'devolver'} em outro`;
    return (
      <Linha icone="briefcase-outline" titulo={`Salário de ${diaCurto(dia)}`}
        detalhe={recebidas.some((r) => r.entradaId === salario.id && r.mes === mes) ? jaCaiu : detalhe}
        direita={doConvenio && setas(dia, (ajuste) => diaDoPagamento(mesCom(doConvenio, ajuste), doConvenio), 'Salário anterior', 'Próximo salário')} />
    );
  }

  if (meios.length === 0) {
    return (
      <Tela>
        <Texto>Antes de lançar, cadastre o cartão ou a conta que você usa para pagar.</Texto>
        <Botao titulo="Cadastrar" aoTocar={() => router.replace('/meio/editar')} />
      </Tela>
    );
  }

  return (
    <Tela rodape={<Botao titulo="Salvar" aoTocar={salvar} ocupado={ocupado} desativado={dados.valor === 0 || !meio} />}>
      <Escolha valor={dados.tipo} aoEscolher={(tipo) => mudar({ tipo, categoriaId: null, parcelas: 1 })}
        opcoes={[{ valor: 'gasto', rotulo: 'Gasto' }, { valor: 'receita', rotulo: cartao || convenio ? 'Estorno' : meio?.tipo === 'vale' ? 'Recarga' : 'Receita' }]} />

      <CampoDeValor valor={dados.valor} aoMudar={(valor) => mudar({ valor })} jaAberto={id === null && dados.valor === 0} />

      <Campo rotulo="Descrição" placeholder="Onde ou o quê" value={dados.descricao} maxLength={80}
        onChangeText={(descricao) => mudar({ descricao })} />

      <Secao titulo={dados.tipo === 'gasto' ? 'Pago com' : 'Recebido em'}>
        <Escolha valor={dados.meioId} aoEscolher={escolherMeio} opcoes={meios.map((m) => ({ valor: m.id, rotulo: m.nome }))} />
      </Secao>

      <Cartela>
        <Linha icone="calendar-outline" titulo={diaPorExtenso(dados.data)}
          detalhe={meio?.tipo === 'vale' && dados.data < meio.criadoEm ? 'Antes do cadastro: não muda o saldo' : 'Data da compra'}
          aoTocar={() => escolherDia(dados.data, (data) => mudar({ data }))} />
        {(cartao || convenio) && dados.tipo === 'gasto' ? (
          <Linha icone="layers-outline" titulo={dados.parcelas === 1 ? 'À vista' : `Em ${dados.parcelas}x`}
            detalhe={dados.parcelas > 1 ? `${formatarReais(dividirEmParcelas(dados.valor, dados.parcelas).at(-1)!)} por mês` : 'Parcelas'}
            direita={
              <View style={{ flexDirection: 'row' }}>
                <BotaoDeIcone nome="remove" rotulo="Menos parcelas" aoTocar={() => mudar({ parcelas: Math.max(1, dados.parcelas - 1) })} />
                <BotaoDeIcone nome="add" rotulo="Mais parcelas" aoTocar={() => mudar({ parcelas: Math.min(MAXIMO_DE_PARCELAS, dados.parcelas + 1) })} />
              </View>
            } />
        ) : null}
        {cartao ? linhaDoCartao(cartao) : null}
        {convenio ? linhaDoConvenio(convenio) : null}
      </Cartela>

      <Secao titulo="Categoria">
        <Escolha valor={dados.categoriaId} aoEscolher={(c) => mudar({ categoriaId: c === dados.categoriaId ? null : c })}
          opcoes={daVez.map((c) => ({ valor: c.id, rotulo: c.nome, icone: c.icone }))} />
      </Secao>

      {id !== null ? <Botao titulo="Apagar lançamento" tipo="perigo" aoTocar={remover} /> : null}
    </Tela>
  );
}
