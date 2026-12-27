import { competenciaDoDia, diasEntre, hoje, nomeDoMes, somarMeses, type Competencia, type Dia } from '@/dominio/datas';
import { formatarReais, type Centavos } from '@/dominio/dinheiro';
import { dividirParte, FOLGA_DO_SALARIO, podeSerSalario, quaseIgual, type Destino, type Fatura } from '@/dominio/entradas';
import { datasDaFatura, faturaDaCompra } from '@/dominio/fatura';
import { somarDias } from '@/dominio/periodo';
import { ehCpf, sinalDaEntrada, veioDe } from '@/dominio/textosDoBanco';
import { caiNaConta, entradasAConfirmar, entradasDoPeriodo, partes, type EntradaDoPeriodo, type Parte } from './panorama';
import { ehCartao, type Cartao, type CompraDoBanco, type EntradaFixa, type Repositorio } from './repositorio';

/** O que uma entrada do banco pode ser, além de dinheiro novo. */
export type Candidato =
  | { tipo: 'salario'; entrada: EntradaFixa; mes: Competencia; dia: Dia; valor: Centavos }
  /** `jaMarcado`: a pessoa registrou à mão antes de o banco mostrar, e somar de novo contaria duas vezes. */
  | { tipo: 'parte'; pessoaId: number; nome: string; destinos: Destino[]; jaMarcado: boolean; detalhe: string };

/** Dinheiro que entrou em uma conta. No crédito, receita é estorno. */
export const entrouNaConta = (c: { tipo: string; noCredito: boolean }) => c.tipo === 'receita' && !c.noCredito;
/** O que entrou e ainda não virou nada. */
export const emAberto = (c: CompraDoBanco) => entrouNaConta(c) && c.lancamentoId === null && c.parteDe === null;

/** O que foi marcado à mão bem antes de o dinheiro chegar era outro dinheiro, como o que veio em notas. */
const DIAS_DO_MARCADO = 45;
/** Quem deve 318,40 às vezes manda 300, ou 320. */
const FOLGA_DE_REDONDO = 0.1;

type DaPessoa = {
  id: number; nome: string; documentos: Set<string>;
  faltas: (Destino & { fechada: boolean })[];
  marcadas: (Destino & { dia: Dia })[];
  /** Onde fica o que ela mandar a mais. */
  aberta: Fatura | null;
  /** A primeira fatura que o app acerta: quando abriu e quando venceu a anterior, que ela paga já com esta aberta. */
  primeira: { abertura: Dia; venceuAnterior: Dia } | null;
};

const soma = (itens: { valor: Centavos }[]) => itens.reduce((total, { valor }) => total + valor, 0);

/** Quem pode ter mandado a parte de uma fatura, mesmo que já tenha saído da lista devendo. */
async function lerPessoas(repo: Repositorio, compras: CompraDoBanco[], hoje: Dia): Promise<DaPessoa[]> {
  const nomes = await repo.nomesDasPessoas();
  if (nomes.size === 0) return [];
  const [todas, recebidas, finais, meios, naLista] = await Promise.all([partes(repo, hoje), repo.partesRecebidas(), repo.donosDosFinais(), repo.meios(), repo.pessoas()]);
  return [...nomes].map(([id, nome]): DaPessoa => {
    const dela = todas.filter((p): p is Parte & { falta: Centavos } => p.pessoaId === id && p.falta !== null);
    const cartao = dela.at(-1)?.cartao ?? meios.find((m): m is Cartao => ehCartao(m) && finais.some((f) => f.donoId === id && f.meioId === m.id));
    const aberta = cartao ? { meioId: cartao.id, competencia: faturaDaCompra(hoje, cartao.ciclo) } : null;
    const faturas = [...dela, ...(cartao ? [{ cartao, competencia: aberta!.competencia }] : [])];
    return {
      id, nome, documentos: new Set(compras.flatMap((c) => (c.parteDe === id && ehCpf(c.documento) ? [c.documento!] : []))),
      // As próximas parcelas só faltam quando a fatura delas abrir.
      faltas: dela.filter((p) => p.falta > 0 && p.competencia <= faturaDaCompra(hoje, p.cartao.ciclo)).map((p) => ({ meioId: p.cartao.id, competencia: p.competencia, valor: p.falta, fechada: p.fechada })),
      marcadas: dela.flatMap((p) => {
        const explicado = soma(recebidas.filter((r) => r.pessoaId === id && r.meioId === p.cartao.id && r.competencia === p.competencia));
        const valor = p.recebido - explicado;
        return valor > 0 ? [{ meioId: p.cartao.id, competencia: p.competencia, valor, dia: [p.marcadoEm ?? '', datasDaFatura(p.competencia, p.cartao.ciclo).vencimento].sort()[1]! }] : [];
      }),
      aberta: naLista.some((p) => p.id === id) || dela.length > 0 ? aberta : null,
      primeira: faturas.map(({ competencia, cartao: { ciclo } }) => ({
        abertura: datasDaFatura(competencia, ciclo).abertura, venceuAnterior: datasDaFatura(somarMeses(competencia, -1), ciclo).vencimento,
      })).sort((a, b) => (a.abertura < b.abertura ? -1 : 1))[0] ?? null,
    };
  });
}

