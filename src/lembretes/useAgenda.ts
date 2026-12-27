import { useEffect, useRef } from 'react';
import { lembretes } from '@/dados/lembretes';
import { hoje } from '@/dominio/datas';
import { useSessao } from '@/seguranca/Sessao';
import { limpar, marcar } from './agenda';

/** Refaz os avisos do Android ao entrar e a cada gravação. */
export function useAgenda(): void {
  const { repo, versao } = useSessao();
  const ultima = useRef(0);
  // Só ao entrar: o que chega com o app aberto fica até a pessoa ver.
  useEffect(() => { if (repo) limpar().catch(() => {}); }, [repo]);
  useEffect(() => {
    if (!repo) return;
    const esta = ++ultima.current;
    // Trancar no meio fecha o banco. Vale o que já estava marcado, até a próxima entrada.
    lembretes(repo, hoje()).then((lista) => (esta === ultima.current ? marcar(lista) : undefined)).catch(() => {});
  }, [repo, versao]);
}
