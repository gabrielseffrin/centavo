import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { lerBackupFeito } from '@/dados/backupFeito';
import { descartarRascunhos } from '@/dados/rascunho';
import { ehConvenio } from '@/dados/repositorio';
import { diaCurto } from '@/dominio/datas';
import { aparelhoTemBiometria, apagarTudo, ativarBiometria, biometriaAtiva, conferirSenha, desativarBiometria } from '@/seguranca/cofre';
import { testarBloqueio } from '@/pluggy/bloqueio';
import { useConsulta, useSessao } from '@/seguranca/Sessao';
import { VERSAO_DE_TESTE } from '@/seguranca/versaoDeTeste';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, CampoDeSenha, Cartela, Icone, Interruptor, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { descreverConvenio } from '@/ui/descreverConvenio';
import { espaco } from '@/ui/tema';

type Pedido = 'biometria' | 'apagar';

export default function Ajustes() {
  const { trancar, reavaliar } = useSessao();
  const [biometria, setBiometria] = useState(false);
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [testando, setTestando] = useState(false);
  const ultimoBackup = useConsulta(lerBackupFeito);
  const convenio = useConsulta(async (r) => (await r.meios()).find(ehConvenio) ?? null);
  const pluggy = useConsulta(async (r) => ({ ligada: (await r.chavesDaPluggy()) !== null, bancos: (await r.conexoes()).map((c) => c.instituicao).join(', ') }));
  useEffect(() => { void biometriaAtiva().then(setBiometria); }, []);
  const aberta = useRef(true);
  useEffect(() => { aberta.current = true; return () => { aberta.current = false; }; }, []);

  async function testarInternet() {
    setTestando(true);
    avisar('Bloqueio de internet', await testarBloqueio());
    setTestando(false);
  }

  async function mudarBiometria(ligar: boolean) {
    if (ligar) return setPedido('biometria');
    await desativarBiometria();
    setBiometria(false);
  }

  async function comSenha(senha: string) {
    if (pedido === 'biometria') {
      await ativarBiometria(senha);
      setBiometria(true);
      setPedido(null);
      return;
    }
    await conferirSenha(senha);
    // Conferir demora, e o app pode ter trancado no meio: a pergunta apareceria por cima da tela de senha.
    if (!aberta.current) return;
    const certeza = await confirmar('Apagar tudo deste aparelho?',
      'Lançamentos, cartões, investimentos e senha serão apagados e não há como desfazer.', 'Apagar tudo');
    if (!certeza) return setPedido(null);
    await trancar();
    await apagarTudo();
    descartarRascunhos();
    await reavaliar();
  }

  return (
    <Tela topo>
      <Texto tipo="titulo">Ajustes</Texto>
      <Secao titulo="Proteção">
        <Cartela>
          {aparelhoTemBiometria() ? (
            <Linha icone="finger-print-outline" titulo="Abrir com biometria"
              detalhe="Uma digital nova no celular desliga esta opção."
              direita={<Interruptor rotulo="Abrir com biometria" ligado={biometria} aoMudar={mudarBiometria} />} />
          ) : null}
          <Linha icone="key-outline" titulo="Trocar senha" aoTocar={() => router.push('/senha')} direita={<Icone nome="chevron-forward" />} />
          <Linha icone="lock-closed-outline" titulo="Trancar agora"
            detalhe="O Centavo também tranca ao sair da tela e após 3 minutos parado." aoTocar={trancar} />
          {VERSAO_DE_TESTE ? (
            <Linha icone="shield-checkmark-outline" titulo="Testar o bloqueio de internet" aoTocar={testando ? undefined : testarInternet}
              detalhe={testando ? 'Testando…' : 'Tenta falar com outro endereço, que precisa ser barrado.'} />
          ) : null}
        </Cartela>
      </Secao>
      <Secao titulo="Compras">
        <Cartela>
          <Linha icone="briefcase-outline" titulo="Convênio" aoTocar={() => router.push('/convenio')} direita={<Icone nome="chevron-forward" />}
            detalhe={convenio ? descreverConvenio(convenio) : 'Desligado. Ligue se você compra com desconto em folha.'} />
          <Linha icone="business-outline" titulo="Conexão com o banco" aoTocar={() => router.push('/pluggy')} direita={<Icone nome="chevron-forward" />}
            detalhe={pluggy?.ligada ? pluggy.bancos || 'Falta adicionar um banco' : pluggy?.bancos ? 'Faltam as chaves da Pluggy' : 'Desligada. É opcional e usa a Pluggy.'} />
        </Cartela>
      </Secao>
      <Secao titulo="Dados">
        <Cartela>
          <Linha icone="archive-outline" titulo="Fazer backup" aoTocar={() => router.push('/backup')} direita={<Icone nome="chevron-forward" />}
            detalhe={ultimoBackup?.porConfirmar ? `Gerado em ${diaCurto(ultimoBackup.porConfirmar)}. Diga no Resumo se guardou.` : ultimoBackup?.ultimo ? `Último em ${diaCurto(ultimoBackup.ultimo)}` : 'Nenhum guardado ainda'} />
          <Linha icone="pricetags-outline" titulo="Categorias e limites" aoTocar={() => router.push('/categorias')} direita={<Icone nome="chevron-forward" />} />
          <Linha icone="grid-outline" titulo="Exportar para planilha" aoTocar={() => router.push('/planilha')} direita={<Icone nome="chevron-forward" />}
            detalhe="Um arquivo sem senha, para o Excel ou o Google Planilhas" />
          <Linha icone="trash-outline" titulo="Apagar tudo deste aparelho" aoTocar={() => setPedido('apagar')}
            detalhe="Também é o caminho para restaurar um backup por cima." />
        </Cartela>
      </Secao>
      {VERSAO_DE_TESTE ? <Texto tipo="nota" cor="suave">{`App de teste, versão de ${VERSAO_DE_TESTE}. Ele baixa as novas ao abrir.`}</Texto> : null}
      {pedido ? <PedirSenha key={pedido} motivo={pedido} aoConfirmar={comSenha} aoCancelar={() => setPedido(null)} /> : null}
    </Tela>
  );
}

function PedirSenha({ motivo, aoConfirmar, aoCancelar }: {
  motivo: Pedido; aoConfirmar: (senha: string) => Promise<void>; aoCancelar: () => void;
}) {
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  async function confirmarSenha() {
    setOcupado(true);
    try { await aoConfirmar(senha); } catch (e) { setErro(mensagemDe(e)); setSenha(''); }
    setOcupado(false);
  }
  return (
    <Cartela style={{ paddingVertical: espaco.m, gap: espaco.p }}>
      <CampoDeSenha autoFocus rotulo={motivo === 'biometria' ? 'Digite a senha para ativar a biometria' : 'Digite a senha para apagar tudo'}
        value={senha} onChangeText={setSenha} erro={erro} />
      {motivo === 'apagar' ? <Texto tipo="nota" cor="suave">Se vai restaurar um backup, tenha antes à mão o arquivo e a senha dele.</Texto> : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Botao titulo="Cancelar" tipo="vazado" aoTocar={aoCancelar} desativado={ocupado} />
        <Botao titulo="Continuar" tipo={motivo === 'apagar' ? 'perigo' : 'vazado'} aoTocar={confirmarSenha} ocupado={ocupado} desativado={senha === ''} />
      </View>
    </Cartela>
  );
}
