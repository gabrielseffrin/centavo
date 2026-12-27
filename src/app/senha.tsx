import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { problemaDaSenha } from '@/dominio/senha';
import { trocarSenha } from '@/seguranca/cofre';
import { avisoCurto, mensagemDe } from '@/ui/avisos';
import { Botao, CampoDeSenha, CampoDeSenhaNova, Tela, Texto } from '@/ui/basico';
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
      avisoCurto('Senha trocada');
      router.back();
    } catch (e) {
      setErro(mensagemDe(e));
      setOcupado(false);
    }
  }

  return (
    <Tela rodape={<Botao titulo="Trocar senha" aoTocar={trocar} ocupado={ocupado} desativado={atual === '' || nova === ''} />}>
      <View style={{ gap: espaco.m }}>
        <CampoDeSenha rotulo="Senha atual" value={atual} onChangeText={setAtual} />
        <CampoDeSenhaNova rotulo="Nova senha" value={nova} onChangeText={setNova} />
        <CampoDeSenha rotulo="Repita a nova senha" value={confirmacao} onChangeText={setConfirmacao} erro={erro} />
        <Texto tipo="nota" cor="suave">Backups antigos continuam com a senha deles.</Texto>
      </View>
    </Tela>
  );
}