/** Faturas de antes do cadastro não têm o que acertar, e o que foi mandado para elas só fica fora da sobra. */
function comoParte(p: DaPessoa, { dia, valor }: CompraDoBanco): Candidato {
  const eraAntes = !p.primeira || dia < p.primeira.abertura || (dia <= p.primeira.venceuAnterior && !p.faltas.some((f) => quaseIgual(f.valor, valor)));
  const destinos = eraAntes ? [] : dividirParte(valor, p.faltas, p.aberta);
  const falta = soma(p.faltas);
  const [uma, ...outras] = p.faltas;
  // Também o que for para uma fatura que ainda está aberta: ela pode aumentar até fechar.
  const adiantado = p.aberta && `adiantado na fatura de ${nomeDoMes(p.aberta.competencia)}`;
  const detalhe = !p.primeira ? `O app ainda não tem compras de ${p.nome}. Só fica fora da sobra`
    : destinos.length === 0 ? 'Já estava acertado. Só fica fora da sobra'
      : !uma ? `Fica ${adiantado}`
        : `Falta${falta >= 200 ? 'm' : ''} ${formatarReais(falta)}${valor > falta && !quaseIgual(valor, falta) ? `. O resto fica ${adiantado ?? 'só fora da sobra'}`
          : outras.length > 0 ? ` em ${p.faltas.length} faturas` : ` em ${nomeDoMes(uma.competencia)}`}`;
  return { tipo: 'parte', pessoaId: p.id, nome: p.nome, destinos, jaMarcado: false, detalhe };
}

const marcadasPerto = (p: DaPessoa, { dia }: CompraDoBanco) => p.marcadas.filter((m) => m.dia >= somarDias(dia, -DIAS_DO_MARCADO));

function comoJaMarcado(p: DaPessoa, compra: CompraDoBanco): Candidato {
  const marcadas = marcadasPerto(p, compra);
  const destinos = dividirParte(compra.valor, marcadas, null);
  const onde = marcadas.length === 1 ? ` em ${nomeDoMes(marcadas[0]!.competencia)}` : '';
  return { tipo: 'parte', pessoaId: p.id, nome: p.nome, destinos, jaMarcado: true, detalhe: `Você já marcou ${formatarReais(soma(marcadas))}${onde}` };
}

/** O que ela mandou pode já estar marcado à mão, ou ser o que falta. Quando servem os dois, quem sabe é a pessoa. */
function daMesmaPessoa(p: DaPessoa, compra: CompraDoBanco, todas: boolean): Candidato[] {
  const { valor } = compra;
  const marcado = soma(marcadasPerto(p, compra));
  const jaMarcou = marcado > 0 && valor * (1 - FOLGA_DE_REDONDO) <= marcado;
  const passa = valor > marcado && !quaseIgual(valor, marcado);
  return [...(jaMarcou ? [comoJaMarcado(p, compra)] : []), ...(todas || !jaMarcou || passa || p.faltas.length > 0 ? [comoParte(p, compra)] : [])];
}

