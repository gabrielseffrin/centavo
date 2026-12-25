import { router, usePreventRemove } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, View } from 'react-native';
import { rascunhoDaPluggy } from '@/dados/rascunho';
import { ehCartao, type Conexao, type ContaLigada, type Meio } from '@/dados/repositorio';
import { chaveDoNome, mesmoNome } from '@/dominio/comprasDoBanco';
import { competenciaDoDia, diaCompleto, diaCurto, diaDeDate, diaPorExtenso, hoje, type Dia } from '@/dominio/datas';
import { datasDaFatura, faturaDaCompra } from '@/dominio/fatura';
import { somarDias } from '@/dominio/periodo';
import type { PosicaoDoBanco } from '@/dominio/posicoes';
import { abrirSessao, Pluggy, type ContaNoBanco, type SituacaoDaConexao } from '@/pluggy/api';
import { buscarCompras, DOS_INVESTIMENTOS, SITUACOES } from '@/pluggy/busca';
import { MODO_DE_TESTE } from '@/seguranca/modoDeTeste';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, escolherEntre, mensagemDe } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Campo, CampoDeSenha, Cartela, Escolha, Icone, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { escolherDia } from '@/ui/escolherDia';
import { comMaiuscula } from '@/ui/investimentos';
import { espaco } from '@/ui/tema';

const SITE = 'https://passport.pluggy.ai/acesso-api';
const CODIGO = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const conferir = (codigo: string) =>
  (codigo.trim() === '' || CODIGO.test(codigo.trim()) ? null : 'O código tem 36 caracteres. Confira se falta ou sobra algo.');

export default function ConexaoComOBanco() {
  // A Client Secret não vem para a tela.
  const carregado = useConsulta(async (r) => {
    const chaves = await r.chavesDaPluggy();
    const [conexoes, ligadas, meios, posicoes] = await Promise.all([r.conexoes(), r.contasLigadas(), r.meios(), r.posicoes()]);
    return { desde: chaves?.guardadasEm, clientId: chaves?.clientId, conexoes, ligadas, meios, posicoes };
  });
  const [trocando, setTrocando] = useState(false);
  // Voltar no meio da troca desiste dela, sem deixar para trás um Client ID que não é o guardado.
  usePreventRemove(trocando, () => { rascunhoDaPluggy.descartar(); setTrocando(false); });
  if (MODO_DE_TESTE) return <Tela><Texto>Só funciona no app instalado. O Expo Go não tem a criptografia que guarda as chaves.</Texto></Tela>;
  if (!carregado) return null;
  const { desde, clientId, conexoes, ligadas, meios, posicoes } = carregado;
  if (!desde || trocando) return <PedirChaves atual={clientId} sobraram={!desde && conexoes.length > 0} aoGuardar={() => setTrocando(false)} />;
  return <Conectado desde={diaCompleto(desde)} conexoes={conexoes} ligadas={ligadas} meios={meios} posicoes={posicoes} aoTrocar={() => setTrocando(true)} />;
}

/**
 * `atual` é o Client ID já guardado: ao gerar outra Client Secret, ele não muda. `sobraram` bancos sem as chaves, como
 * depois de restaurar um backup: quem não quer mais a Pluggy precisa poder tirá-los.
 */
function PedirChaves({ atual, sobraram, aoGuardar }: { atual?: string; sobraram: boolean; aoGuardar: () => void }) {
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
      // Sem esperar: o que falhar aparece em Do banco.
      buscarCompras(repo, true).catch(() => {});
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
            A Pluggy lê seus bancos pelo Open Finance, e o Centavo mostra o que saiu e entrou para você conferir, e o que você tem investido.
            Nada entra nos lançamentos sozinho. É opcional: sem ela, o app funciona inteiro.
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
      {sobraram ? <Secao titulo="Não vai mais usar?"><Cartela><Desligar /></Cartela></Secao> : null}
    </Tela>
  );
}

function Desligar() {
  const repo = useRepositorio();
  async function desligar() {
    if (await confirmar('Desligar a conexão?',
      'As chaves, os bancos, os investimentos que eles mostravam e o que falta conferir saem deste aparelho. O que já foi lançado e o que você cadastrou à mão ficam. No site da Pluggy, o acesso continua até você desligar lá.', 'Desligar')) {
      await gravar(() => repo.desligarPluggy());
    }
  }
  return <Linha icone="trash-outline" titulo="Desligar a conexão" detalhe="Apaga as chaves e os bancos deste aparelho." aoTocar={desligar} />;
}

