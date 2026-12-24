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
import { Botao, BotaoDeIcone, Campo, Cartela, Linha, Secao, Tela, Texto } from '@/ui/basico';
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

  return (
    <Tela>
      <Texto cor="suave">As compras de outra pessoa continuam na fatura, mas saem dos seus gastos. O Centavo soma quanto ela tem a mandar para você.</Texto>
      <Pessoas pessoas={pessoas} />
      <Secao titulo="Finais deste cartão">
        {finais.length === 0 ? (
          <Texto tipo="nota" cor={problema && conta ? 'alerta' : 'suave'}>
            {!conta ? 'Sem o banco conectado, marque de quem é cada compra na fatura ou ao lançar.'
              : problema ?? (conta.lidaEm ? 'O banco não disse o final do cartão de nenhuma compra. Marque de quem é cada uma na fatura.'
                : 'Lendo as compras do banco. Os finais aparecem aqui quando terminar.')}
          </Texto>
        ) : (
          <>
            {pessoas.length === 0 ? <Texto tipo="nota" cor="suave">Adicione quem mais usa, e depois diga de quem é cada final.</Texto> : null}
            {finais.map((f) => <Final key={f.final} final={f} pessoas={pessoas} aoResponder={(donoId) => void responder(f.final, donoId)} />)}
            {semResposta.length > 0 ? (
              <Botao titulo={semResposta.length === finais.length ? 'Só eu uso este cartão' : semResposta.length === 1 ? 'O outro é meu' : 'Os outros são meus'} tipo="vazado"
                aoTocar={() => void repo.responderFinais(id, semResposta.map((f) => f.final), null)} />
            ) : null}
            <Texto tipo="nota" cor="suave">
              {`Cartão virtual e pagamento pelo celular têm final próprio.${finais.length === 1 && conta
                ? ' Se outra pessoa usa este cartão e só aparece um final, o banco não separa: marque de quem é cada compra na fatura.' : ''}`}
            </Texto>
          </>
        )}
      </Secao>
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

  const editar = (pessoa: Pessoa | null) => { setEditando(pessoa); setNome(pessoa?.nome ?? ''); setErro(null); };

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
      `O que já é de ${pessoa.nome} continua no histórico e no que falta receber. As próximas compras contam como suas.`, 'Tirar'))) return;
    try { await repo.removerPessoa(pessoa.id); } catch (e) { return avisar('Não foi possível salvar', mensagemDe(e)); }
    esquecerPessoa(pessoa.id);
    if (editando?.id === pessoa.id) editar(null);
  }

  return (
    <Secao titulo="Quem mais usa">
      {pessoas.length > 0 ? (
        <Cartela>
          {pessoas.map((p) => (
            <Linha key={p.id} icone="person-outline" titulo={p.nome} detalhe="Toque para mudar o nome" aoTocar={ocupado ? undefined : () => editar(p)}
              direita={<BotaoDeIcone nome="trash-outline" rotulo={`Tirar ${p.nome}`} aoTocar={() => void remover(p)} />} />
          ))}
        </Cartela>
      ) : null}
      <Campo rotulo={editando ? `Novo nome de ${editando.nome}` : 'Nome'} value={nome} onChangeText={(texto) => { setNome(texto); setErro(null); }}
        maxLength={20} erro={erro} />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: espaco.p }}>
        {editando ? <Botao titulo="Cancelar" tipo="vazado" aoTocar={() => editar(null)} /> : null}
        <Botao titulo={editando ? 'Mudar o nome' : 'Adicionar'} tipo="vazado" aoTocar={() => void salvar()} ocupado={ocupado} desativado={nome.trim() === ''} />
      </View>
    </Secao>
  );
}

function Final({ final: { final, compras, ultimoDia, exemplo, donoId }, pessoas, aoResponder }: {
  final: FinalDoCartao; pessoas: Pessoa[]; aoResponder: (donoId: number | null) => void;
}) {
  return (
    <Cartela style={pessoas.length > 0 ? { paddingBottom: espaco.m } : undefined}>
      <Linha icone="card-outline" titulo={`Final ${final}`}
        detalhe={`${compras === 1 ? '1 compra' : `${compras} compras`}. A última em ${diaCurto(ultimoDia)}: ${nomeDaLoja(exemplo)}`} />
      {pessoas.length > 0 ? <EscolhaDeDono pessoas={pessoas} valor={donoId} aoEscolher={aoResponder} /> : null}
    </Cartela>
  );
}
