import { usePreventRemove } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, View } from 'react-native';
import { rascunhoDaPluggy } from '@/dados/rascunho';
import type { Conexao } from '@/dados/repositorio';
import { diaCompleto, diaDeDate } from '@/dominio/datas';
import { abrirSessao, Pluggy, type ContaNoBanco, type Situacao, type SituacaoDaConexao } from '@/pluggy/api';
import { MODO_DE_TESTE } from '@/seguranca/modoDeTeste';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Campo, CampoDeSenha, Cartela, Icone, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { espaco } from '@/ui/tema';

const SITE = 'https://passport.pluggy.ai/acesso-api';
const CODIGO = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const conferir = (codigo: string) =>
  (codigo.trim() === '' || CODIGO.test(codigo.trim()) ? null : 'O código tem 36 caracteres. Confira se falta ou sobra algo.');

export default function ConexaoComOBanco() {
  // A Client Secret não vem para a tela.
  const carregado = useConsulta(async (r) => {
    const chaves = await r.chavesDaPluggy();
    return { desde: chaves?.guardadasEm, clientId: chaves?.clientId, conexoes: await r.conexoes() };
  });
  const [trocando, setTrocando] = useState(false);
  // Voltar no meio da troca desiste dela, sem deixar para trás um Client ID que não é o guardado.
  usePreventRemove(trocando, () => { rascunhoDaPluggy.descartar(); setTrocando(false); });
  if (MODO_DE_TESTE) return <Tela><Texto>Só funciona no app instalado. O Expo Go não tem a criptografia que guarda as chaves.</Texto></Tela>;
  if (!carregado) return null;
  const { desde, clientId, conexoes } = carregado;
  if (!desde || trocando) return <PedirChaves atual={clientId} aoGuardar={() => setTrocando(false)} />;
  return <Conectado desde={diaCompleto(desde)} conexoes={conexoes} aoTrocar={() => setTrocando(true)} />;
}

/** `atual` é o Client ID já guardado: ao gerar outra Client Secret, ele não muda. */
function PedirChaves({ atual, aoGuardar }: { atual?: string; aoGuardar: () => void }) {
  const repo = useRepositorio();
  const [clientId, setClientId] = useState((rascunhoDaPluggy.ler()?.clientId || atual) ?? '');
  const [clientSecret, setClientSecret] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  function mudarClientId(texto: string) {
    setClientId(texto);
    rascunhoDaPluggy.guardar({ clientId: texto });
  }

  async function guardar() {
    const chaves = { clientId: clientId.trim(), clientSecret: clientSecret.trim() };
    setErro(null);
    setOcupado(true);
    try {
      await abrirSessao(chaves);
      await repo.guardarChavesDaPluggy(chaves);
      rascunhoDaPluggy.descartar();
      aoGuardar();
      avisar('Chaves guardadas', 'A Client Secret pode continuar no que você copiou por último. Abra a área de transferência do teclado e apague.');
    } catch (e) {
      setErro(mensagemDe(e));
      setOcupado(false);
    }
  }

  return (
    <Tela rodape={
      <>
        {erro ? <Texto tipo="nota" cor="alerta" accessibilityLiveRegion="polite">{erro}</Texto> : null}
        <Botao titulo="Testar e guardar" aoTocar={guardar} ocupado={ocupado} desativado={!CODIGO.test(clientId.trim()) || clientSecret.trim() === ''} />
      </>
    }>
      {!atual ? (
        <>
          <Texto>
            A Pluggy lê seus bancos pelo Open Finance. Por enquanto, o Centavo só confere a conexão: as compras ainda não entram nos
            lançamentos. É opcional: sem ela, o app funciona inteiro.
          </Texto>
          <Secao titulo="Antes de ligar">
            <Texto tipo="nota" cor="suave">Seus dados do banco passam pelos servidores da Pluggy. O Centavo só lê, e nunca pede a senha do banco.</Texto>
            <Texto tipo="nota" cor="suave">
              A Pluggy recomenda não guardar a Client Secret em um celular, porque ela abre todos os bancos que você marcar em Acesso
              via API. Aqui ela fica cifrada com os seus lançamentos, só vai para a própria Pluggy e não entra no backup.
            </Texto>
            <Texto tipo="nota" cor="suave">Se perder o celular, gere outra Client Secret no site da Pluggy, sem manter a anterior.</Texto>
          </Secao>
        </>
      ) : null}
      <Secao titulo="Suas chaves">
        <Texto tipo="nota" cor="suave">A Client Secret só aparece uma vez. No site, copie primeiro o Client ID e cole aqui. Depois volte ao navegador pelos aplicativos
          recentes, sem fechar a janela das credenciais, e copie a Client Secret.</Texto>
        <Botao titulo="Abrir o site da Pluggy" tipo="vazado" aoTocar={() => void Linking.openURL(SITE)} />
        <Campo rotulo="Client ID" value={clientId} onChangeText={mudarClientId} autoCapitalize="none" autoCorrect={false} autoComplete="off"
          importantForAutofill="no" erro={conferir(clientId)} />
        <CampoDeSenha rotulo="Client Secret" value={clientSecret} onChangeText={setClientSecret} />
      </Secao>
    </Tela>
  );
}