function Conectado({ desde, conexoes, ligadas, meios, posicoes, aoTrocar }: {
  desde: string; conexoes: Conexao[]; ligadas: ContaLigada[]; meios: Meio[]; posicoes: PosicaoDoBanco[]; aoTrocar: () => void;
}) {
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
      // Quem autoriza o banco de novo recebe outro código. Com os dois na lista, os investimentos somariam em dobro.
      const antiga = conexoes.find((c) => chaveDoNome(c.instituicao) === chaveDoNome(nome)) ?? conexoes.find((c) => mesmoNome(c.instituicao, nome));
      const resposta = antiga && await escolherEntre(`Já existe ${antiga.instituicao} aqui`,
        'É o mesmo banco, autorizado de novo? Então este código entra no lugar do antigo.', ['São dois', 'É o mesmo']);
      if (resposta === 'São dois' && chaveDoNome(antiga!.instituicao) === chaveDoNome(nome)) {
        // Com nomes iguais, não haveria como dizer depois qual dos dois foi autorizado de novo.
        setErro('Dê outro nome a este banco, para não confundir com o que já está na lista.');
      } else if (resposta !== null) {
        await (antiga && resposta === 'É o mesmo' ? repo.trocarConexao(antiga.id, codigo) : repo.criarConexao(codigo, nome.trim()));
        // Sem esperar: o que falhar aparece na aba Investimentos.
        buscarCompras(repo, true).catch(() => {});
        mudar({});
      }
    } catch (e) {
      setErro(mensagemDe(e));
    }
    setOcupado(false);
  }

  return (
    <Tela>
      {ligadas.length > 0 ? <Botao titulo="Ver o que veio do banco" aoTocar={() => router.push('/banco')} />
        : conexoes.length > 0 ? <Texto>Toque em cada conta e escolha onde ela entra no Centavo.</Texto> : null}
      {conexoes.map((conexao) => (
        <Banco key={conexao.id} conexao={conexao} pluggy={pluggy} ligadas={ligadas} meios={meios} posicoes={posicoes.filter((p) => p.conexaoId === conexao.id)} />
      ))}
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
          <Desligar />
        </Cartela>
        <Texto tipo="nota" cor="suave">A Client Secret vence 180 dias depois de gerada no site.</Texto>
      </Secao>
    </Tela>
  );
}

const TIPOS: Record<ContaNoBanco['tipo'], { icone: string; nome: string }> = {
  credito: { icone: 'card-outline', nome: 'Cartão de crédito' },
  conta: { icone: 'wallet-outline', nome: 'Conta' },
  poupanca: { icone: 'wallet-outline', nome: 'Poupança' },
};
const dia = (data: Date | null) => (data ? diaCompleto(diaDeDate(data)) : null);

function Banco({ conexao, pluggy, ligadas, meios, posicoes }: {
  conexao: Conexao; pluggy: Pluggy; ligadas: ContaLigada[]; meios: Meio[]; posicoes: PosicaoDoBanco[];
}) {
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
    if (await confirmar(`Tirar ${conexao.instituicao}?`,
      'O banco sai só do Centavo, e os investimentos que ele mostrava saem da aba. O que você cadastrou à mão fica. No site da Pluggy, a autorização continua.', 'Tirar')) {
      await repo.removerConexao(conexao.id);
    }
  }

  // Sem autorização, a lista vem vazia e as contas voltam depois.
  const sumidas = (contas: ContaNoBanco[]) =>
    (contas.length === 0 ? [] : ligadas.filter((l) => l.conexaoId === conexao.id && !contas.some((c) => c.id === l.contaId)));
  async function soltar(contaId: string) {
    if (await confirmar('Parar de trazer esta conta?', 'O que já foi lançado fica. Se ela voltou com outro código, escolha primeiro a nova, na lista do banco.', 'Parar')) {
      await gravar(() => repo.soltarConta(contaId));
    }
  }

  // Só a primeira frase: a aba Investimentos mostra a explicação inteira.
  const aviso = lido && 'banco' in lido && lido.banco.investimentos.aviso;
  const semInvestimentos = aviso ? comMaiuscula(DOS_INVESTIMENTOS[aviso].split('.')[0]!) : 'O banco não mandou nenhum';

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
              <Conta key={conta.id} conta={conta} conexaoId={conexao.id} ligadas={ligadas} meios={meios} daMesmaConexao={lido.contas.map((c) => c.id)} />
            ))}
            {sumidas(lido.contas).map(({ contaId, meioId }) => (
              <Linha key={contaId} icone="alert-circle-outline" titulo="Conta que o banco não mostra mais"
                detalhe={`Entrava em ${meios.find((m) => m.id === meioId)?.nome}. Toque para parar de trazer`} aoTocar={() => void soltar(contaId)} />
            ))}
            {lido.contas.length === 0 ? <Linha titulo="Nenhuma conta liberada" /> : null}
            {conexao.investimentosLidosEm || aviso || posicoes.length > 0 ? (
              <Linha icone="trending-up-outline" titulo="Investimentos" direita={<Icone nome="chevron-forward" />} aoTocar={() => router.dismissTo('/investimentos')}
                detalhe={posicoes.length > 0 ? `${posicoes.length} na aba Investimentos, com valores de ${diaCurto(posicoes.map((p) => p.dia).sort().at(-1)!)}`
                  : semInvestimentos} />
            ) : null}
          </>
        )}
        {lido && ('erro' in lido || lido.banco.situacao === 'atualizando') ? (
          <Linha icone="refresh-outline" titulo="Consultar de novo" aoTocar={() => { setLido(undefined); setVez(vez + 1); }} />
        ) : null}
      </Cartela>
    </Secao>
  );
}

