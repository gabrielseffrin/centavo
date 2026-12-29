import { getDocumentAsync } from 'expo-document-picker';
import { File } from 'expo-file-system';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, View } from 'react-native';
import { problemaDaSenha } from '@/dominio/senha';
import { restaurarBackup } from '@/seguranca/backup';
import {
  abrirComBiometria, abrirComSenha, aparelhoTemBiometria, apagarTudo, ativarBiometria, biometriaAtiva,
  BiometriaInvalidada, BiometriaNaoLida, criarCofre, esperaParaTentar, SenhaIncorreta,
} from '@/seguranca/cofre';
import { useSessao } from '@/seguranca/Sessao';
import { SimboloDaEntrada } from './Abertura';
import { avisar, confirmar, mensagemDe } from './avisos';
import { Botao, CampoDeSenha, CampoDeSenhaNova, Interruptor, Tela, Texto } from './basico';
import { espaco } from './tema';

/** Tudo o que aparece enquanto o cofre não está aberto. */
export function Acesso() {
  const { fase } = useSessao();
  const [restaurando, setRestaurando] = useState(false);
  if (restaurando) return <Restaurar aoVoltar={() => setRestaurando(false)} />;
  if (fase === 'novo') return <CriarSenha aoRestaurar={() => setRestaurando(true)} />;
  if (fase === 'chaves-perdidas') return <ChavesPerdidas aoRestaurar={() => setRestaurando(true)} />;
  return <Entrar />;
}

function Cabecalho({ titulo, texto, simbolo }: { titulo: string; texto?: string; simbolo?: ReactNode }) {
  return (
    <View style={{ gap: espaco.p, marginTop: espaco.xg }}>
      {simbolo}
      <Texto tipo="destaque">{titulo}</Texto>
      {texto ? <Texto cor="suave">{texto}</Texto> : null}
    </View>
  );
}

function CriarSenha({ aoRestaurar }: { aoRestaurar: () => void }) {
  const { abrir } = useSessao();
  const [temBiometria] = useState(aparelhoTemBiometria);
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [biometria, setBiometria] = useState(temBiometria);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function criar() {
    const problema = problemaDaSenha(senha, confirmacao);
    setErro(problema);
    if (problema) return;
    setOcupado(true);
    try {
      const banco = await criarCofre(senha);
      if (biometria) {
        await ativarBiometria(senha, () => AppState.currentState === 'active').catch(() =>
          avisar('Biometria não ativada', 'Você pode ativar depois, em Ajustes.'));
      }
      abrir(banco);
    } catch (e) {
      setErro(mensagemDe(e));
      setOcupado(false);
    }
  }

  return (
    <Tela topo>
      <Cabecalho simbolo={<SimboloDaEntrada />} titulo="Centavo" texto="Seus dados ficam cifrados neste aparelho. Crie uma senha diferente da do celular." />
      <View style={{ gap: espaco.m }}>
        <CampoDeSenhaNova rotulo="Senha" value={senha} onChangeText={setSenha} />
        <CampoDeSenha rotulo="Repita a senha" value={confirmacao} onChangeText={setConfirmacao} erro={erro} onSubmitEditing={criar} />
        {temBiometria ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: espaco.m }}>
            <Texto style={{ flex: 1 }}>Abrir com biometria no dia a dia</Texto>
            <Interruptor rotulo="Abrir com biometria" ligado={biometria} aoMudar={setBiometria} />
          </View>
        ) : null}
        <Texto tipo="nota" cor="suave">Ninguém recupera esta senha. Guarde-a fora deste celular.</Texto>
      </View>
      <View>
        <Botao titulo="Criar senha" aoTocar={criar} ocupado={ocupado} />
        <Botao titulo="Restaurar um backup" tipo="vazado" aoTocar={aoRestaurar} desativado={ocupado} />
      </View>
    </Tela>
  );
}

