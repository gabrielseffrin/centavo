import { competenciaDoDia, diaCompleto, hoje, somarMeses, type Competencia, type Dia } from '@/dominio/datas';
import { dividirEmParcelas, type Centavos } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra, type Ciclo } from '@/dominio/fatura';
import type { DadosDoRegistro, Registro, TipoDeInvestimento } from '@/dominio/investimento';
import type { FimDeSemana, Periodo } from '@/dominio/periodo';
import type { Banco } from './banco';

export type TipoDeMeio = 'credito' | 'conta' | 'dinheiro';
export type TipoDeLancamento = 'gasto' | 'receita';

export type Meio = { id: number; nome: string; criadoEm: Dia } & (
  | { tipo: 'credito'; ciclo: Ciclo }
  | { tipo: 'conta' | 'dinheiro'; ciclo: null }
);
export type Cartao = Extract<Meio, { tipo: 'credito' }>;

export type Categoria = { id: number; nome: string; icone: string; tipo: TipoDeLancamento };

export type DadosDoLancamento = {
  tipo: TipoDeLancamento;
  descricao: string;
  valor: Centavos;
  data: Dia;
  meioId: number;
  categoriaId: number | null;
  parcelas: number;
  ajusteFatura: number;
};

export type Lancamento = DadosDoLancamento & {
  id: number;
  meioNome: string;
  categoriaNome: string | null;
  categoriaIcone: string | null;
};

export type ItemDaFatura = {
  lancamentoId: number;
  descricao: string;
  data: Dia;
  valor: Centavos;
  numero: number;
  parcelas: number;
  categoriaIcone: string | null;
};

export type DadosDaEntradaFixa = {
  descricao: string;
  valor: Centavos;
  dia: number;
  fimDeSemana: FimDeSemana;
  meioId: number;
};
export type EntradaFixa = DadosDaEntradaFixa & { id: number; meioNome: string; criadoEm: Dia };
export type EntradaRecebida = { entradaId: number; mes: Competencia; lancamentoId: number; valor: Centavos };

export type MovimentoDoPeriodo = {
  sai: Centavos;
  /** Receitas que não vieram de uma entrada fixa. */
  entraAvulsa: Centavos;
  porCategoria: { id: number | null; nome: string; icone: string; total: Centavos }[];
};

export type DadosDoInvestimento = {
  nome: string;
  instituicao: string;
  tipo: TipoDeInvestimento;
  vencimento: Dia | null;
};
export type Investimento = DadosDoInvestimento & { id: number; registros: Registro[] };
/** O que já havia ao cadastrar. `aplicado` é null quando a pessoa não sabe quanto disso é rendimento. */
export type JaInvestido = { valor: Centavos; aplicado: Centavos | null };

type LinhaDeRegistro = Omit<Registro, 'total'> & { investimentoId: number; total: number };

type LinhaDeMeio = {
  id: number; nome: string; tipo: TipoDeMeio; criado_em: string;
  dia_fechamento: number | null; dia_vencimento: number | null;
};

const paraMeio = (l: LinhaDeMeio): Meio =>
  l.tipo === 'credito'
    ? {
        id: l.id, nome: l.nome, criadoEm: l.criado_em, tipo: 'credito',
        ciclo: { diaFechamento: l.dia_fechamento!, diaVencimento: l.dia_vencimento! },
      }
    : { id: l.id, nome: l.nome, criadoEm: l.criado_em, tipo: l.tipo, ciclo: null };

export const ehCartao = (meio: Meio): meio is Cartao => meio.tipo === 'credito';

const SELECT_LANCAMENTO = `
  SELECT l.id, l.tipo, l.descricao, l.valor_centavos AS valor, l.data, l.meio_id AS meioId,
         l.categoria_id AS categoriaId, l.quantidade_parcelas AS parcelas,
         l.ajuste_fatura AS ajusteFatura, m.nome AS meioNome,
         c.nome AS categoriaNome, c.icone AS categoriaIcone
  FROM lancamentos l
  JOIN meios m ON m.id = l.meio_id
  LEFT JOIN categorias c ON c.id = l.categoria_id`;

