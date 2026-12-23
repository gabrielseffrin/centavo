import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { rascunho } from '@/dados/rascunho';
import { ehCartao, type Categoria, type DadosDoLancamento, type Meio } from '@/dados/repositorio';
import { diaCurto, diaPorExtenso, hoje } from '@/dominio/datas';
import { dividirEmParcelas, formatarReais } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra } from '@/dominio/fatura';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Campo, CampoDeValor, Cartela, Escolha, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { escolherDia } from '@/ui/escolherDia';

const MAXIMO_DE_PARCELAS = 48;

export default function TelaDeLancamento() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const carregado = useConsulta(async (r) => {
    const [meios, categorias, existente, ultimoMeio] = await Promise.all([
      r.meios(), r.categorias(), id ? r.lancamento(Number(id)) : null, r.preferencia('ultimo-meio'),
    ]);
    return { meios, categorias, existente, ultimoMeio: Number(ultimoMeio) || null };
  }, [id]);

  return (
    <>
      <Stack.Screen options={{ title: id ? 'Editar lançamento' : 'Novo lançamento' }} />
      {carregado ? <Formulario id={id ? Number(id) : null} {...carregado} /> : null}
    </>
  );
}

function Formulario({ id, meios, categorias, existente, ultimoMeio }: {
  id: number | null; meios: Meio[]; categorias: Categoria[]; existente: DadosDoLancamento | null; ultimoMeio: number | null;
}) {
  const repo = useRepositorio();
  const [dados, setDados] = useState<DadosDoLancamento>(() => existente ?? (id === null ? rascunho.ler() : null) ?? {
    tipo: 'gasto', descricao: '', valor: 0, data: hoje(),
    meioId: (meios.find((m) => m.id === ultimoMeio) ?? meios[0])?.id ?? 0,
    categoriaId: null, parcelas: 1, ajusteFatura: 0,
  });
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (id === null) rascunho.guardar(dados); }, [id, dados]);

  const mudar = (parte: Partial<DadosDoLancamento>) => setDados((d) => ({ ...d, ...parte }));
  const meio = meios.find((m) => m.id === dados.meioId);
  const cartao = meio && ehCartao(meio) ? meio : null;
  const daVez = categorias.filter((c) => c.tipo === dados.tipo);

  const escolherMeio = (meioId: number) => {
    const novo = meios.find((m) => m.id === meioId);
    mudar(novo && ehCartao(novo) ? { meioId } : { meioId, parcelas: 1, ajusteFatura: 0 });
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
        await repo.editarLancamento(id, prontos);
      }
      router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  async function remover() {
    const parcelado = dados.parcelas > 1 ? ' Todas as parcelas saem das faturas.' : '';
    if (!(await confirmar('Apagar este lançamento?', `Não dá para desfazer.${parcelado}`, 'Apagar'))) return;
    await repo.removerLancamento(id!);
    router.back();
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
        opcoes={[{ valor: 'gasto', rotulo: 'Gasto' }, { valor: 'receita', rotulo: cartao ? 'Estorno' : 'Receita' }]} />

      <CampoDeValor valor={dados.valor} aoMudar={(valor) => mudar({ valor })} jaAberto={id === null && dados.valor === 0} />

      <Campo rotulo="Descrição" placeholder="Onde ou o quê" value={dados.descricao} maxLength={80}
        onChangeText={(descricao) => mudar({ descricao })} />

      <Secao titulo={dados.tipo === 'gasto' ? 'Pago com' : 'Recebido em'}>
        <Escolha valor={dados.meioId} aoEscolher={escolherMeio} opcoes={meios.map((m) => ({ valor: m.id, rotulo: m.nome }))} />
      </Secao>

      <Cartela>
        <Linha icone="calendar-outline" titulo={diaPorExtenso(dados.data)} detalhe="Data da compra" aoTocar={() => escolherDia(dados.data, (data) => mudar({ data }))} />
        {cartao && dados.tipo === 'gasto' ? (
          <Linha icone="layers-outline" titulo={dados.parcelas === 1 ? 'À vista' : `Em ${dados.parcelas}x`}
            detalhe={dados.parcelas > 1 ? `${formatarReais(dividirEmParcelas(dados.valor, dados.parcelas).at(-1)!)} por mês` : 'Parcelas'}
            direita={
              <View style={{ flexDirection: 'row' }}>
                <BotaoDeIcone nome="remove" rotulo="Menos parcelas" aoTocar={() => mudar({ parcelas: Math.max(1, dados.parcelas - 1) })} />
                <BotaoDeIcone nome="add" rotulo="Mais parcelas" aoTocar={() => mudar({ parcelas: Math.min(MAXIMO_DE_PARCELAS, dados.parcelas + 1) })} />
              </View>
            } />
        ) : null}
        {cartao ? (
          <Linha icone="receipt-outline"
            titulo={`Fatura que vence ${diaCurto(datasDaFatura(faturaDaCompra(dados.data, cartao.ciclo, dados.ajusteFatura), cartao.ciclo).vencimento)}`}
            detalhe={dados.ajusteFatura === 0 ? 'Mude se o banco pôs em outra' : 'Ajustada por você'}
            direita={
              <View style={{ flexDirection: 'row' }}>
                <BotaoDeIcone nome="chevron-back" rotulo="Fatura anterior" aoTocar={() => mudar({ ajusteFatura: Math.max(-1, dados.ajusteFatura - 1) })} />
                <BotaoDeIcone nome="chevron-forward" rotulo="Próxima fatura" aoTocar={() => mudar({ ajusteFatura: Math.min(1, dados.ajusteFatura + 1) })} />
              </View>
            } />
        ) : null}
      </Cartela>

      <Secao titulo="Categoria">
        <Escolha valor={dados.categoriaId} aoEscolher={(c) => mudar({ categoriaId: c === dados.categoriaId ? null : c })}
          opcoes={daVez.map((c) => ({ valor: c.id, rotulo: c.nome, icone: c.icone }))} />
      </Secao>

      {id !== null ? <Botao titulo="Apagar lançamento" tipo="perigo" aoTocar={remover} /> : null}
    </Tela>
  );
}