function Conectado({ desde, conexoes, aoTrocar }: { desde: string; conexoes: Conexao[]; aoTrocar: () => void }) {
  const repo = useRepositorio();
  const pluggy = useMemo(() => new Pluggy(() => repo.chavesDaPluggy()), [repo]);
  const [{ itemId = '', nome = '' }, setNovo] = useState(rascunhoDaPluggy.ler() ?? {});
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const codigo = itemId.trim().toLowerCase();

  function mudar(novo: { itemId?: string; nome?: string }) {
    setNovo(novo);
    setErro(null);
    rascunhoDaPluggy.guardar(novo);
  }

  async function adicionar() {
    if (conexoes.some((c) => c.itemId === codigo)) return setErro('Esta conexão já está na lista.');
    setErro(null);
    setOcupado(true);
    try {
      await pluggy.conexao(codigo);
      await repo.criarConexao(codigo, nome.trim());
      mudar({});
    } catch (e) {
      setErro(mensagemDe(e));
    }
    setOcupado(false);
  }

  async function desligar() {
    if (await confirmar('Desligar a conexão?',
      'As chaves e os bancos saem deste aparelho. No site da Pluggy, o acesso continua até você desligar lá.', 'Desligar')) await repo.desligarPluggy();
  }

  return (
    <Tela>
      <Texto tipo="nota" cor="suave">Esta versão só confere a conexão. As compras do banco ainda não entram nos lançamentos.</Texto>
      {conexoes.map((conexao) => <Banco key={conexao.id} conexao={conexao} pluggy={pluggy} />)}
      <Secao titulo="Adicionar um banco">
        <Texto tipo="nota" cor="suave">No site, em Acesso via API, marque o banco e copie o código da conexão (item ID).</Texto>
        <Campo rotulo="Nome do banco" value={nome} onChangeText={(texto) => mudar({ itemId, nome: texto })} maxLength={40} editable={!ocupado} />
        <Campo rotulo="Código da conexão" value={itemId} onChangeText={(texto) => mudar({ itemId: texto, nome })} autoCapitalize="none"
          autoCorrect={false} autoComplete="off" importantForAutofill="no" editable={!ocupado} erro={erro ?? conferir(itemId)} />
        <Botao titulo="Adicionar" tipo="vazado" aoTocar={adicionar} ocupado={ocupado} desativado={!CODIGO.test(codigo) || nome.trim() === ''} />
      </Secao>
      <Secao titulo="Acesso">
        <Cartela>
          <Linha icone="key-outline" titulo="Trocar as chaves" aoTocar={aoTrocar} direita={<Icone nome="chevron-forward" />}
            detalhe={`Guardadas em ${desde}.`} />
          <Linha icone="trash-outline" titulo="Desligar a conexão" detalhe="Apaga as chaves e os bancos deste aparelho." aoTocar={desligar} />
        </Cartela>
        <Texto tipo="nota" cor="suave">A Client Secret vence 180 dias depois de gerada no site.</Texto>
      </Secao>
    </Tela>
  );
}

