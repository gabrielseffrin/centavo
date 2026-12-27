import { ficaDeFora, mesmoNome, mesmoValor, type CompraGravada } from './comprasDoBanco';

type ComLancamento = CompraGravada & {
  lancamentoId: number | null;
  /** Pode ser outro cartão, se a pessoa mudou ao lançar. */
  meioDoLancado: number | null;
  donoDoLancado: number | null;
  /** Escolhido à mão. */
  donoEscolhido: boolean;
};

const noApp = (c: ComLancamento) => c.lancamentoId !== null || c.situacao === 'nova';
const donoDe = (c: ComLancamento) => (c.lancamentoId === null ? c.donoDoFinal ?? null : c.donoDoLancado);
const meioDe = (c: ComLancamento) => c.meioDoLancado ?? c.meioId;
/** A pendente e a cobrada da mesma compra podem estar ligadas a um lançamento só. */
const qual = (c: ComLancamento) => (c.lancamentoId === null ? `compra ${c.id}` : `lançamento ${c.lancamentoId}`);

type Devolvida = { donoId: number | null; lancamentoId: number | null };

/**
 * A compra de cada devolução, e de quem ela é: de quem comprou. O banco pode mostrá-la no cartão do titular, e sem isto quem usa o adicional
 * continuaria devendo o que já devolveu. Só traz as que têm uma compra correspondente; as outras são de quem é o final.
 */
export function comprasDevolvidas(compras: ComLancamento[]): Map<number, Devolvida> {
  const gastos = compras.filter((c) => c.tipo === 'gasto' && c.noCredito && noApp(c));
  const devolucoes = compras.filter((c) => c.tipo === 'receita' && c.noCredito && !ficaDeFora(c.motivo))
    .sort((a, b) => a.dia.localeCompare(b.dia) || a.id - b.id);

  const donos = new Map<number, Devolvida>();
  // Cada compra só é devolvida uma vez.
  const devolvidas = new Set<string>();
  const prontas = new Map<string, Devolvida>();
  function procurar(d: ComLancamento, soDaPropria: boolean) {
    const pronta = prontas.get(qual(d));
    if (pronta !== undefined) { donos.set(d.id, pronta); return; }
    const doMesmoFinal = (c: ComLancamento) => d.final !== null && c.final === d.final;
    const daPropria = (c: ComLancamento) => (d.donoEscolhido ? donoDe(c) === d.donoDoLancado
      : doMesmoFinal(c) || (Boolean(d.donoDoFinal) && donoDe(c) === d.donoDoFinal));
    const diferenca = (c: ComLancamento) => Math.abs(c.valor - d.valor);
    // O nome por último: limpar os dois é, de longe, o que mais pesa.
    const [comprada] = gastos.filter((c) => mesmoValor(c.valor, d.valor, c.parcelas) && meioDe(c) === meioDe(d) && c.dia <= d.dia
        && !devolvidas.has(qual(c)) && (!soDaPropria || daPropria(c)) && mesmoNome(c.descricao, d.descricao))
      .sort((a, b) => Number(doMesmoFinal(b)) - Number(doMesmoFinal(a)) || diferenca(a) - diferenca(b) || b.dia.localeCompare(a.dia) || b.id - a.id);
    if (!comprada) return;
    devolvidas.add(qual(comprada));
    const devolvida = { donoId: donoDe(comprada), lancamentoId: comprada.lancamentoId };
    prontas.set(qual(d), devolvida);
    donos.set(d.id, devolvida);
  }
  // A que ficou de fora do app só leva a compra que sobrar.
  for (const daVez of [devolucoes.filter(noApp), devolucoes.filter((d) => !noApp(d))]) {
    // Primeiro cada uma com a compra da própria pessoa, ou a do titular levaria a do adicional, que também devolveu.
    for (const d of daVez) procurar(d, true);
    // A do adicional não vai para o titular, e a escolhida à mão não gasta a compra de outra pessoa.
    for (const d of daVez) if (!donos.has(d.id) && !d.donoEscolhido && !d.donoDoFinal) procurar(d, false);
  }
  return donos;
}

/** De quem é cada devolução que tem uma compra correspondente. */
export const donosDasDevolucoes = (compras: ComLancamento[]): Map<number, number | null> =>
  new Map([...comprasDevolvidas(compras)].map(([id, { donoId }]) => [id, donoId]));