const relogio = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${(s % 60).toString().padStart(2, '0')} s`;
};

function Entrar() {
  const { abrir, saidas } = useSessao();
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [comBiometria, setComBiometria] = useState(false);
  /** A biometria já foi aceita, e os dados estão abrindo. */
  const [abrindo, setAbrindo] = useState(false);
  const [espera, setEspera] = useState(0);
  const [errou, setErrou] = useState(false);
  const jaPediu = useRef(false);
  const emCurso = useRef(false);

  const usarBiometria = useCallback(async () => {
    setErro(null);
    try {
      abrir(await abrirComBiometria(() => setAbrindo(true)));
    } catch (e) {
      setAbrindo(false);
      // Cancelar a leitura não é erro: o campo de senha continua ali.
      if (e instanceof BiometriaNaoLida && e.cancelada) return;
      if (e instanceof BiometriaInvalidada) setComBiometria(false);
      setErro(mensagemDe(e));
    }
  }, [abrir]);

  useEffect(() => { void esperaParaTentar().then(setEspera); }, []);

  // Bloquear o telefone tranca o app e abre esta tela ainda em segundo plano: a biometria espera a pessoa voltar.
  useEffect(() => {
    async function pedir() {
      const ativa = await biometriaAtiva();
      setComBiometria(ativa);
      if (!ativa || jaPediu.current || AppState.currentState !== 'active') return;
      jaPediu.current = true;
      void usarBiometria();
    }
    void pedir();
    const escuta = AppState.addEventListener('change', () => void pedir());
    return () => escuta.remove();
  }, [usarBiometria]);

  useEffect(() => {
    if (espera <= 0) return;
    const id = setTimeout(() => void esperaParaTentar().then(setEspera), Math.min(espera, 1000));
    return () => clearTimeout(id);
  }, [espera]);

  async function entrar() {
    if (senha === '' || espera > 0 || abrindo || emCurso.current) return;
    emCurso.current = true;
    setOcupado(true);
    setErro(null);
    const antes = saidas();
    try {
      abrir(await abrirComSenha(senha), antes);
    } catch (e) {
      setErro(mensagemDe(e));
      if (e instanceof SenhaIncorreta) setErrou(true);
      setSenha('');
      setEspera(await esperaParaTentar());
      setOcupado(false);
      emCurso.current = false;
    }
  }

  return (
    <Tela topo>
      <Cabecalho simbolo={<SimboloDaEntrada girando={abrindo} />} titulo="Centavo" />
      <CampoDeSenha rotulo="Senha" value={senha} onChangeText={setSenha} onSubmitEditing={entrar}
        editable={espera <= 0} erro={espera > 0 ? `Muitas tentativas. Tente de novo em ${relogio(espera)}.` : erro} />
      <View>
        <Botao titulo="Entrar" aoTocar={entrar} ocupado={ocupado} desativado={senha === '' || espera > 0 || abrindo} />
        {comBiometria ? <Botao titulo="Usar biometria" tipo="vazado" aoTocar={usarBiometria} desativado={ocupado || abrindo} /> : null}
      </View>
      {errou || espera > 0 ? (
        <Texto tipo="nota" cor="suave">
          {`Esqueceu a senha? ${comBiometria ? 'Entre com a biometria e faça um backup. Depois,' : 'Ninguém a recupera. Se você tem um backup,'} limpe os dados do Centavo nos ajustes do Android e restaure.`}
        </Texto>
      ) : null}
    </Tela>
  );
}

function ChavesPerdidas({ aoRestaurar }: { aoRestaurar: () => void }) {
  const { reavaliar } = useSessao();
  async function recomecar() {
    const certeza = await confirmar('Apagar os dados deste aparelho?', 'Eles já não podem ser abertos, e isto não apaga seus backups.', 'Apagar');
    if (!certeza) return;
    await apagarTudo();
    await reavaliar();
  }
  return (
    <Tela topo>
      <Cabecalho titulo="Chave perdida" texto="O Android descartou a chave dos seus dados, e nem a senha abre mais. Restaure o backup mais recente." />
      <View>
        <Botao titulo="Restaurar um backup" aoTocar={aoRestaurar} />
        <Botao titulo="Começar do zero" tipo="perigo" aoTocar={recomecar} />
      </View>
    </Tela>
  );
}

function Restaurar({ aoVoltar }: { aoVoltar: () => void }) {
  const { abrir, saidas } = useSessao();
  const [arquivo, setArquivo] = useState<{ uri: string; nome: string } | null>(null);
  const [ilegivel, setIlegivel] = useState(false);
  const escolhendo = useRef(false);
  const [senhaDoBackup, setSenhaDoBackup] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function escolher() {
    // Com o seletor já aberto, um segundo toque é recusado, e isso não quer dizer que o arquivo é ilegível.
    if (escolhendo.current) return;
    escolhendo.current = true;
    setIlegivel(false);
    try {
      const escolha = await getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
      const item = escolha.assets?.[0];
      if (item) setArquivo({ uri: item.uri, nome: item.name });
    } catch {
      setArquivo(null);
      setIlegivel(true);
    } finally {
      escolhendo.current = false;
    }
  }

  async function restaurar() {
    if (!arquivo) return;
    const problema = problemaDaSenha(senha, confirmacao);
    setErro(problema);
    if (problema) return;
    setOcupado(true);
    const antes = saidas();
    try {
      abrir(await restaurarBackup(new File(arquivo.uri), senhaDoBackup, senha), antes);
    } catch (e) {
      setErro(mensagemDe(e));
      setOcupado(false);
    }
  }

  return (
    <Tela topo>
      <Cabecalho titulo="Restaurar backup" texto="Escolha o arquivo .centavo que você guardou e digite a senha dele." />
      <Botao titulo={arquivo ? arquivo.nome : 'Escolher arquivo'} tipo="vazado" aoTocar={escolher} desativado={ocupado} />
      {ilegivel ? (
        <Texto tipo="nota" cor="alerta" accessibilityLiveRegion="polite">
          Não deu para ler este arquivo. Se ele está no Drive, baixe para o celular e tente de novo.
        </Texto>
      ) : null}
      <View style={{ gap: espaco.m }}>
        <CampoDeSenha rotulo="Senha do backup" value={senhaDoBackup} onChangeText={setSenhaDoBackup} />
        <CampoDeSenhaNova rotulo="Nova senha do Centavo neste aparelho" value={senha} onChangeText={setSenha} />
        <CampoDeSenha rotulo="Repita a nova senha" value={confirmacao} onChangeText={setConfirmacao} erro={erro} />
      </View>
      <View>
        <Botao titulo="Restaurar" aoTocar={restaurar} ocupado={ocupado} desativado={!arquivo || senhaDoBackup === ''} />
        <Botao titulo="Voltar" tipo="vazado" aoTocar={aoVoltar} desativado={ocupado} />
      </View>
    </Tela>
  );
}