function candidatosAParte(compra: CompraDoBanco, pessoas: DaPessoa[]): { certo: boolean; candidatos: Candidato[] } {
  const { descricao, documento, valor } = compra;
  const porConta = pessoas.map((p) => ({ p, certo: veioDe(p.nome, descricao) || (ehCpf(documento) && p.documentos.has(documento!)) }));
  const certo = porConta.some((c) => c.certo);
  // Uma empresa não divide a fatura. E quem já se sabe quem é não vira candidato a ser outro.
  const deOutro = documento !== null && !ehCpf(documento);
  const candidatos = porConta.flatMap(({ p, certo: eh }) => {
    if (eh) return daMesmaPessoa(p, compra, false);
    if (certo || deOutro || (ehCpf(documento) && p.documentos.size > 0)) return [];
    const chega = (falta: Centavos) => falta > 0 && valor >= falta * (1 - FOLGA_DE_REDONDO) && (valor <= falta || quaseIgual(valor, falta));
    const marcadas = marcadasPerto(p, compra);
    const jaMarcou = marcadas.length > 0 && [soma(marcadas), ...marcadas.map((m) => m.valor)].some((v) => quaseIgual(v, valor));
    const deve = [soma(p.faltas.filter((f) => f.fechada)), ...p.faltas.map((f) => f.valor)].some(chega);
    return [...(jaMarcou ? [comoJaMarcado(p, compra)] : []), ...(deve ? [comoParte(p, compra)] : [])];
  });
  return { certo, candidatos };
}

type LerCandidatos = {
  de: (compra: CompraDoBanco) => Candidato[];
  /** A pessoa disse de quem é, mesmo que o app não desconfiasse. */
  daPessoa: (compra: CompraDoBanco, pessoaId: number) => Candidato[];
};

/** O que cada entrada pode ser. Lê tudo de uma vez, porque a lista pode ter dezenas. */
export async function lerCandidatos(repo: Repositorio, compras: CompraDoBanco[], hoje: Dia): Promise<LerCandidatos> {
  if (!compras.some(emAberto)) return { de: () => [], daPessoa: () => [] };
  const [entradas, recebidas, descontos, pessoas] = await Promise.all([repo.entradasFixas(), repo.entradasRecebidas(), repo.descontosEmFolha(), lerPessoas(repo, compras, hoje)]);
  const previstas = (dia: Dia) => entradasDoPeriodo(entradas.filter(caiNaConta), recebidas, descontos,
    { mes: competenciaDoDia(dia), inicio: somarDias(dia, -FOLGA_DO_SALARIO), fim: somarDias(dia, FOLGA_DO_SALARIO + 1) }).filter((e) => e.lancamentoId === null && e.valor > 0);

  return {
    de(compra) {
      if (!emAberto(compra) || (compra.motivo !== null && !['propria', 'transferencia', 'talvez-guardado'].includes(compra.motivo))) return [];
      const { salario } = sinalDaEntrada(compra.descricao, compra.operacao);
      const { certo, candidatos } = salario || compra.motivo ? { certo: false, candidatos: [] } : candidatosAParte(compra, pessoas);
      if (certo) return candidatos;
      const distancia = (e: EntradaDoPeriodo) => Math.abs(diasEntre(e.dia, compra.dia));
      const salarios = previstas(compra.dia).filter((e) => podeSerSalario(compra.valor, e.valor, salario))
        .sort((a, b) => Math.abs(a.valor - compra.valor) - Math.abs(b.valor - compra.valor) || distancia(a) - distancia(b)).slice(0, 2);
      return [...salarios.map(({ entrada, mes, dia, valor }) => ({ tipo: 'salario' as const, entrada, mes, dia, valor })), ...candidatos];
    },
    daPessoa(compra, pessoaId) {
      const pessoa = pessoas.find((p) => p.id === pessoaId);
      return pessoa && emAberto(compra) ? daMesmaPessoa(pessoa, compra, true) : [];
    },
  };
}

