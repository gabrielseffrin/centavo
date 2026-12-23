import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { problemaDaSenha } from '@/dominio/senha';
import { trocarSenha } from '@/seguranca/cofre';
import { avisar, mensagemDe } from '@/ui/avisos';
import { Botao, CampoDeSenha, Tela, Texto } from '@/ui/basico';
import { espaco } from '@/ui/tema';

export default function TrocarSenha() {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [confirmacao, setConfirmacao] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function trocar() {
    const problema = problemaDaSenha(nova, confirmacao);
    setErro(problema);
    if (problema) return;
    setOcupado(true);
    try {
      await trocarSenha(atual, nova);
      avisar('Senha trocada', 'Use a nova senha na próxima vez que entrar.');
      router.back();
    } catch (e) {
      setErro(mensagemDe(e));
      setOcupado(false);
    }
  }

  return (
    <Tela>
      <View style={{ gap: espaco.m }}>
        <CampoDeSenha rotulo="Senha atual" value={atual} onChangeText={setAtual} />
        <CampoDeSenha rotulo="Nova senha" value={nova} onChangeText={setNova} />
        <CampoDeSenha rotulo="Repita a nova senha" value={confirmacao} onChangeText={setConfirmacao} erro={erro} />
        <Texto tipo="nota" cor="suave">Backups já feitos continuam com a senha que você deu a cada um.</Texto>
      </View>
      <Botao titulo="Trocar senha" aoTocar={trocar} ocupado={ocupado} desativado={atual === '' || nova === ''} />
    </Tela>
  );
}
