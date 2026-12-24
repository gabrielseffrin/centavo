import { BUSCA_DO_BANCO, type Conexao, type Repositorio } from '@/dados/repositorio';
import { agrupar } from '@/dominio/comprasDoBanco';
import { diaDeDate, type Dia } from '@/dominio/datas';
import { somarDias } from '@/dominio/periodo';
import { FalhaDaPluggy, Pluggy, type Situacao } from './api';

export const SITUACOES: Record<Situacao, string> = {
  'em-dia': 'Em dia',
  parcial: 'A última atualização veio incompleta',
  parada: 'A Pluggy não atualiza este banco há mais de 3 dias',
  atualizando: 'Atualizando agora',
  autorizar: 'Precisa de uma nova autorização no site da Pluggy',
  'no-banco': 'O banco espera algo de você. Abra o app dele e veja se há o que autorizar ou aceitar',
  falhou: 'A última atualização falhou',
};
const PEDEM_ATENCAO: Situacao[] = ['parada', 'autorizar', 'no-banco', 'falhou'];

const INTERVALO_MS = 60 * 60 * 1000;
/** Quem acabou de resolver o problema no site da Pluggy volta ao app em minutos. */
const INTERVALO_COM_PROBLEMA_MS = 60 * 1000;
/** Uma compra pode aparecer semanas depois, com a data em que foi feita. */
const DIAS_PARA_RELER = 90;
/** Falhas da chave ou do limite de pedidos: as outras contas falhariam igual. */
const FALHAS_DE_TODOS: FalhaDaPluggy['motivo'][] = ['chaves', 'vencida', 'desligado', 'muitos-pedidos'];

type Busca = { em: number; problemas: { conexaoId: number; texto: string }[] };
const guardada = async (repo: Repositorio) => JSON.parse((await repo.preferencia(BUSCA_DO_BANCO)) ?? 'null') as Busca | null;

/** Quando foi a última busca e o que impede as compras de chegar. */
export async function ultimaBusca(repo: Repositorio): Promise<{ em: number | null; problemas: string[] }> {
  const [ultima, ligadas, chaves] = await Promise.all([guardada(repo), repo.contasLigadas(), repo.chavesDaPluggy()]);
  const em = ultima?.em ?? null;
  // O backup leva as contas, mas não as chaves.
  if (ligadas.length > 0 && !chaves) return { em, problemas: ['Faltam as chaves da Pluggy neste aparelho, e as compras não chegam. Coloque de novo em Ajustes, Conexão com o banco.'] };
  return { em, problemas: [...new Set(ultima?.problemas.map((p) => p.texto))] };
}

async function buscar(repo: Repositorio, agora: number, deNovo: boolean): Promise<void> {
  const pluggy = new Pluggy(() => repo.chavesDaPluggy());
  const hoje = diaDeDate(new Date(agora));
  const [conexoes, ligadas] = await Promise.all([repo.conexoes(), repo.contasLigadas()]);
  const problemas: Busca['problemas'] = [];
  let respondeu = false;
  let parar = false;

  /** Um banco ou uma conta que falha não impede a leitura dos outros. */
  async function tentar({ id, instituicao }: Conexao, tarefa: () => Promise<void>) {
    if (parar) return;
    try {
      await tarefa();
    } catch (e) {
      const motivo = e instanceof FalhaDaPluggy ? e.motivo : null;
      // Sem internet não há o que avisar depois: a próxima abertura tenta de novo.
      if (motivo === 'sem-rede' && !respondeu) throw e;
      respondeu = true;
      parar = motivo !== null && FALHAS_DE_TODOS.includes(motivo);
      problemas.push({ conexaoId: id, texto: `${instituicao}: ${motivo ? (e as FalhaDaPluggy).message : 'Não deu para guardar as compras. Tente de novo.'}` });
    }
  }

  for (const conexao of conexoes) {
    const { id: conexaoId, itemId, instituicao } = conexao;
    const avisar = (texto: string) => problemas.push({ conexaoId, texto: `${instituicao}: ${texto}` });
    const daConexao = ligadas.filter((l) => l.conexaoId === conexaoId);
    if (daConexao.length === 0) continue;
    await tentar(conexao, async () => {
      const { situacao, atualizadaEm } = await pluggy.conexao(itemId);
      respondeu = true;
      if (PEDEM_ATENCAO.includes(situacao)) avisar(`${SITUACOES[situacao]}.`);
      // Sem autorização, a Pluggy devolve listas vazias: pareceria que o banco apagou tudo.
      if (situacao === 'autorizar') return;
      const dadosDe = atualizadaEm?.toISOString() ?? null;
      const diaDosDados = atualizadaEm && diaDeDate(atualizadaEm);
      const comNovidade = daConexao.filter((l) => deNovo || l.lidaEm === null || l.lidaEm !== dadosDe);
      if (comNovidade.length === 0) return;
      const contas = await pluggy.contas(itemId);
      for (const { contaId, desde, lidaEm } of comNovidade) {
        const conta = contas.find((c) => c.id === contaId);
        if (!conta) {
          avisar('uma conta que entrava no Centavo não aparece mais. Escolha de novo em Conexão com o banco.');
          continue;
        }
        await tentar(conexao, async () => {
          const relerDesde = lidaEm ? somarDias(diaDeDate(new Date(lidaEm)), -DIAS_PARA_RELER) : desde;
          // Dois dias a mais: a Pluggy filtra em outro fuso, e o primeiro dia poderia vir pela metade.
          const inicio: Dia = somarDias(relerDesde > desde ? relerDesde : desde, -2);
          const transacoes = await pluggy.transacoes(contaId, inicio, conta.tipo === 'credito');
          // Na conta, o agendado vem como pendente, e no próprio dia ainda pode ser cancelado ou falhar.
          const jaFeitas = transacoes.filter((t) => conta.tipo === 'credito' || (t.pendente && diaDosDados ? t.data < diaDosDados : t.data <= hoje));
          await repo.receberDoBanco(contaId, inicio, agrupar(jaFeitas), dadosDe);
        });
      }
    });
  }
  // Durante a busca, a pessoa pode ter desligado um banco: o aviso dele não teria como sair depois.
  const aindaLigadas = new Set((await repo.contasLigadas()).map((l) => l.conexaoId));
  if (aindaLigadas.size === 0) return;
  await repo.guardarPreferencia(BUSCA_DO_BANCO, JSON.stringify({ em: agora, problemas: problemas.filter((p) => aindaLigadas.has(p.conexaoId)) } satisfies Busca));
}

let emCurso: { repo: Repositorio; tarefa: Promise<void> } | null = null;

/**
 * Traz as compras novas para a pessoa conferir. A Pluggy lê cada banco uma vez por dia, então sozinha a busca espera uma
 * hora entre uma e outra, e só baixa as compras quando há dados novos. `deNovo` é o pedido da pessoa.
 */
export async function buscarCompras(repo: Repositorio, deNovo = false): Promise<void> {
  const agora = Date.now();
  const [ultima, ligadas, chaves] = await Promise.all([guardada(repo), repo.contasLigadas(), repo.chavesDaPluggy()]);
  const faz = ultima ? agora - ultima.em : Infinity;
  const teveProblema = (ultima?.problemas.length ?? 0) > 0;
  const acabouDeBuscar = faz >= 0 && (teveProblema ? faz < INTERVALO_COM_PROBLEMA_MS : faz < INTERVALO_MS && ligadas.every((l) => l.lidaEm));
  if (!chaves || ligadas.length === 0 || (acabouDeBuscar && !deNovo)) return;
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