const mesmaResposta = (a: Candidato, b: Candidato) => (a.tipo === 'salario' ? b.tipo === 'salario' && a.entrada.id === b.entrada.id && a.mes === b.mes
  : b.tipo === 'parte' && a.pessoaId === b.pessoaId && a.jaMarcado === b.jaMarcado && JSON.stringify(a.destinos) === JSON.stringify(b.destinos));

/** Grava a resposta "É este". Se outra resposta já mudou o que falta, a pessoa precisa ver de novo antes. */
export async function aceitar(repo: Repositorio, compra: CompraDoBanco, c: Candidato): Promise<void> {
  const { de, daPessoa } = await lerCandidatos(repo, await repo.comprasDoBanco(), hoje());
  const agora = [...de(compra), ...(c.tipo === 'parte' ? daPessoa(compra, c.pessoaId) : [])].find((outro) => mesmaResposta(outro, c));
  if (!agora) throw new Error('A lista mudou. Confira de novo antes de tocar.');
  await (agora.tipo === 'salario' ? repo.confirmarPeloBanco(agora.entrada, agora.mes, compra) : repo.receberParte(compra, agora.pessoaId, agora.destinos, agora.jaMarcado));
}

/** Em uma conta que o banco mostra, a pergunta espera o dinheiro aparecer lá, ou estes dias depois do previsto. */
const DIAS_DE_ESPERA = 3;

export type Prevista = EntradaDoPeriodo & {
  noBanco: CompraDoBanco | null;
  /** Já lançada como uma receita qualquer: sem dizer que é este salário, ela conta junto com a previsão. */
  jaLancada: { id: number; descricao: string; valor: Centavos; data: Dia } | null;
};

/** As do banco que esperam a pessoa. O salário que ele já mostra tem a própria pergunta no Resumo, e aqui contaria duas vezes. */
export async function quantasDoBanco(repo: Repositorio, previstas: Awaited<ReturnType<typeof previstasParaConfirmar>>): Promise<number> {
  return await repo.quantasParaConferir() - previstas.filter((p) => p.noBanco).length;
}

/** As entradas fixas que o Resumo pergunta se já caíram. */
export async function previstasParaConfirmar(repo: Repositorio, hoje: Dia): Promise<Prevista[]> {
  const previstas = await entradasAConfirmar(repo, hoje);
  if (previstas.length === 0) return [];
  const [compras, contas] = await Promise.all([repo.comprasDoBanco(), repo.contasLigadas()]);
  const [avulsas, candidatos] = await Promise.all([
    repo.receitasAvulsas(somarDias(previstas.map((p) => p.dia).sort()[0]!, -FOLGA_DO_SALARIO), hoje), lerCandidatos(repo, compras, hoje)]);
  const podeSer = compras.flatMap((compra) => (compra.situacao === 'nova' ? candidatos.de(compra) : []).flatMap((c) => (c.tipo === 'salario' ? [{ ...c, compra }] : [])));
  const usadas = new Set<number>();
  return previstas.flatMap((p): Prevista[] => {
    const perto = <T extends { valor: Centavos }>(a: T, b: T) => Math.abs(a.valor - p.valor) - Math.abs(b.valor - p.valor);
    const noBanco = podeSer.filter((c) => !usadas.has(c.compra.id) && c.entrada.id === p.entrada.id && c.mes === p.mes).map((c) => c.compra).sort(perto)[0] ?? null;
    if (noBanco) usadas.add(noBanco.id);
    const parecida = (l: { valor: Centavos; data: Dia; descricao: string }) => Math.abs(diasEntre(l.data, p.dia)) <= FOLGA_DO_SALARIO
      && (Math.abs(l.valor - p.valor) <= p.valor * 0.3 || sinalDaEntrada(l.descricao, null).salario === 'do-mes');
    const jaLancada = noBanco || !caiNaConta(p.entrada) ? null : avulsas.filter(parecida).sort(perto)[0] ?? null;
    const espera = !noBanco && !jaLancada && contas.some((c) => c.meioId === p.entrada.meioId) && diasEntre(p.dia, hoje) < DIAS_DE_ESPERA;
    return espera ? [] : [{ ...p, noBanco, jaLancada }];
  });
}