/** Receita no crédito é estorno: abate a fatura em vez de contar como dinheiro que entrou. */
const VALOR_COM_SINAL = `CASE l.tipo WHEN 'receita' THEN -p.valor_centavos ELSE p.valor_centavos END`;
const PESA_NA_SAIDA = `(l.tipo = 'gasto' OR m.tipo = 'credito')`;
/** O dia em que o dinheiro se move: o vencimento da fatura ou, fora do crédito, a própria data. */
const DIA_DO_DINHEIRO = `CASE m.tipo WHEN 'credito'
  THEN p.competencia || '-' || printf('%02d', MIN(m.dia_vencimento,
    CAST(strftime('%d', p.competencia || '-01', '+1 month', '-1 day') AS INTEGER)))
  ELSE l.data END`;
const PARCELAS_COM_MEIO = `FROM parcelas p
  JOIN lancamentos l ON l.id = p.lancamento_id
  JOIN meios m ON m.id = l.meio_id`;

const SELECT_ENTRADA_FIXA = `
  SELECT e.id, e.descricao, e.valor_centavos AS valor, e.dia, e.fim_de_semana AS fimDeSemana,
         e.meio_id AS meioId, m.nome AS meioNome, e.criado_em AS criadoEm
  FROM entradas_fixas e JOIN meios m ON m.id = e.meio_id`;