/** O começo da fatura aberta, para ela já aparecer inteira; na conta, o começo do mês. */
const desdeQuando = (meio: Meio): Dia =>
  (ehCartao(meio) ? datasDaFatura(faturaDaCompra(hoje(), meio.ciclo), meio.ciclo).abertura : `${competenciaDoDia(hoje())}-01`);

async function gravar(tarefa: () => Promise<void>) {
  try { await tarefa(); } catch (e) { avisar('Não foi possível salvar', mensagemDe(e)); }
}

/** `ligadas` são as de todos os bancos, e `daMesmaConexao`, os códigos das contas que este banco mostra hoje. */
function Conta({ conta, conexaoId, ligadas, meios, daMesmaConexao }: {
  conta: ContaNoBanco; conexaoId: number; ligadas: ContaLigada[]; meios: Meio[]; daMesmaConexao: string[];
}) {
  const repo = useRepositorio();
  const [aberta, setAberta] = useState(false);
  const ligada = ligadas.find((l) => l.contaId === conta.id);
  const servem = meios.filter((m) => m.tipo === (conta.tipo === 'credito' ? 'credito' : 'conta'));
  const meio = meios.find((m) => m.id === ligada?.meioId);
  const nome = `${TIPOS[conta.tipo].nome}${conta.final ? `, final ${conta.final}` : ''}`;

  async function escolher(meioId: number) {
    const novo = servem.find((m) => m.id === meioId);
    if (!novo) return gravar(() => repo.soltarConta(conta.id));
    if (novo.id === meio?.id) return;
    // Quem reconecta o banco recebe outro código para a mesma conta. Sem trocar uma pela outra, tudo voltaria como novo.
    const outra = ligadas.find((l) => l.meioId === meioId && l.contaId !== conta.id && !daMesmaConexao.includes(l.contaId));
    const resposta = outra && await escolherEntre(`Outra conta já entra em ${novo.nome}`,
      'É a mesma conta, que voltou depois de reconectar o banco? Então o que você já conferiu continua valendo.', ['São duas', 'É a mesma']);
    if (resposta === null) return;
    const antiga = resposta === 'É a mesma' ? outra : undefined;
    await gravar(() => repo.ligarConta({ contaId: conta.id, conexaoId, meioId, desde: antiga?.desde ?? ligada?.desde ?? desdeQuando(novo) }, antiga?.contaId));
  }

  return (
    <>
      <Linha icone={TIPOS[conta.tipo].icone} titulo={conta.nome} detalhe={`${nome}. ${ligada && meio ? `Entra em ${meio.nome}` : 'Não entra no Centavo'}`}
        aoTocar={() => setAberta(!aberta)} direita={<Icone nome={aberta ? 'chevron-up' : 'chevron-down'} />} />
      {aberta && servem.length === 0 ? (
        <View style={{ gap: espaco.p, paddingBottom: espaco.p }}>
          <Texto tipo="nota" cor="suave">{conta.tipo === 'credito' ? 'Cadastre este cartão no Centavo para as compras terem onde entrar.' : 'Cadastre esta conta no Centavo para o que sai e entra nela ter onde ficar.'}</Texto>
          <Botao titulo="Cadastrar" tipo="vazado" aoTocar={() => router.push('/meio/editar')} />
        </View>
      ) : null}
      {aberta && servem.length > 0 ? (
        <View style={{ gap: espaco.p, paddingBottom: espaco.p }}>
          <Texto tipo="nota" cor="suave">{conta.tipo === 'credito' ? 'As compras deste cartão entram em:' : 'O que sair e entrar nesta conta vai para:'}</Texto>
          <Escolha valor={ligada?.meioId ?? 0} aoEscolher={(id) => void escolher(id)}
            opcoes={[...servem.map((m) => ({ valor: m.id, rotulo: m.nome })), { valor: 0, rotulo: 'Não trazer' }]} />
          {ligada ? (
            <Linha icone="calendar-outline" titulo={`Desde ${diaPorExtenso(ligada.desde).toLowerCase()}`} detalhe={conta.tipo === 'credito' ? 'Antes disso, só as parceladas'
              : ligada.entradasDesde && ligada.entradasDesde > ligada.desde ? `O que entrou, só desde ${diaCurto(ligada.entradasDesde)}` : 'O que veio antes não aparece'}
              aoTocar={() => escolherDia(ligada.desde, (desde) => void gravar(() => repo.ligarConta({ ...ligada, desde })), { de: somarDias(hoje(), -365), ate: hoje() })} />
          ) : null}
        </View>
      ) : null}
    </>
  );
}
