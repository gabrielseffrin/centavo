import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Keyboard, View } from 'react-native';
import { esquecerPessoa } from '@/dados/rascunho';
import type { FinalDoCartao, Pessoa } from '@/dados/repositorio';
import { diaCurto } from '@/dominio/datas';
import { nomeDaLoja } from '@/dominio/comprasDoBanco';
import { buscarCompras, ultimaBusca } from '@/pluggy/busca';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Campo, Cartela, Linha, LinhaDeAdicionar, Secao, Tela, Texto } from '@/ui/basico';
import { EscolhaDeDono } from '@/ui/Dono';
import { espaco } from '@/ui/tema';

export default function QuemUsaOCartao() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const repo = useRepositorio();
  const tela = useConsulta(async (r) => {
    const [pessoas, finais, contas, busca] = await Promise.all([r.pessoas(), r.finaisDoCartao(id), r.contasLigadas(), ultimaBusca(r)]);
    return { pessoas, finais, conta: contas.find((c) => c.meioId === id), problema: busca.problemas[0] };
  }, [id]);
  // Os finais só chegam com a leitura das compras, que pode não ter terminado.
  const [falha, setFalha] = useState<string | null>(null);
  useEffect(() => {
    let montado = true;
    buscarCompras(repo).catch((e: unknown) => { if (montado) setFalha(mensagemDe(e)); });
    return () => { montado = false; };
  }, [repo]);
  if (!tela) return null;

  const { pessoas, finais, conta } = tela;
  const problema = falha ?? tela.problema;
  const semResposta = finais.filter((f) => f.donoId === undefined);

  /** Antes de dar para separar, o jeito de não contar a compra de outra pessoa era deixá-la de fora, e a fatura ficava menor. */
  async function responder(final: string, donoId: number | null) {
    try {
      await repo.responderFinais(id, [final], donoId);
      const fora = donoId === null ? [] : await repo.foraDoFinal(id, final);
      if (fora.length === 0) return;
      const [quantas, estao] = fora.length === 1 ? ['1 compra', 'está'] : [`${fora.length} compras`, 'estão'];
      if (await confirmar(`${quantas} do final ${final} ${estao} fora da fatura`,
        'Você deixou de fora ou apagou. Traga de volta para conferir e lançar.', 'Trazer')) {
        await repo.trazerDeVolta(fora.map((c) => c.id));
        router.push('/banco');
      }
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
    }
  }

  const quem = <Pessoas key="quem" pessoas={pessoas} />;
  const deQuemSao = (
    <Secao key="finais" titulo="De quem é cada final">
      {finais.length === 0 ? (
        <Texto tipo="nota" cor={problema && conta ? 'alerta' : 'suave'}>
          {!conta ? 'Sem o banco conectado, marque de quem é cada compra na fatura ou ao lançar.'
            : problema ?? (conta.lidaEm ? 'O banco não mandou os finais. Marque de quem é cada compra na fatura.'
              : 'Lendo as compras do banco. Os finais aparecem aqui quando terminar.')}
        </Texto>
      ) : (
        <>
          {pessoas.length === 0 ? <Texto tipo="nota" cor="suave">Adicione a pessoa acima para separar os finais.</Texto> : null}
          {finais.map((f) => <Final key={f.final} final={f} pessoas={pessoas} aoResponder={(donoId) => void responder(f.final, donoId)} />)}
          {semResposta.length > 0 ? (
            <Botao titulo={semResposta.length === finais.length ? 'Só eu uso este cartão' : semResposta.length === 1 ? 'O outro é meu' : 'Os outros são meus'} tipo="vazado"
              aoTocar={() => void repo.responderFinais(id, semResposta.map((f) => f.final), null)} />
          ) : null}
          <Texto tipo="nota" cor="suave">
            {`Cartão virtual e pagamento pelo celular têm final próprio.${finais.length === 1 && conta
              ? ' Falta alguém? O banco não separou: marque as compras na fatura.' : ''}`}
          </Texto>
        </>
      )}
    </Secao>
  );
  return (
    <Tela>
      {pessoas.length === 0 ? <Texto cor="suave">Compras de outra pessoa ficam na fatura, mas fora dos seus gastos.</Texto> : null}
      {/* Com alguém na lista, o que se vem fazer aqui é dizer de quem é um final. As chaves guardam o nome já digitado na troca de lugar. */}
      {pessoas.length === 0 ? [quem, deQuemSao] : [deQuemSao, quem]}
    </Tela>
  );
}