export class Repositorio {
  private fila: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly banco: Banco,
    private readonly aoMudar: () => void = () => {},
  ) {}

  /** Uma tarefa por vez: a conexão é única e o SQLite não aninha transações. */
  exclusivo<T>(tarefa: (banco: Banco) => Promise<T>): Promise<T> {
    const resultado = this.fila.then(() => tarefa(this.banco));
    this.fila = resultado.catch(() => {});
    return resultado;
  }

  private async escrever<T>(tarefa: (banco: Banco) => Promise<T>): Promise<T> {
    const valor = await this.exclusivo(async (banco) => {
      let resultado!: T;
      await banco.withTransactionAsync(async () => {
        resultado = await tarefa(banco);
      });
      return resultado;
    });
    this.aoMudar();
    return valor;
  }

  /** Espera a gravação em curso terminar antes de fechar. */
  async fechar(): Promise<void> {
    await this.exclusivo((banco) => banco.closeAsync());
  }

  // Meios de pagamento

  async meios(): Promise<Meio[]> {
    const linhas = await this.banco.getAllAsync<LinhaDeMeio>(
      `SELECT * FROM meios WHERE arquivado = 0
       ORDER BY CASE tipo WHEN 'credito' THEN 0 WHEN 'conta' THEN 1 ELSE 2 END, nome`, []);
    return linhas.map(paraMeio);
  }

  async meio(id: number): Promise<Meio | null> {
    const linha = await this.banco.getFirstAsync<LinhaDeMeio>('SELECT * FROM meios WHERE id = ?', [id]);
    return linha && paraMeio(linha);
  }

  criarMeio(nome: string, tipo: TipoDeMeio, ciclo: Ciclo | null): Promise<number> {
    return this.escrever(async (banco) => {
      const { lastInsertRowId } = await banco.runAsync(
        `INSERT INTO meios (nome, tipo, dia_fechamento, dia_vencimento, criado_em) VALUES (?, ?, ?, ?, ?)`,
        [nome, tipo, ciclo?.diaFechamento ?? null, ciclo?.diaVencimento ?? null, hoje()]);
      return lastInsertRowId;
    });
  }

  /** O ciclo novo vale para as próximas compras; as já lançadas ficam na fatura em que estão. */
  editarMeio(id: number, nome: string, ciclo: Ciclo | null): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('UPDATE meios SET nome = ?, dia_fechamento = ?, dia_vencimento = ? WHERE id = ?',
        [nome, ciclo?.diaFechamento ?? null, ciclo?.diaVencimento ?? null, id]);
    });
  }

  /** Quem já tem lançamentos só sai das listas, para o histórico continuar certo. */
  removerMeio(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      const uso = await banco.getFirstAsync(
        `SELECT 1 FROM lancamentos WHERE meio_id = ?1
         UNION ALL SELECT 1 FROM entradas_fixas WHERE meio_id = ?1 LIMIT 1`, [id]);
      await banco.runAsync(uso ? 'UPDATE meios SET arquivado = 1 WHERE id = ?' : 'DELETE FROM meios WHERE id = ?', [id]);
    });
  }

  // Categorias

  categorias(tipo?: TipoDeLancamento): Promise<Categoria[]> {
    return this.banco.getAllAsync<Categoria>(
      'SELECT id, nome, icone, tipo FROM categorias WHERE ?1 IS NULL OR tipo = ?1 ORDER BY id', [tipo ?? null]);
  }

  criarCategoria(nome: string, tipo: TipoDeLancamento): Promise<number> {
    return this.escrever(async (banco) => {
      const { lastInsertRowId } = await banco.runAsync(
        `INSERT INTO categorias (nome, icone, tipo) VALUES (?, 'pricetag-outline', ?)`, [nome, tipo]);
      return lastInsertRowId;
    });
  }

  removerCategoria(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM categorias WHERE id = ?', [id]);
    });
  }

  // Lançamentos

  lancamento(id: number): Promise<Lancamento | null> {
    return this.banco.getFirstAsync<Lancamento>(`${SELECT_LANCAMENTO} WHERE l.id = ?`, [id]);
  }

  lancamentosDoMes(competencia: Competencia): Promise<Lancamento[]> {
    return this.banco.getAllAsync<Lancamento>(
      `${SELECT_LANCAMENTO} WHERE l.data LIKE ? || '-%' ORDER BY l.data DESC, l.id DESC`, [competencia]);
  }

  /** Lembra o meio usado, na mesma gravação: o próximo lançamento começa com ele. */
  criarLancamento(dados: DadosDoLancamento): Promise<number> {
    return this.escrever(async (banco) => {
      const id = await this.inserirLancamento(banco, dados);
      await gravarPreferencia(banco, 'ultimo-meio', String(dados.meioId));
      return id;
    });
  }

  private async inserirLancamento(
    banco: Banco, dados: DadosDoLancamento, vinculo?: { entradaId: number; mes: Competencia },
  ): Promise<number> {
    const { lastInsertRowId } = await banco.runAsync(
      `INSERT INTO lancamentos
         (tipo, descricao, valor_centavos, data, meio_id, categoria_id, quantidade_parcelas, ajuste_fatura,
          entrada_fixa_id, entrada_fixa_mes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [dados.tipo, dados.descricao, dados.valor, dados.data, dados.meioId, dados.categoriaId,
        dados.parcelas, dados.ajusteFatura, vinculo?.entradaId ?? null, vinculo?.mes ?? null]);
    await this.gerarParcelas(banco, lastInsertRowId, dados);
    return lastInsertRowId;
  }

  editarLancamento(id: number, dados: DadosDoLancamento): Promise<void> {
    return this.escrever(async (banco) => {
      const antes = await banco.getFirstAsync<Lancamento>(`${SELECT_LANCAMENTO} WHERE l.id = ?`, [id]);
      if (!antes) throw new Error('Este lançamento não existe mais.');
      await banco.runAsync(
        `UPDATE lancamentos SET tipo = ?, descricao = ?, valor_centavos = ?, data = ?, meio_id = ?,
           categoria_id = ?, quantidade_parcelas = ?, ajuste_fatura = ? WHERE id = ?`,
        [dados.tipo, dados.descricao, dados.valor, dados.data, dados.meioId, dados.categoriaId,
          dados.parcelas, dados.ajusteFatura, id]);
      // Virou gasto ou estorno: deixa de ser o salário daquele mês.
      await banco.runAsync(
        `UPDATE lancamentos SET entrada_fixa_id = NULL, entrada_fixa_mes = NULL
         WHERE id = ? AND (tipo = 'gasto' OR meio_id IN (SELECT id FROM meios WHERE tipo = 'credito'))`, [id]);
      // Corrigir só o nome ou a categoria não pode mexer em fatura já fechada.
      const mudouACobranca = (['valor', 'data', 'meioId', 'parcelas', 'ajusteFatura'] as const)
        .some((campo) => antes[campo] !== dados[campo]);
      if (mudouACobranca) {
        await banco.runAsync('DELETE FROM parcelas WHERE lancamento_id = ?', [id]);
        await this.gerarParcelas(banco, id, dados);
      }
    });
  }

  removerLancamento(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM lancamentos WHERE id = ?', [id]);
    });
  }

  private async gerarParcelas(banco: Banco, id: number, dados: DadosDoLancamento): Promise<void> {
    const linha = await banco.getFirstAsync<LinhaDeMeio>('SELECT * FROM meios WHERE id = ?', [dados.meioId]);
    if (!linha) throw new Error('Escolha com o que você pagou.');
    const meio = paraMeio(linha);
    if (!ehCartao(meio) && dados.parcelas !== 1) throw new Error('Só compras no crédito podem ser parceladas.');
    const primeira = ehCartao(meio)
      ? faturaDaCompra(dados.data, meio.ciclo, dados.ajusteFatura)
      : competenciaDoDia(dados.data);
    for (const [i, valor] of dividirEmParcelas(dados.valor, dados.parcelas).entries()) {
      await banco.runAsync(
        'INSERT INTO parcelas (lancamento_id, numero, valor_centavos, competencia) VALUES (?, ?, ?, ?)',
        [id, i + 1, valor, somarMeses(primeira, i)]);
    }
  }

  // Faturas e resumo

  async totalDaFatura(meioId: number, fatura: Competencia): Promise<Centavos> {
    const linha = await this.banco.getFirstAsync<{ total: number }>(
      `SELECT COALESCE(SUM(${VALOR_COM_SINAL}), 0) AS total
       FROM parcelas p JOIN lancamentos l ON l.id = p.lancamento_id
       WHERE l.meio_id = ? AND p.competencia = ?`, [meioId, fatura]);
    return linha?.total ?? 0;
  }

  itensDaFatura(meioId: number, fatura: Competencia): Promise<ItemDaFatura[]> {
    return this.banco.getAllAsync<ItemDaFatura>(
      `SELECT l.id AS lancamentoId, l.descricao, l.data, ${VALOR_COM_SINAL} AS valor, p.numero,
              l.quantidade_parcelas AS parcelas, c.icone AS categoriaIcone
       FROM parcelas p
       JOIN lancamentos l ON l.id = p.lancamento_id
       LEFT JOIN categorias c ON c.id = l.categoria_id
       WHERE l.meio_id = ? AND p.competencia = ?
       ORDER BY l.data DESC, l.id DESC`, [meioId, fatura]);
  }

  /** Faturas que venceram antes de o cartão ser cadastrado aqui contam como pagas. */
  async faturaEstaPaga(cartao: Cartao, fatura: Competencia): Promise<boolean> {
    if (datasDaFatura(fatura, cartao.ciclo).vencimento < cartao.criadoEm) return true;
    const linha = await this.banco.getFirstAsync(
      'SELECT 1 FROM faturas_pagas WHERE meio_id = ? AND competencia = ?', [cartao.id, fatura]);
    return linha !== null;
  }

  marcarFatura(meioId: number, fatura: Competencia, paga: boolean): Promise<void> {
    return this.escrever(async (banco) => {
      if (paga) {
        await banco.runAsync('INSERT OR REPLACE INTO faturas_pagas (meio_id, competencia, paga_em) VALUES (?, ?, ?)',
          [meioId, fatura, hoje()]);
      } else {
        await banco.runAsync('DELETE FROM faturas_pagas WHERE meio_id = ? AND competencia = ?', [meioId, fatura]);
      }
    });
  }

  async movimentoDoPeriodo({ inicio, fim }: Periodo): Promise<MovimentoDoPeriodo> {
    const noPeriodo = `${DIA_DO_DINHEIRO} >= ? AND ${DIA_DO_DINHEIRO} < ?`;
    const limites = [inicio, fim];
    const totais = await this.banco.getFirstAsync<{ sai: number; entraAvulsa: number }>(
      `SELECT COALESCE(SUM(CASE WHEN ${PESA_NA_SAIDA} THEN ${VALOR_COM_SINAL} ELSE 0 END), 0) AS sai,
              COALESCE(SUM(CASE WHEN ${PESA_NA_SAIDA} OR l.entrada_fixa_id IS NOT NULL
                THEN 0 ELSE p.valor_centavos END), 0) AS entraAvulsa
       ${PARCELAS_COM_MEIO} WHERE ${noPeriodo}`, limites);
    const porCategoria = await this.banco.getAllAsync<MovimentoDoPeriodo['porCategoria'][number]>(
      `SELECT c.id, COALESCE(c.nome, 'Sem categoria') AS nome,
              COALESCE(c.icone, 'help-outline') AS icone, SUM(${VALOR_COM_SINAL}) AS total
       ${PARCELAS_COM_MEIO} LEFT JOIN categorias c ON c.id = l.categoria_id
       WHERE ${noPeriodo} AND ${PESA_NA_SAIDA}
       GROUP BY c.id ORDER BY total DESC`, limites);
    return { sai: totais?.sai ?? 0, entraAvulsa: totais?.entraAvulsa ?? 0, porCategoria };
  }

  /** O que já está comprometido, principalmente parcelas, dia a dia a partir de uma data. */
  saidasDesde(dia: Dia): Promise<{ dia: Dia; total: Centavos }[]> {
    return this.banco.getAllAsync(
      `SELECT ${DIA_DO_DINHEIRO} AS dia, SUM(${VALOR_COM_SINAL}) AS total
       ${PARCELAS_COM_MEIO} WHERE ${PESA_NA_SAIDA} AND ${DIA_DO_DINHEIRO} >= ?
       GROUP BY 1 ORDER BY 1`, [dia]);
  }

  // Salário e outras entradas fixas

  entradasFixas(): Promise<EntradaFixa[]> {
    return this.banco.getAllAsync<EntradaFixa>(`${SELECT_ENTRADA_FIXA} ORDER BY e.id`, []);
  }

  entradaFixa(id: number): Promise<EntradaFixa | null> {
    return this.banco.getFirstAsync<EntradaFixa>(`${SELECT_ENTRADA_FIXA} WHERE e.id = ?`, [id]);
  }

  criarEntradaFixa(dados: DadosDaEntradaFixa): Promise<number> {
    return this.escrever(async (banco) => {
      const { lastInsertRowId } = await banco.runAsync(
        `INSERT INTO entradas_fixas (descricao, valor_centavos, dia, fim_de_semana, meio_id, criado_em)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [dados.descricao, dados.valor, dados.dia, dados.fimDeSemana, dados.meioId, hoje()]);
      return lastInsertRowId;
    });
  }

  /** Meses já confirmados guardam o valor que caiu; a mudança vale para os que ainda são previsão. */
  editarEntradaFixa(id: number, dados: DadosDaEntradaFixa): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync(
        `UPDATE entradas_fixas SET descricao = ?, valor_centavos = ?, dia = ?, fim_de_semana = ?, meio_id = ?
         WHERE id = ?`,
        [dados.descricao, dados.valor, dados.dia, dados.fimDeSemana, dados.meioId, id]);
    });
  }

  removerEntradaFixa(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM entradas_fixas WHERE id = ?', [id]);
    });
  }

  entradasRecebidas(): Promise<EntradaRecebida[]> {
    return this.banco.getAllAsync<EntradaRecebida>(
      `SELECT entrada_fixa_id AS entradaId, entrada_fixa_mes AS mes, id AS lancamentoId, valor_centavos AS valor
       FROM lancamentos WHERE entrada_fixa_id IS NOT NULL`, []);
  }

  /** Transforma a previsão de um mês em lançamento. O índice único impede confirmar duas vezes. */
  confirmarEntrada(entrada: EntradaFixa, mes: Competencia, data: Dia): Promise<number> {
    return this.escrever(async (banco) => {
      const categoria = await banco.getFirstAsync<{ id: number }>(
        `SELECT id FROM categorias WHERE tipo = 'receita' ORDER BY nome = 'Salário' DESC, id LIMIT 1`, []);
      return this.inserirLancamento(banco, {
        tipo: 'receita', descricao: entrada.descricao, valor: entrada.valor, data, meioId: entrada.meioId,
        categoriaId: categoria?.id ?? null, parcelas: 1, ajusteFatura: 0,
      }, { entradaId: entrada.id, mes });
    });
  }

  // Investimentos

  async investimentos(): Promise<Investimento[]> {
    const [investimentos, registros] = await Promise.all([
      this.banco.getAllAsync<Omit<Investimento, 'registros'>>(
        'SELECT id, nome, instituicao, tipo, vencimento FROM investimentos ORDER BY id', []),
      this.banco.getAllAsync<LinhaDeRegistro>(
        `SELECT id, investimento_id AS investimentoId, tipo, data, valor_centavos AS valor, total
         FROM registros_de_investimento ORDER BY data, id`, []),
    ]);
    return investimentos.map((i) => ({
      ...i,
      registros: registros.filter((r) => r.investimentoId === i.id)
        .map(({ id, tipo, data, valor, total }) => ({ id, tipo, data, valor, total: total === 1 })),
    }));
  }

  async investimento(id: number): Promise<Investimento | null> {
    return (await this.investimentos()).find((i) => i.id === id) ?? null;
  }

  criarInvestimento(dados: DadosDoInvestimento, jaInvestido: JaInvestido | null): Promise<number> {
    return this.escrever(async (banco) => {
      const { lastInsertRowId: id } = await banco.runAsync(
        'INSERT INTO investimentos (nome, instituicao, tipo, vencimento, criado_em) VALUES (?, ?, ?, ?, ?)',
        [dados.nome, dados.instituicao, dados.tipo, dados.vencimento, hoje()]);
      if (jaInvestido) {
        const { valor, aplicado } = jaInvestido;
        await this.inserirRegistro(banco, id, { tipo: 'inicial', data: hoje(), valor: aplicado ?? valor, total: false });
        if (aplicado !== null && aplicado !== valor) {
          await this.inserirRegistro(banco, id, { tipo: 'atualizacao', data: hoje(), valor, total: false });
        }
      }
      return id;
    });
  }

  editarInvestimento(id: number, dados: DadosDoInvestimento): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('UPDATE investimentos SET nome = ?, instituicao = ?, tipo = ?, vencimento = ? WHERE id = ?',
        [dados.nome, dados.instituicao, dados.tipo, dados.vencimento, id]);
    });
  }

  removerInvestimento(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM investimentos WHERE id = ?', [id]);
    });
  }

  registrar(investimentoId: number, dados: DadosDoRegistro): Promise<number> {
    return this.escrever(async (banco) => {
      await this.conferirDia(banco, investimentoId, dados.data);
      return this.inserirRegistro(banco, investimentoId, dados);
    });
  }

  editarRegistro(id: number, { data, valor, total }: Omit<DadosDoRegistro, 'tipo'>): Promise<void> {
    return this.escrever(async (banco) => {
      const antes = await banco.getFirstAsync<{ investimentoId: number; tipo: string; data: Dia }>(
        'SELECT investimento_id AS investimentoId, tipo, data FROM registros_de_investimento WHERE id = ?', [id]);
      if (!antes) throw new Error('Este registro não existe mais.');
      // O ponto de partida não muda de dia: tudo o que veio depois conta a partir dele.
      const dia = antes.tipo === 'inicial' ? antes.data : data;
      await this.conferirDia(banco, antes.investimentoId, dia);
      await banco.runAsync('UPDATE registros_de_investimento SET data = ?, valor_centavos = ?, total = ? WHERE id = ?',
        [dia, valor, total ? 1 : 0, id]);
    });
  }

  removerRegistro(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync(`DELETE FROM registros_de_investimento WHERE id = ? AND tipo <> 'inicial'`, [id]);
    });
  }

  /** Quanto saiu da conta para investimentos, menos o que voltou. */
  async guardadoNoPeriodo({ inicio, fim }: Periodo): Promise<Centavos> {
    const linha = await this.banco.getFirstAsync<{ total: number }>(
      `SELECT COALESCE(SUM(CASE tipo WHEN 'aplicacao' THEN valor_centavos ELSE -valor_centavos END), 0) AS total
       FROM registros_de_investimento
       WHERE tipo IN ('aplicacao', 'resgate') AND data >= ? AND data < ?`, [inicio, fim]);
    return linha?.total ?? 0;
  }

  private async inserirRegistro(banco: Banco, investimentoId: number, dados: DadosDoRegistro): Promise<number> {
    const { lastInsertRowId } = await banco.runAsync(
      'INSERT INTO registros_de_investimento (investimento_id, tipo, data, valor_centavos, total) VALUES (?, ?, ?, ?, ?)',
      [investimentoId, dados.tipo, dados.data, dados.valor, dados.total ? 1 : 0]);
    return lastInsertRowId;
  }

  /** Um movimento anterior ao valor inicial já está dentro dele: contaria duas vezes. */
  private async conferirDia(banco: Banco, investimentoId: number, dia: Dia): Promise<void> {
    if (dia > hoje()) throw new Error('A data não pode ser no futuro.');
    const inicial = await banco.getFirstAsync<{ data: Dia }>(
      `SELECT data FROM registros_de_investimento WHERE investimento_id = ? AND tipo = 'inicial'`, [investimentoId]);
    if (inicial && dia < inicial.data) {
      throw new Error(`O valor inicial é de ${diaCompleto(inicial.data)}. O que veio antes já está dentro dele.`);
    }
  }

  // Preferências

  async preferencia(chave: string): Promise<string | null> {
    const linha = await this.banco.getFirstAsync<{ valor: string }>(
      'SELECT valor FROM preferencias WHERE chave = ?', [chave]);
    return linha?.valor ?? null;
  }

  guardarPreferencia(chave: string, valor: string): Promise<void> {
    return this.escrever((banco) => gravarPreferencia(banco, chave, valor));
  }
}

async function gravarPreferencia(banco: Banco, chave: string, valor: string): Promise<void> {
  await banco.runAsync('INSERT OR REPLACE INTO preferencias (chave, valor) VALUES (?, ?)', [chave, valor]);
}
