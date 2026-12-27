import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, View } from 'react-native';
import type { Banco } from '@/dados/banco';
import { lembretes } from '@/dados/lembretes';
import { Repositorio } from '@/dados/repositorio';
import { hoje } from '@/dominio/datas';
import { marcar } from '@/lembretes/agenda';
import { apagarRelatorio } from '@/nota/relatorio';
import { limparBackupsTemporarios } from './backup';
import { responderPergunta } from './perguntar';
import { apagarPlanilhas } from './planilha';
import { estadoDoCofre, type EstadoDoCofre } from './cofre';

const INATIVIDADE_MS = 3 * 60 * 1000;
/** A própria leitura da biometria pode pôr o app em segundo plano por um instante. */
const PAUSA_CURTA_MS = 1000;

type Sessao = {
  fase: 'carregando' | EstadoDoCofre | 'aberto';
  repo: Repositorio | null;
  /** Muda a cada gravação, para as telas consultarem de novo. */
  versao: number;
  /** `antes` são as `saidas` de quando a senha foi enviada. Se mudaram, quem voltou digita de novo. */
  abrir(banco: Banco, antes?: number): void;
  /** Quantas vezes o app saiu da tela. */
  saidas(): number;
  /** Quantas aberturas foram desfeitas. A cada uma, a tela de acesso recomeça do zero. */
  desfeitas: number;
  trancar(): Promise<void>;
  /** Confere de novo o que existe no aparelho, depois de apagar tudo. */
  reavaliar(): Promise<void>;
};

const Contexto = createContext<Sessao | null>(null);

export function ProvedorDeSessao({ children }: { children: ReactNode }) {
  const [fase, setFase] = useState<Sessao['fase']>('carregando');
  const [repo, setRepo] = useState<Repositorio | null>(null);
  const [versao, setVersao] = useState(0);
  const repoAtual = useRef<Repositorio | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout>>(undefined);
  const quantasSaidas = useRef(0);
  const [desfeitas, setDesfeitas] = useState(0);
  const abertoLonge = useRef<{ banco: Banco; ligado: number; hora: number } | null>(null);

  const reavaliar = useCallback(() => estadoDoCofre().then(setFase), []);

  const trancar = useCallback(async () => {
    clearTimeout(relogio.current);
    const aberto = repoAtual.current;
    if (!aberto) return;
    responderPergunta(null);
    // As telas somem primeiro; o banco fecha quando a gravação em curso termina.
    repoAtual.current = null;
    setRepo(null);
    setFase('carregando');
    // Uma gravação que ainda esperava a vez termina com as telas já fechadas, sem `useAgenda` para refazer os avisos.
    await aberto.exclusivo(async () => marcar(await lembretes(aberto, hoje()))).catch(() => {});
    await aberto.fechar();
    await reavaliar();
  }, [reavaliar]);

  const adiarTrava = useCallback(() => {
    clearTimeout(relogio.current);
    if (repoAtual.current) relogio.current = setTimeout(trancar, INATIVIDADE_MS);
  }, [trancar]);

  const mostrar = useCallback((banco: Banco) => {
    const novo = new Repositorio(banco, () => setVersao((v) => v + 1));
    repoAtual.current = novo;
    setRepo(novo);
    setFase('aberto');
    adiarTrava();
    limparBackupsTemporarios();
    apagarPlanilhas();
    apagarRelatorio();
  }, [adiarTrava]);

  const descartar = useCallback(async (banco: Banco) => {
    setFase('carregando');
    await banco.closeAsync().catch(() => {});
    await reavaliar();
    setDesfeitas((n) => n + 1);
  }, [reavaliar]);

  const saidas = useCallback(() => quantasSaidas.current, []);

  const abrir = useCallback((banco: Banco, antes?: number) => {
    if (antes !== undefined && antes !== quantasSaidas.current) return void descartar(banco);
    // Na biometria, a própria leitura pode contar como saída. Nada aparece até a pessoa voltar.
    if (AppState.currentState !== 'background') return mostrar(banco);
    abertoLonge.current = { banco, ligado: performance.now(), hora: Date.now() };
  }, [mostrar, descartar]);

  const voltar = useCallback(async () => {
    const aberto = abertoLonge.current;
    if (!aberto) return;
    abertoLonge.current = null;
    // O primeiro relógio para quando o celular dorme, e o segundo pode ser atrasado. Vale o que contar mais.
    const fora = Math.max(performance.now() - aberto.ligado, Date.now() - aberto.hora);
    if (fora <= PAUSA_CURTA_MS) return mostrar(aberto.banco);
    await descartar(aberto.banco);
  }, [mostrar, descartar]);

  useEffect(() => {
    // A cópia sem senha não espera a pessoa entrar. Ao trancar é cedo: é quando o outro app a está lendo.
    try { apagarPlanilhas(); } catch { /* Na próxima abertura, tenta de novo. */ }
    void reavaliar();
    const escuta = AppState.addEventListener('change', (estado) => {
      if (estado === 'background') {
        quantasSaidas.current += 1;
        void trancar();
      }
      if (estado === 'active') void voltar();
    });
    return () => escuta.remove();
  }, [reavaliar, trancar, voltar]);

  const valor = useMemo(() => ({ fase, repo, versao, abrir, saidas, desfeitas, trancar, reavaliar }), [fase, repo, versao, abrir, saidas, desfeitas, trancar, reavaliar]);
  return (
    <Contexto value={valor}>
      <View style={{ flex: 1 }} onTouchStart={adiarTrava}>{children}</View>
    </Contexto>
  );
}

export function useSessao(): Sessao {
  const sessao = use(Contexto);
  if (!sessao) throw new Error('useSessao fora do ProvedorDeSessao');
  return sessao;
}

export function useRepositorio(): Repositorio {
  const { repo } = useSessao();
  if (!repo) throw new Error('Tela aberta com o cofre trancado');
  return repo;
}

/** Consulta o banco e repete a consulta quando algo é gravado. */
export function useConsulta<T>(buscar: (repo: Repositorio) => Promise<T>, dependencias: unknown[] = []): T | undefined {
  const { repo, versao } = useSessao();
  const [resposta, setResposta] = useState<{ dados: T } | { erro: unknown }>();
  useEffect(() => {
    if (!repo) return;
    let montado = true;
    buscar(repo).then(
      (dados) => montado && setResposta({ dados }),
      (erro) => montado && setResposta({ erro }),
    );
    return () => { montado = false; };
    // `buscar` é recriada a cada render; quem chama declara do que ela depende.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, versao, ...dependencias]);
  if (resposta && 'erro' in resposta) throw resposta.erro;
  return resposta?.dados;
}
