import { useEffect, useRef, useState } from 'react';
import { Linking, PermissionsAndroid, Platform } from 'react-native';
import { lerAvisosLigados, ligarAvisos, type Assunto } from '@/dados/lembretes';
import { avisosLiberados, TEM_AVISOS } from '@/lembretes/agenda';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { confirmar } from './avisos';
import { Cartela, Linha, LinhaDeLigar, Secao } from './basico';

/** Antes do Android 13, os avisos já vêm liberados e não há o que pedir. */
const PEDE_PERMISSAO = Number(Platform.Version) >= 33;

/** O que o app avisa com a tela fechada. Quem marca é `useAgenda`, depois de cada mudança. */
export function AvisosDoCelular() {
  const repo = useRepositorio();
  const ligados = useConsulta(lerAvisosLigados);
  const [liberados, setLiberados] = useState(true);
  const naTela = useRef(true);
  useEffect(() => {
    naTela.current = true;
    void avisosLiberados().then(setLiberados);
    return () => { naTela.current = false; };
  }, []);
  if (!TEM_AVISOS || !ligados) return null;

  async function liberar() {
    const segue = await confirmar('Liberar os avisos?', 'Quem libera é o Android. O Centavo vai trancar nessa hora: entre de novo depois.', 'Continuar');
    if (!segue) return;
    if (PEDE_PERMISSAO) await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    const deu = await avisosLiberados();
    // Depois de responder ao pedido, o app trancou e esta tela não existe mais. Daqui em diante, ele nem apareceu.
    if (!naTela.current) return;
    setLiberados(deu);
    if (!deu) await Linking.openSettings();
  }

  async function mudar(assunto: Assunto, ligar: boolean) {
    await ligarAvisos(repo, assunto, ligar);
    if (!ligar) return;
    const pode = await avisosLiberados();
    setLiberados(pode);
    if (!pode) await liberar();
  }

  return (
    <Secao titulo="Avisos, perto das 9h">
      <Cartela>
        <LinhaDeLigar icone="card-outline" titulo="Fatura vencendo" detalhe="3 dias antes e na véspera"
          ligado={ligados.faturas} aoMudar={(ligar) => void mudar('faturas', ligar)} />
        <LinhaDeLigar icone="repeat-outline" titulo="Conta fixa chegando" detalhe="Na véspera"
          ligado={ligados.contas} aoMudar={(ligar) => void mudar('contas', ligar)} />
        {(ligados.faturas || ligados.contas) && !liberados ? (
          <Linha icone="notifications-off-outline" titulo="Bloqueados pelo Android" detalhe="Toque e ligue em Notificações" alerta aoTocar={() => void Linking.openSettings()} />
        ) : null}
      </Cartela>
    </Secao>
  );
}
