import { useState } from 'react';
import { View } from 'react-native';
import { anosComLancamentos } from '@/dados/planilha';
import { conferirSenha } from '@/seguranca/cofre';
import { compartilharPlanilha, gerarPlanilha } from '@/seguranca/planilha';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { mensagemDe } from '@/ui/avisos';
import { Botao, CampoDeSenha, Cartela, Escolha, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { espaco } from '@/ui/tema';

const TUDO = 'tudo';

export default function Planilha() {
  const repo = useRepositorio();
  const anos = useConsulta(anosComLancamentos);
  const [quando, setQuando] = useState(TUDO);
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  if (!anos) return null;
  if (anos.length === 0) return <Tela><Texto>Ainda não há lançamentos para levar.</Texto></Tela>;

  async function gerar() {
    setOcupado(true);
    setErro(null);
    try {
      await conferirSenha(senha);
      setSenha('');
      await compartilharPlanilha(await gerarPlanilha(repo, quando === TUDO ? null : quando));
    } catch (e) {
      setErro(mensagemDe(e));
    }
    setOcupado(false);
  }

  return (
    <Tela>
      <Cartela>
        <Linha icone="lock-open-outline" titulo="Este arquivo não tem senha" linhasDoTitulo={2}
          detalhe="Quem o abrir vê o que você gastou e recebeu, e o nome de quem usa seus cartões. Apague depois de usar." />
      </Cartela>
      {anos.length > 1 ? (
        <Secao titulo="O que levar">
          <Escolha valor={quando} aoEscolher={setQuando} opcoes={[{ valor: TUDO, rotulo: 'Tudo' }, ...anos.map((ano) => ({ valor: ano, rotulo: ano }))]} />
        </Secao>
      ) : null}
      <Texto tipo="nota" cor="suave">
        Abre no Excel e no Google Planilhas. Investimentos não vão. Para guardar uma cópia de tudo, use o backup.
      </Texto>
      <View style={{ gap: espaco.m }}>
        <CampoDeSenha rotulo="Digite a senha do Centavo" value={senha} onChangeText={setSenha} erro={erro} />
        <Botao titulo="Gerar planilha" aoTocar={() => void gerar()} ocupado={ocupado} desativado={senha === ''} />
      </View>
    </Tela>
  );
}
