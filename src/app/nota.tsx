import { router, useLocalSearchParams } from 'expo-router';
import { rascunho } from '@/dados/rascunho';
import { hoje } from '@/dominio/datas';
import { lerNota, type LinhaLida } from '@/dominio/nota';
import { CameraDaNota } from '@/nota/CameraDaNota';
import { preencherDoBanco, serveParaLancar } from '@/nota/preencher';
import { lembrarLeitura } from '@/nota/relatorio';
import { useRepositorio } from '@/seguranca/Sessao';
import { VERSAO_DE_TESTE } from '@/seguranca/versaoDeTeste';

export default function TelaDaNota() {
  const repo = useRepositorio();
  /** Presente quando a câmera foi aberta de dentro de um lançamento, que continua aberto atrás desta tela. */
  const { doLancamento } = useLocalSearchParams<{ doLancamento?: string }>();

  async function aoLer(linhas: LinhaLida[]) {
    const nota = lerNota(linhas, hoje());
    if (!serveParaLancar(nota)) return null;
    const lido = await preencherDoBanco(repo, nota, hoje(), (doLancamento && rascunho.ler()?.digitado) || {});
    return () => {
      rascunho.guardar(lido);
      if (VERSAO_DE_TESTE) lembrarLeitura(linhas, nota);
      router.dismissTo({ pathname: '/lancamento', params: { foto: Date.now() } });
    };
  }

  return <CameraDaNota aoLer={aoLer} aoDigitar={() => router.dismissTo('/lancamento')} />;
}
