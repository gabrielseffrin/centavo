import { regraDoCiclo } from '@/dados/panorama';
import { BUSCA_DO_BANCO, type Conexao, type Repositorio } from '@/dados/repositorio';
import { agrupar } from '@/dominio/comprasDoBanco';
import { diaDeDate, type Dia } from '@/dominio/datas';
import { FOLGA_DO_SALARIO } from '@/dominio/entradas';
import { periodoDoDia, somarDias } from '@/dominio/periodo';
import { FalhaDaPluggy, Pluggy, type AvisoDeInvestimentos, type Situacao } from './api';
import { separarTransferencias } from './compras';

export const SITUACOES: Record<Situacao, string> = {
  'em-dia': 'Em dia',
  parcial: 'A última atualização veio incompleta',
  parada: 'A Pluggy não atualiza este banco há mais de 3 dias',
  atualizando: 'Atualizando agora',
  autorizar: 'Precisa de uma nova autorização no site da Pluggy',
  'no-banco': 'O banco espera algo de você. Abra o app dele e veja se há o que autorizar ou aceitar',
  falhou: 'A última atualização falhou',
};
export const DOS_INVESTIMENTOS: Record<AvisoDeInvestimentos, string> = {
  'sem-permissao': 'falta autorizar os investimentos. No site da Pluggy, autorize o banco de novo e marque investimentos. '
    + 'Se o código da conexão mudar, adicione o novo em Ajustes, Conexão com o banco.',
  aprovar: 'falta aprovar os investimentos no app do banco.',
  // Também quando só uma aplicação falha, e as outras chegam em dia.
  limite: 'as consultas deste mês acabaram. O que parou de se atualizar volta no mês que vem.',
  parados: 'a Pluggy não consegue atualizar os investimentos, ou uma parte deles.',
};
/** Dependem só da pessoa, no site da Pluggy ou no app do banco. */
const DA_PESSOA: AvisoDeInvestimentos[] = ['sem-permissao', 'aprovar'];
const PEDEM_ATENCAO: Situacao[] = ['parada', 'autorizar', 'no-banco', 'falhou'];

const INTERVALO_MS = 60 * 60 * 1000;
/** Quem acabou de resolver o problema no site da Pluggy, ou de autorizar o banco, volta ao app em minutos. */
const INTERVALO_CURTO_MS = 60 * 1000;
/** Uma compra pode aparecer semanas depois, com a data em que foi feita. */
const DIAS_PARA_RELER = 90;
/** Falhas da chave ou do limite de pedidos: as outras contas falhariam igual. */
const FALHAS_DE_TODOS: FalhaDaPluggy['motivo'][] = ['chaves', 'vencida', 'desligado', 'muitos-pedidos'];

/** Sem `de`, é da conexão inteira. `semConta`: nenhuma conta dela entra no app, então ela só serve aos investimentos. `logo`: pode se resolver em minutos. */
type Problema = { conexaoId: number; texto: string; de?: 'compras' | 'investimentos'; semConta?: boolean; logo?: boolean };
type Busca = { em: number; problemas: Problema[] };
const guardada = async (repo: Repositorio) => JSON.parse((await repo.preferencia(BUSCA_DO_BANCO)) ?? 'null') as Busca | null;

/** Quando foi a última busca e o que impede as compras de chegar. */
export async function ultimaBusca(repo: Repositorio): Promise<{ em: number | null; problemas: string[] }> {
  const [ultima, ligadas, chaves] = await Promise.all([guardada(repo), repo.contasLigadas(), repo.chavesDaPluggy()]);
  const em = ultima?.em ?? null;
  // O backup leva as contas, mas não as chaves.
  if (ligadas.length > 0 && !chaves) return { em, problemas: ['Faltam as chaves da Pluggy neste aparelho, e as compras não chegam. Coloque de novo em Ajustes, Conexão com o banco.'] };
  const dasCompras = ultima?.problemas.filter((p) => p.de !== 'investimentos' && !p.semConta) ?? [];
  return { em, problemas: [...new Set(dasCompras.map((p) => p.texto))] };
}

/** O que impede os investimentos de chegar ou de se atualizar. */
export async function avisosDosInvestimentos(repo: Repositorio): Promise<string[]> {
  const [ultima, conexoes, chaves] = await Promise.all([guardada(repo), repo.conexoes(), repo.chavesDaPluggy()]);
  if (conexoes.length > 0 && !chaves) {
    return ['Faltam as chaves da Pluggy neste aparelho, e os valores do banco não se atualizam. Coloque de novo em Ajustes, Conexão com o banco.'];
  }
  return [...new Set(ultima?.problemas.filter((p) => p.de !== 'compras').map((p) => p.texto))];
}

