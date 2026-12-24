import { fetch } from 'expo/fetch';
import { Directory, Paths } from 'expo-file-system';
import { ENDERECO, ESPERA_MS, SEM_RASTRO } from './api';

/** Onde o Android gravaria respostas da internet. O índice existe sempre; o resto seria conteúdo. */
function gravadas(): number {
  const pasta = new Directory(Paths.cache, 'http-cache');
  return pasta.exists ? pasta.list().filter((arquivo) => !arquivo.name.startsWith('journal')).length : 0;
}

/**
 * Confere no próprio aparelho o que `plugins/internet-fechada` promete. Só aparece no app de teste.
 * `/oas3.json` é público e responde sem chave: é o tipo de resposta que o Android gravaria, e um erro não é.
 */
export async function testarBloqueio(): Promise<string> {
  const limite = AbortSignal.timeout(ESPERA_MS);
  const responde = (endereco: string) => fetch(endereco, { ...SEM_RASTRO, signal: limite }).then(({ status }) => status === 200, () => false);
  const [pluggy, ...outros] = await Promise.all([`${ENDERECO}/oas3.json`, 'https://example.com', 'http://example.com'].map(responde));
  if (outros.some(Boolean)) return 'O bloqueio falhou: example.com respondeu. Não guarde chaves nesta versão. Se já guardou, desligue a conexão com o banco.';
  // Quem só demorou não foi barrado.
  if (!pluggy || limite.aborted) return 'Faltou resposta, então o teste não vale. Confira a internet e tente de novo.';
  const sobras = gravadas();
  return sobras > 0
    ? `O bloqueio funcionou, mas há ${sobras} respostas gravadas fora do cofre. Desligue a conexão com o banco e limpe o cache do app no Android.`
    : 'Funcionou. A Pluggy respondeu, example.com foi barrado e nenhuma resposta ficou gravada fora do cofre.';
}