const SITUACOES: Record<Situacao, string> = {
  'em-dia': 'Em dia',
  parcial: 'A última atualização veio incompleta',
  parada: 'A Pluggy não atualiza este banco há mais de 3 dias',
  atualizando: 'Atualizando agora',
  autorizar: 'Precisa de uma nova autorização no site da Pluggy',
  'no-banco': 'O banco espera algo de você. Abra o app dele e veja se há o que autorizar ou aceitar',
  falhou: 'A última atualização falhou',
};
const TIPOS: Record<ContaNoBanco['tipo'], { icone: string; nome: string }> = {
  credito: { icone: 'card-outline', nome: 'Cartão de crédito' },
  conta: { icone: 'wallet-outline', nome: 'Conta' },
  poupanca: { icone: 'wallet-outline', nome: 'Poupança' },
};
const dia = (data: Date | null) => (data ? diaCompleto(diaDeDate(data)) : null);

function Banco({ conexao, pluggy }: { conexao: Conexao; pluggy: Pluggy }) {
  const repo = useRepositorio();
  const [lido, setLido] = useState<{ banco: SituacaoDaConexao; contas: ContaNoBanco[] } | { erro: string }>();
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let montado = true;
    Promise.all([pluggy.conexao(conexao.itemId), pluggy.contas(conexao.itemId)]).then(
      ([banco, contas]) => montado && setLido({ banco, contas }),
      (e) => montado && setLido({ erro: mensagemDe(e) }),
    );
    return () => { montado = false; };
  }, [conexao.itemId, pluggy, vez]);

  async function remover() {
    if (await confirmar(`Tirar ${conexao.instituicao}?`, 'O banco sai só do Centavo. No site da Pluggy, a autorização continua.', 'Tirar')) {
      await repo.removerConexao(conexao.id);
    }
  }

  return (
    <Secao titulo={conexao.instituicao} acao={<BotaoDeIcone nome="trash-outline" rotulo={`Tirar ${conexao.instituicao}`} aoTocar={remover} />}>
      <Cartela>
        {!lido ? <Linha titulo="Consultando a Pluggy…" /> : 'erro' in lido ? (
          <View style={{ paddingVertical: espaco.p }}><Texto tipo="nota" cor="alerta">{lido.erro}</Texto></View>
        ) : (
          <>
            <View style={{ paddingVertical: espaco.p }}>
              <Texto tipo="forte">{SITUACOES[lido.banco.situacao]}</Texto>
              <Texto tipo="nota" cor="suave">
                {[
                  dia(lido.banco.atualizadaEm) && `Dados de ${dia(lido.banco.atualizadaEm)}`,
                  dia(lido.banco.autorizadaAte) && `acesso pela Pluggy até ${dia(lido.banco.autorizadaAte)}`,
                ].filter(Boolean).join(', ')}
              </Texto>
            </View>
            {lido.contas.map((conta) => (
              <Linha key={conta.id} icone={TIPOS[conta.tipo].icone} titulo={conta.nome}
                detalhe={`${TIPOS[conta.tipo].nome}${conta.final ? `, final ${conta.final}` : ''}`} />
            ))}
            {lido.contas.length === 0 ? <Linha titulo="Nenhuma conta liberada" /> : null}
          </>
        )}
        {lido && ('erro' in lido || lido.banco.situacao === 'atualizando') ? (
          <Linha icone="refresh-outline" titulo="Consultar de novo" aoTocar={() => { setLido(undefined); setVez(vez + 1); }} />
        ) : null}
      </Cartela>
    </Secao>
  );
}