async function buscar(repo: Repositorio, agora: number, deNovo: boolean): Promise<void> {
  const pluggy = new Pluggy(() => repo.chavesDaPluggy());
  const hoje = diaDeDate(new Date(agora));
  const [conexoes, ligadas] = await Promise.all([repo.conexoes(), repo.contasLigadas()]);
  const problemas: Busca['problemas'] = [];
  let respondeu = false;
  let parar = false;

  /** Um banco ou uma conta que falha não impede a leitura dos outros. `falha` é o que dizer dela, quando não é de todos. */
  async function tentar({ id, instituicao }: Conexao, tarefa: () => Promise<void>, de?: Problema['de'], falha?: string) {
    if (parar) return;
    try {
      await tarefa();
    } catch (e) {
      const motivo = e instanceof FalhaDaPluggy ? e.motivo : null;
      // Sem internet não há o que avisar depois: a próxima abertura tenta de novo.
      if (motivo === 'sem-rede' && !respondeu) throw e;
      respondeu = true;
      parar = motivo !== null && FALHAS_DE_TODOS.includes(motivo);
      const texto = falha && !parar ? falha : motivo ? (e as FalhaDaPluggy).message : 'Não deu para guardar as compras. Tente de novo.';
      problemas.push({ conexaoId: id, texto: `${instituicao}: ${texto}`, de: parar ? undefined : de });
    }
  }

  // Primeiro os bancos que mandam compras: uma falha de todos aparece no primeiro da vez, e o Resumo só mostra a de quem tem conta ligada.
  const semConta = ({ id }: Conexao) => Number(!ligadas.some((l) => l.conexaoId === id));
  for (const conexao of [...conexoes].sort((a, b) => semConta(a) - semConta(b))) {
    const { id: conexaoId, itemId, instituicao } = conexao;
    const avisar = (texto: string, de?: Problema['de'], logo?: boolean) => problemas.push({ conexaoId, texto: `${instituicao}: ${texto}`, de, logo });
    const daConexao = ligadas.filter((l) => l.conexaoId === conexaoId);
    const mostra = async () => (await repo.posicoes()).filter((p) => p.conexaoId === conexaoId);
    let aviso = null as AvisoDeInvestimentos | null;
    await tentar(conexao, async () => {
      const { situacao, atualizadaEm, soAsCompras, investimentos } = await pluggy.conexao(itemId);
      respondeu = true;
      if (PEDEM_ATENCAO.includes(situacao)) avisar(`${SITUACOES[situacao]}.`, soAsCompras ? 'compras' : undefined);
      // Sem autorização, a Pluggy devolve listas vazias: pareceria que o banco apagou tudo.
      if (situacao === 'autorizar') return;
      const primeiraLeitura = situacao === 'atualizando' && !atualizadaEm;
      aviso = investimentos.aviso;
      const dadosDe = atualizadaEm?.toISOString() ?? null;
      const diaDosDados = atualizadaEm && diaDeDate(atualizadaEm);
      const comNovidade = daConexao.filter((l) => deNovo || l.lidaEm === null || l.lidaEm !== dadosDe || l.entradasDesde === '');
      const faltamInvestimentos = deNovo || conexao.investimentosLidosEm === null || conexao.investimentosLidosEm !== dadosDe;
      if (comNovidade.length === 0 && !faltamInvestimentos) return;
      const contas = await pluggy.contas(itemId);
      for (const { contaId, desde, lidaEm, entradasDesde } of comNovidade) {
        const conta = contas.find((c) => c.id === contaId);
        if (!conta) {
          avisar('uma conta que entrava no Centavo não aparece mais. Escolha de novo em Conexão com o banco.', 'compras');
          continue;
        }
        await tentar(conexao, async () => {
          const relerDesde = lidaEm ? somarDias(diaDeDate(new Date(lidaEm)), -DIAS_PARA_RELER) : desde;
          // Dois dias a mais: a Pluggy filtra em outro fuso, e o primeiro dia poderia vir pela metade.
          const inicio: Dia = somarDias(relerDesde > desde ? relerDesde : desde, -2);
          const transacoes = await pluggy.transacoes(contaId, inicio, conta.tipo === 'credito');
          // Na conta, o agendado vem como pendente, e no próprio dia ainda pode ser cancelado ou falhar.
          const jaFeitas = transacoes.filter((t) => conta.tipo === 'credito' || (t.pendente && diaDosDados ? t.data < diaDosDados : t.data <= hoje));
          const entramDe = entradasDesde === '' ? somarDias(periodoDoDia(hoje, regraDoCiclo(await repo.entradasFixas())).inicio, -FOLGA_DO_SALARIO) : entradasDesde;
          const queValem = jaFeitas.filter((t) => conta.tipo === 'credito' || t.tipo === 'gasto' || !entramDe || t.data >= entramDe);
          await repo.receberDoBanco(contaId, inicio, agrupar(queValem), dadosDe, entramDe);
        }, 'compras');
      }
      if (!faltamInvestimentos) return;
      const jaTem = await mostra();
      let chegaram = false;
      await tentar(conexao, async () => {
        const vindos = await pluggy.investimentos(itemId);
        chegaram = vindos.length > 0;
        if (vindos.length === 0 && !primeiraLeitura && jaTem.some((p) => p.contaId === null)) {
          avisar('desta vez, o banco não mandou os investimentos. Ficam os últimos valores.', 'investimentos');
        }
        const reservas = contas.flatMap(({ id, reservas: dela }) => (dela ? [{ contaId: id, reservas: dela }] : []));
        // Autorizado de novo, o banco dá outro código às contas. O cofrinho antigo só sai quando chega algum com o novo.
        const antigas = new Set(jaTem.flatMap(({ contaId }) => (contaId && !contas.some((c) => c.id === contaId) ? [contaId] : [])));
        await repo.receberPosicoes(conexao, {
          investimentos: vindos, reservas: reservas.length === 0 ? [] : [...reservas, ...[...antigas].map((contaId) => ({ contaId, reservas: [] }))],
          lidosEm: dadosDe, investimentosDe: investimentos.de && diaDeDate(investimentos.de), dadosDe: diaDosDados ?? hoje,
        });
      }, 'investimentos', `não deu para ler os investimentos agora. ${jaTem.length > 0 ? 'Ficam os últimos valores.' : 'O app tenta de novo sozinho.'}`);
      // Uma conexão pode ficar presa nesta situação com os dados já prontos.
      if (primeiraLeitura && !chegaram) avisar('a Pluggy ainda está lendo o banco. Volte em alguns minutos.', 'investimentos', true);
    });
    // Só depois de ler: a falta de aprovação também é avisada por um banco que acabou de mandar tudo.
    const temValores = aviso !== null && (await mostra()).length > 0;
    if (aviso && !(aviso === 'aprovar' && temValores)) {
      const complemento = aviso === 'parados' && temValores ? ' Os valores são os últimos que ela tem.' : '';
      avisar(`${DOS_INVESTIMENTOS[aviso]}${complemento}`, 'investimentos', DA_PESSOA.includes(aviso));
    }
  }
  if (ligadas.length > 0) await separarTransferencias(repo);
  // Durante a busca, a pessoa pode ter desligado um banco ou uma conta: o aviso dela não teria como sair depois.
  const [bancos, contas] = await Promise.all([repo.conexoes(), repo.contasLigadas()]);
  if (bancos.length === 0) return;
  const comConta = new Set(contas.map((l) => l.conexaoId));
  const servem = problemas.filter((p) => bancos.some((b) => b.id === p.conexaoId) && (p.de !== 'compras' || comConta.has(p.conexaoId)))
    .map((p): Problema => (comConta.has(p.conexaoId) ? p : { ...p, semConta: true }));
  await repo.guardarPreferencia(BUSCA_DO_BANCO, JSON.stringify({ em: agora, problemas: servem } satisfies Busca));
}