function Pessoas({ pessoas }: { pessoas: Pessoa[] }) {
  const repo = useRepositorio();
  const [editando, setEditando] = useState<Pessoa | null>(null);
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  // Com a busca gravando, salvar demora, e um segundo toque criaria a pessoa de novo.
  const [ocupado, setOcupado] = useState(false);
  // Com alguém já na lista, o campo só aparece quando faz falta.
  const [pediu, setPediu] = useState(false);
  const aberto = pediu || pessoas.length === 0;

  const editar = (pessoa: Pessoa | null) => { setEditando(pessoa); setNome(pessoa?.nome ?? ''); setErro(null); setPediu(pessoa !== null); };

  async function salvar() {
    const novo = nome.trim();
    if (pessoas.some((p) => p.id !== editando?.id && p.nome.toLowerCase() === novo.toLowerCase())) return setErro('Já existe alguém com esse nome.');
    setOcupado(true);
    try {
      if (editando) await repo.renomearPessoa(editando.id, novo);
      else await repo.criarPessoa(novo);
      editar(null);
      Keyboard.dismiss();
    } catch (e) {
      setErro(mensagemDe(e));
    }
    setOcupado(false);
  }

  async function remover(pessoa: Pessoa) {
    if (!(await confirmar(`Tirar ${pessoa.nome}?`,
      `O que já é de ${pessoa.nome} continua assim. As próximas compras contam como suas.`, 'Tirar'))) return;
    try { await repo.removerPessoa(pessoa.id); } catch (e) { return avisar('Não foi possível salvar', mensagemDe(e)); }
    esquecerPessoa(pessoa.id);
    if (editando?.id === pessoa.id) editar(null);
  }

  return (
    <Secao titulo="Quem mais usa">
      {pessoas.length > 0 ? (
        <Cartela>
          {pessoas.map((p) => (
            <Linha key={p.id} icone="person-outline" titulo={p.nome} detalhe="Mudar nome" aoTocar={ocupado ? undefined : () => editar(p)}
              direita={<BotaoDeIcone nome="trash-outline" rotulo={`Tirar ${p.nome}`} aoTocar={() => void remover(p)} />} />
          ))}
          {aberto ? null : <LinhaDeAdicionar titulo="Adicionar pessoa" aoTocar={() => setPediu(true)} />}
        </Cartela>
      ) : null}
      {aberto ? <Campo rotulo={editando ? `Novo nome de ${editando.nome}` : 'Outra pessoa'} value={nome} onChangeText={(texto) => { setNome(texto); setErro(null); }}
        maxLength={20} erro={erro} autoFocus={pessoas.length > 0} onSubmitEditing={() => { if (nome.trim() !== '' && !ocupado) void salvar(); }} /> : null}
      {aberto ? <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: espaco.p }}>
        {pessoas.length > 0 ? <Botao titulo="Cancelar" tipo="vazado" aoTocar={() => editar(null)} /> : null}
        <Botao titulo={editando ? 'Mudar o nome' : 'Adicionar'} tipo="vazado" aoTocar={() => void salvar()} ocupado={ocupado} desativado={nome.trim() === ''} />
      </View> : null}
    </Secao>
  );
}

function Final({ final: { final, compras, ultimoDia, exemplo, donoId }, pessoas, aoResponder }: {
  final: FinalDoCartao; pessoas: Pessoa[]; aoResponder: (donoId: number | null) => void;
}) {
  return (
    <Cartela style={pessoas.length > 0 ? { paddingBottom: espaco.m } : undefined}>
      <Linha icone="card-outline" titulo={`Final ${final}`}
        detalhe={`${compras === 1 ? '1 compra' : `${compras} compras`}. Última: ${nomeDaLoja(exemplo)}, ${diaCurto(ultimoDia)}`} />
      {pessoas.length > 0 ? <EscolhaDeDono pessoas={pessoas} valor={donoId} aoEscolher={aoResponder} /> : null}
    </Cartela>
  );
}
