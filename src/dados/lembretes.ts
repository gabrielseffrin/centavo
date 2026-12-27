import { competenciaDoDia, somarMeses, type Dia } from '@/dominio/datas';
import { semResposta } from '@/dominio/contasFixas';
import { datasDaFatura } from '@/dominio/fatura';
import { lembretesDe, type Lembrete } from '@/dominio/lembretes';
import { somarDias } from '@/dominio/periodo';
import { lerContas } from './contas';
import { ehCartao, type Repositorio } from './repositorio';

export type Assunto = 'faturas' | 'contas';
const CHAVES: Record<Assunto, string> = { faturas: 'avisar-faturas', contas: 'avisar-contas-fixas' };
const LIGADO = 'sim';

/** Quem passa mais tempo que isto sem abrir o app deixa de ser avisado. */
const DIAS_A_FRENTE = 60;

export async function lerAvisosLigados(repo: Pick<Repositorio, 'preferencia'>): Promise<Record<Assunto, boolean>> {
  const [faturas, contas] = await Promise.all([repo.preferencia(CHAVES.faturas), repo.preferencia(CHAVES.contas)]);
  return { faturas: faturas === LIGADO, contas: contas === LIGADO };
}

export const ligarAvisos = (repo: Pick<Repositorio, 'guardarPreferencia'>, assunto: Assunto, ligar: boolean): Promise<void> =>
  repo.guardarPreferencia(CHAVES[assunto], ligar ? LIGADO : '');

async function faturasPorPagar(repo: Repositorio, hoje: Dia, ate: Dia): Promise<Dia[]> {
  const cartoes = (await repo.meios()).filter(ehCartao);
  const lidas = await Promise.all(cartoes.flatMap((cartao) => [0, 1, 2, 3].map(async (distancia) => {
    // A fatura leva o nome do mês em que vence.
    const competencia = somarMeses(competenciaDoDia(hoje), distancia);
    const { vencimento } = datasDaFatura(competencia, cartao.ciclo);
    if (vencimento <= hoje || vencimento > ate) return [];
    const [total, paga] = await Promise.all([repo.totalDaFatura(cartao.id, competencia), repo.faturaEstaPaga(cartao, competencia)]);
    return total > 0 && !paga ? [vencimento] : [];
  })));
  return lidas.flat();
}

/** Os avisos que o Android deve ter marcados agora. */
export async function lembretes(repo: Repositorio, hoje: Dia): Promise<Lembrete[]> {
  const ate = somarDias(hoje, DIAS_A_FRENTE);
  const ligados = await lerAvisosLigados(repo);
  const faturas = ligados.faturas ? await faturasPorPagar(repo, hoje, ate) : [];
  const fixas = ligados.contas ? await lerContas(repo) : null;
  const porVir = fixas ? fixas.todas.flatMap((c) => semResposta(c, fixas.respondida, ate)).filter((v) => v.dia > hoje) : [];
  return lembretesDe({
    faturas,
    contas: porVir.filter((v) => !v.conta.ciclo).map((v) => v.dia),
    contasNoCartao: porVir.filter((v) => v.conta.ciclo).map((v) => v.dia),
  }, hoje);
}