let emCurso: { repo: Repositorio; tarefa: Promise<void> } | null = null;

/**
 * Traz os investimentos e as compras novas, estas para a pessoa conferir. A Pluggy lê cada banco uma vez por dia, então sozinha a busca espera uma
 * hora entre uma e outra, e só baixa as compras quando há dados novos. `deNovo` é o pedido da pessoa.
 */
export async function buscarCompras(repo: Repositorio, deNovo = false): Promise<void> {
  const agora = Date.now();
  const [ultima, ligadas, chaves, conexoes] = await Promise.all([guardada(repo), repo.contasLigadas(), repo.chavesDaPluggy(), repo.conexoes()]);
  const faz = ultima ? agora - ultima.em : Infinity;
  // Um aviso dos investimentos pode durar meses, e não pode atrasar as compras de uma conta que acabou de ser ligada.
  const teveProblema = ultima?.problemas.some((p) => p.de !== 'investimentos') ?? false;
  const intervalo = ultima?.problemas.some((p) => p.logo) ? INTERVALO_CURTO_MS : INTERVALO_MS;
  const acabouDeBuscar = faz >= 0 && (teveProblema ? faz < INTERVALO_CURTO_MS : faz < intervalo && ligadas.every((l) => l.lidaEm));
  if (!chaves || conexoes.length === 0 || (acabouDeBuscar && !deNovo)) return;
  // Uma busca de antes de o app trancar não serve: ela não consegue mais gravar.
  if (emCurso?.repo === repo) {
    await emCurso.tarefa;
    // Ela pode ter começado antes de a pessoa escolher outra conta ou outro dia.
    return buscarCompras(repo, deNovo);
  }
  const nova = { repo, tarefa: buscar(repo, agora, deNovo).finally(() => { if (emCurso === nova) emCurso = null; }) };
  emCurso = nova;
  await nova.tarefa;
}
