import { shareAsync } from 'expo-sharing';
import { useState } from 'react';
import { View } from 'react-native';
import { backupGerado } from '@/dados/backupFeito';
import { hoje } from '@/dominio/datas';
import { problemaDaSenha } from '@/dominio/senha';
import { gerarBackup } from '@/seguranca/backup';
import { useRepositorio } from '@/seguranca/Sessao';
import { mensagemDe } from '@/ui/avisos';
import { Botao, CampoDeSenha, CampoDeSenhaNova, Tela, Texto } from '@/ui/basico';
import { espaco } from '@/ui/tema';

export default function FazerBackup() {
  const repo = useRepositorio();
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function fazer() {
    const problema = problemaDaSenha(senha, confirmacao);
    setErro(problema);
    if (problema) return;
    setOcupado(true);
    try {
      const arquivo = await gerarBackup(repo, senha);
      // Compartilhar tira o app da tela, e ele tranca. A pergunta fica para a volta, no Resumo.
      await backupGerado(repo, hoje());
      await shareAsync(arquivo.uri, { mimeType: 'application/octet-stream', dialogTitle: 'Guardar backup do Centavo' });
    } catch (e) {
      setErro(mensagemDe(e));
    }
    setOcupado(false);
  }

  return (
    <Tela rodape={<Botao titulo="Gerar e guardar" aoTocar={fazer} ocupado={ocupado} desativado={senha === ''} />}>
      <Texto>Arquivo cifrado. Guarde fora deste celular, no Google Drive ou no computador.</Texto>
      <View style={{ gap: espaco.m }}>
        <CampoDeSenhaNova rotulo="Senha do backup" placeholder="Uma frase longa" value={senha} onChangeText={setSenha} />
        <CampoDeSenha rotulo="Repita a senha" value={confirmacao} onChangeText={setConfirmacao} erro={erro} />
        <Texto>Use uma frase longa: quem pegar o arquivo pode testar senhas sem limite. Sem ela, o backup não abre.</Texto>
      </View>
    </Tela>
  );
}
