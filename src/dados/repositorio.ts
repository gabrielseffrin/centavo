import { competenciaDoDia, diaCompleto, hoje, somarMeses, type Competencia, type Dia } from '@/dominio/datas';
import { dividirEmParcelas, type Centavos } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra, type Ciclo } from '@/dominio/fatura';
import type { DadosDoRegistro, Registro, TipoDeInvestimento } from '@/dominio/investimento';
import { semAcento } from '@/dominio/nota/palavras';
import { diaDoPagamento, mesDoDesconto, type FimDeSemana, type Periodo, type Recebido, type RegraDePagamento } from '@/dominio/periodo';
import type { Chaves } from '@/pluggy/api';
import type { Banco } from './banco';

export type TipoDeMeio = 'credito' | 'conta' | 'dinheiro' | 'vale' | 'convenio';
export type TipoDeLancamento = 'gasto' | 'receita';

export type Meio = { id: number; nome: string; criadoEm: Dia } & (
  | { tipo: 'credito'; ciclo: Ciclo }
  | { tipo: 'conta' | 'dinheiro' | 'vale'; ciclo: null }
  | { tipo: 'convenio'; ciclo: null; desconto: Desconto }
);
export type Cartao = Extract<Meio, { tipo: 'credito' }>;
export type Convenio = Extract<Meio, { tipo: 'convenio' }>;

/** Como o convênio é descontado em folha. Cada pessoa responde isto em Ajustes. */
export type Desconto = {
  /** Falso quando a folha é de outra pessoa: a compra fica só no histórico. */
  doMeuSalario: boolean;
  /** Null enquanto não há salário cadastrado. */
  entradaId: number | null;
  /** O dia em que a empresa fecha a folha, se a pessoa souber. */
  diaFechamento: number | null;
};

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

/** O que só a foto do papel traz, e que fica gravado com o lançamento. `loja` é o nome lido, que a pessoa pode ter trocado. */
export type DadosDaNota = { cnpj: string | null; loja: string | null; finalDoCartao: string | null };

export type CompraAnterior = Pick<DadosDoLancamento, 'descricao' | 'categoriaId' | 'meioId'>;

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
export type EntradaFixa = DadosDaEntradaFixa & {
  id: number; meioNome: string; meioTipo: TipoDeMeio; meioCriadoEm: Dia; criadoEm: Dia;
};
/** Um banco autorizado no site da Pluggy. `itemId` é o código que ela dá a cada um. */
export type Conexao = { id: number; itemId: string; instituicao: string };

export type EntradaRecebida = Recebido & { entradaId: number; lancamentoId: number; valor: Centavos };

export type TotalDaCategoria = { id: number | null; nome: string; icone: string; total: Centavos };
export type MovimentoDoPeriodo = {
  sai: Centavos;
  /** Receitas que não vieram de uma entrada fixa. */
  entraAvulsa: Centavos;
  /** Gasto com o saldo do vale: aparece nas categorias, mas não sai do salário. */
  noVale: Centavos;
  porCategoria: TotalDaCategoria[];
};
/**
 * A fatura ou, no convênio, o mês do salário em que uma parcela está. `descontadaEm` só existe se o
 * salário que a pagou já foi removido.
 */
export type Cobranca = { entradaId: number | null; mes: Competencia; descontadaEm: Dia | null };
export type DescontoEmFolha = TotalDaCategoria & Cobranca;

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
  id: number; nome: string; tipo: 'credito' | 'conta' | 'dinheiro'; criado_em: string;
  dia_fechamento: number | null; dia_vencimento: number | null;
  modalidade: 'vale' | 'convenio' | null;
  desconto: 'meu' | 'outro' | null; desconto_entrada_id: number | null; desconto_fechamento: number | null;
};

/** `dia` e `fimDeSemana` são do salário em que a parcela está, e nulos se ela não está em nenhum. */
type ParcelaEmFolha = {
  id: number; compra: number; numero: number; mes: Competencia; entradaId: number | null; paga: number;
  dia: number | null; fimDeSemana: FimDeSemana; data: Dia; ajusteFatura: number;
};

function paraMeio(l: LinhaDeMeio): Meio {
  const comum = { id: l.id, nome: l.nome, criadoEm: l.criado_em };
  if (l.tipo === 'credito') {
    return { ...comum, tipo: 'credito', ciclo: { diaFechamento: l.dia_fechamento!, diaVencimento: l.dia_vencimento! } };
  }
  if (l.modalidade === 'convenio') {
    return {
      ...comum, tipo: 'convenio', ciclo: null,
      desconto: { doMeuSalario: l.desconto === 'meu', entradaId: l.desconto_entrada_id, diaFechamento: l.desconto_fechamento },
    };
  }
  return { ...comum, tipo: l.modalidade ?? l.tipo, ciclo: null };
}

export const ehCartao = (meio: Meio): meio is Cartao => meio.tipo === 'credito';
export const ehConvenio = (meio: Meio): meio is Convenio => meio.tipo === 'convenio';
/** Onde o salário pode cair. */
export const ehConta = (meio: Meio) => meio.tipo === 'conta' || meio.tipo === 'dinheiro';
/** Só o que é cobrado depois pode ser dividido ou passar para o mês seguinte. */
export const cobraDepois = (meio: Meio) => ehCartao(meio) || ehConvenio(meio);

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
/** O vale tem saldo próprio, e o convênio já vem descontado do salário: nenhum dos dois sai da conta. */
const PESA_NA_SAIDA = `(m.modalidade IS NULL AND (l.tipo = 'gasto' OR m.tipo = 'credito'))`;
const GASTO_NO_VALE = `(m.modalidade IS 'vale' AND l.tipo = 'gasto')`;
/** O dia em que o dinheiro se move: o vencimento da fatura ou, fora do crédito, a própria data. */
const DIA_DO_DINHEIRO = `CASE m.tipo WHEN 'credito'
  THEN p.competencia || '-' || printf('%02d', MIN(m.dia_vencimento,
    CAST(strftime('%d', p.competencia || '-01', '+1 month', '-1 day') AS INTEGER)))
  ELSE l.data END`;
const PARCELAS_COM_MEIO = `FROM parcelas p
  JOIN lancamentos l ON l.id = p.lancamento_id
  JOIN meios m ON m.id = l.meio_id`;
const CATEGORIA_COM_TOTAL = `c.id, COALESCE(c.nome, 'Sem categoria') AS nome,
  COALESCE(c.icone, 'help-outline') AS icone, SUM(${VALOR_COM_SINAL}) AS total`;

const SELECT_ENTRADA_FIXA = `
  SELECT e.id, e.descricao, e.valor_centavos AS valor, e.dia, e.fim_de_semana AS fimDeSemana,
         e.meio_id AS meioId, m.nome AS meioNome, COALESCE(m.modalidade, m.tipo) AS meioTipo,
         m.criado_em AS meioCriadoEm, e.criado_em AS criadoEm
  FROM entradas_fixas e JOIN meios m ON m.id = e.meio_id`;

/** O pagamento seguinte já veio. Mesmo que ninguém tenha confirmado este, ele não tem mais o que descontar. */
const jaEncerrou = (mes: Competencia, salario: RegraDePagamento) => diaDoPagamento(somarMeses(mes, 1), salario) <= hoje();

const ULTIMO_CONVENIO = `SELECT * FROM meios WHERE modalidade = 'convenio' ORDER BY arquivado, id DESC LIMIT 1`;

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
       ORDER BY CASE COALESCE(modalidade, tipo) WHEN 'credito' THEN 0 WHEN 'conta' THEN 1
         WHEN 'vale' THEN 2 WHEN 'convenio' THEN 3 ELSE 4 END, nome`, []);
    return linhas.map(paraMeio);
  }

  async meio(id: number): Promise<Meio | null> {
    const linha = await this.banco.getFirstAsync<LinhaDeMeio>('SELECT * FROM meios WHERE id = ?', [id]);
    return linha && paraMeio(linha);
  }

  /** `saldo` é o que já havia no vale ao cadastrar. */
  criarMeio(nome: string, tipo: Exclude<TipoDeMeio, 'convenio'>, ciclo: Ciclo | null, saldo: Centavos = 0): Promise<number> {
    return this.escrever(async (banco) => {
      const vale = tipo === 'vale';
      const { lastInsertRowId } = await banco.runAsync(
        `INSERT INTO meios (nome, tipo, modalidade, dia_fechamento, dia_vencimento, criado_em) VALUES (?, ?, ?, ?, ?, ?)`,
        [nome, vale ? 'conta' : tipo, vale ? 'vale' : null, ciclo?.diaFechamento ?? null, ciclo?.diaVencimento ?? null, hoje()]);
      if (vale && saldo > 0) {
        await this.inserirLancamento(banco, {
          tipo: 'receita', descricao: 'Saldo inicial', valor: saldo, data: hoje(), meioId: lastInsertRowId,
          categoriaId: null, parcelas: 1, ajusteFatura: 0,
        });
      }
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

  /** Quem já tem lançamentos só sai das listas, para o histórico continuar certo. O convênio guarda a configuração. */
  removerMeio(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync(
        `DELETE FROM entradas_fixas WHERE meio_id IN (SELECT id FROM meios WHERE id = ? AND modalidade = 'vale')`, [id]);
      const uso = await banco.getFirstAsync(
        `SELECT 1 FROM lancamentos WHERE meio_id = ?1
         UNION ALL SELECT 1 FROM entradas_fixas WHERE meio_id = ?1
         UNION ALL SELECT 1 FROM meios WHERE id = ?1 AND modalidade = 'convenio' LIMIT 1`, [id]);
      await banco.runAsync(uso ? 'UPDATE meios SET arquivado = 1 WHERE id = ?' : 'DELETE FROM meios WHERE id = ?', [id]);
    });
  }

  /** O que resta em cada vale. O que veio antes do cadastro já está dentro do saldo inicial. */
  saldosDosVales(): Promise<{ meioId: number; saldo: Centavos }[]> {
    return this.banco.getAllAsync(
      `SELECT m.id AS meioId,
              COALESCE(SUM(CASE l.tipo WHEN 'receita' THEN l.valor_centavos ELSE -l.valor_centavos END), 0) AS saldo
       FROM meios m LEFT JOIN lancamentos l ON l.meio_id = m.id AND l.data >= m.criado_em
       WHERE m.modalidade = 'vale' GROUP BY m.id`, []);
  }

  /** O convênio em uso ou, se foi desligado, o último que houve. */
  async convenio(): Promise<{ convenio: Convenio; ligado: boolean } | null> {
    const linha = await this.banco.getFirstAsync<LinhaDeMeio & { arquivado: number }>(ULTIMO_CONVENIO, []);
    const convenio = linha && paraMeio(linha);
    return convenio && ehConvenio(convenio) ? { convenio, ligado: linha.arquivado === 0 } : null;
  }

  /**
   * Há um convênio só. Desligar é o mesmo que remover o meio; ligar de novo traz de volta o que
   * estava arquivado, com o histórico.
   */
  salvarConvenio(nome: string, { doMeuSalario, entradaId, diaFechamento }: Desconto): Promise<number> {
    return this.escrever(async (banco) => {
      const antes = await banco.getFirstAsync<LinhaDeMeio>(ULTIMO_CONVENIO, []);
      const desconto = [doMeuSalario ? 'meu' : 'outro', doMeuSalario ? entradaId : null, diaFechamento];
      if (!antes) {
        const { lastInsertRowId } = await banco.runAsync(
          `INSERT INTO meios (nome, tipo, modalidade, desconto, desconto_entrada_id, desconto_fechamento, criado_em)
           VALUES (?, 'conta', 'convenio', ?, ?, ?, ?)`, [nome, ...desconto, hoje()]);
        return lastInsertRowId;
      }
      await banco.runAsync(
        `UPDATE meios SET nome = ?, desconto = ?, desconto_entrada_id = ?, desconto_fechamento = ?, arquivado = 0
         WHERE id = ?`, [nome, ...desconto, antes.id]);
      // Se o salário que pagava foi removido, as compras esperavam por este: nada do que ele já pagou as incluía.
      await this.refazerDescontos(banco, antes.id, antes.desconto === 'meu' && antes.desconto_entrada_id === null);
      return antes.id;
    });
  }

  /** A regra nova vale para o que ainda vai ser descontado. O que já saiu de um salário recebido não volta. */
  private async refazerDescontos(banco: Banco, meioId: number, esperavam = false): Promise<void> {
    const linha = await banco.getFirstAsync<LinhaDeMeio>('SELECT * FROM meios WHERE id = ?', [meioId]);
    const parcelas = await banco.getAllAsync<ParcelaEmFolha>(
      `SELECT p.id, p.lancamento_id AS compra, p.numero, p.competencia AS mes, p.descontada_de AS entradaId,
              e.dia, e.fim_de_semana AS fimDeSemana, l.data, l.ajuste_fatura AS ajusteFatura,
              p.descontada_em IS NOT NULL OR EXISTS (SELECT 1 FROM lancamentos salario
                WHERE salario.entrada_fixa_id = p.descontada_de AND salario.entrada_fixa_mes = p.competencia) AS paga
       FROM parcelas p JOIN lancamentos l ON l.id = p.lancamento_id LEFT JOIN entradas_fixas e ON e.id = p.descontada_de
       WHERE l.meio_id = ? ORDER BY p.lancamento_id, p.numero`, [meioId]);
    const pagas = parcelas.filter((p) => p.paga);
    const refeitas: Pick<ParcelaEmFolha, 'compra' | 'mes'>[] = [];
    for (const { id, compra, numero, mes: estava, dia, fimDeSemana, data, ajusteFatura } of parcelas.filter((p) => !p.paga)) {
      const { primeira, descontadaDe, recebidos } = await this.cobranca(banco, paraMeio(linha!), { data, ajusteFatura });
      const esperava = esperavam || (dia !== null && !jaEncerrou(estava, { dia, fimDeSemana }));
      // O que ainda era esperado não estava no salário que já caiu: sai do próximo. E cada parcela sai de um mês.
      const naoCabe = (mes: Competencia) => (esperava && recebidos.some((r) => r.mes === mes))
        || pagas.some((p) => p.compra === compra && p.entradaId === descontadaDe && p.mes === mes)
        || refeitas.some((p) => p.compra === compra && p.mes === mes);
      let mes = somarMeses(primeira, numero - 1);
      while (naoCabe(mes)) mes = somarMeses(mes, 1);
      refeitas.push({ compra, mes });
      await banco.runAsync('UPDATE parcelas SET competencia = ?, descontada_de = ? WHERE id = ?', [mes, descontadaDe, id]);
    }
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

  /** A última compra na mesma loja: o mesmo CNPJ, outra filial ou, por fim, o mesmo nome (o lido ou o que a pessoa deu). */
  async ultimaCompraNaLoja(cnpj: string | null, nome: string | null): Promise<CompraAnterior | null> {
    const campos = 'descricao, categoria_id AS categoriaId, meio_id AS meioId';
    const pelaEmpresa = cnpj ? await this.banco.getFirstAsync<CompraAnterior>(
      `SELECT ${campos} FROM lancamentos WHERE tipo = 'gasto' AND substr(cnpj, 1, 8) = substr(?1, 1, 8)
       ORDER BY cnpj = ?1 DESC, id DESC LIMIT 1`, [cnpj]) : null;
    if (pelaEmpresa || !nome) return pelaEmpresa;
    // Um algarismo mal lido já anula o CNPJ. A comparação é aqui porque o SQLite não ignora acentos.
    const nomes = await this.banco.getAllAsync<CompraAnterior & { loja: string | null }>(
      `SELECT ${campos}, loja, MAX(id) FROM lancamentos WHERE tipo = 'gasto' GROUP BY descricao, loja ORDER BY MAX(id) DESC`, []);
    return nomes.find((l) => [l.descricao, l.loja ?? ''].some((conhecido) => semAcento(conhecido) === semAcento(nome))) ?? null;
  }

  /** Onde a pessoa já lançou compras deste cartão, do mais recente ao mais antigo. O mesmo número pode ser crédito e débito. */
  async meiosDoCartao(final: string): Promise<number[]> {
    const linhas = await this.banco.getAllAsync<{ meioId: number }>(
      `SELECT meio_id AS meioId FROM lancamentos WHERE final_do_cartao = ? GROUP BY meio_id ORDER BY MAX(id) DESC`, [final]);
    return linhas.map((l) => l.meioId);
  }

  /**
   * Um gasto de mesmo valor no mesmo dia; se houver mais de um, o da mesma loja. O CNPJ não descarta: a nota
   * e o comprovante da maquininha são a mesma compra e podem trazer CNPJs diferentes.
   */
  gastoIgual({ valor, data }: Pick<DadosDoLancamento, 'valor' | 'data'>, cnpj: string | null): Promise<Lancamento | null> {
    return this.banco.getFirstAsync<Lancamento>(
      `${SELECT_LANCAMENTO}
       WHERE l.tipo = 'gasto' AND l.valor_centavos = ? AND l.data = ?
       ORDER BY l.cnpj IS ? DESC, l.id DESC LIMIT 1`, [valor, data, cnpj]);
  }

  /** A foto era de um gasto que já estava lançado: ele só ganha o que faltava. */
  completarComNota(id: number, { cnpj, loja, finalDoCartao }: DadosDaNota): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync(
        'UPDATE lancamentos SET cnpj = COALESCE(cnpj, ?), loja = COALESCE(loja, ?), final_do_cartao = COALESCE(final_do_cartao, ?) WHERE id = ?',
        [cnpj, loja, finalDoCartao, id]);
    });
  }

  /** Lembra o meio usado, na mesma gravação: o próximo lançamento começa com ele. */
  criarLancamento(dados: DadosDoLancamento, nota: DadosDaNota | null = null): Promise<number> {
    return this.escrever(async (banco) => {
      const id = await this.inserirLancamento(banco, dados);
      if (nota) {
        await banco.runAsync(`UPDATE lancamentos SET origem = 'nota', cnpj = ?, loja = ?, final_do_cartao = ? WHERE id = ?`,
          [nota.cnpj, nota.loja, nota.finalDoCartao, id]);
      }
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

  /**
   * `mudouOMes` recalcula mesmo com o ajuste igual: o cartão ou o convênio pode ter outra regra desde
   * que a compra foi gravada.
   */
  editarLancamento(id: number, dados: DadosDoLancamento, mudouOMes = false): Promise<void> {
    return this.escrever(async (banco) => {
      const antes = await banco.getFirstAsync<Lancamento>(`${SELECT_LANCAMENTO} WHERE l.id = ?`, [id]);
      if (!antes) throw new Error('Este lançamento não existe mais.');
      await banco.runAsync(
        `UPDATE lancamentos SET tipo = ?, descricao = ?, valor_centavos = ?, data = ?, meio_id = ?,
           categoria_id = ?, quantidade_parcelas = ?, ajuste_fatura = ? WHERE id = ?`,
        [dados.tipo, dados.descricao, dados.valor, dados.data, dados.meioId, dados.categoriaId,
          dados.parcelas, dados.ajusteFatura, id]);
      // Virou gasto ou estorno, ou trocou a conta pelo vale: deixa de ser o salário daquele mês.
      await banco.runAsync(
        `UPDATE lancamentos SET entrada_fixa_id = NULL, entrada_fixa_mes = NULL
         WHERE id = ?1 AND (tipo = 'gasto'
           OR meio_id IN (SELECT id FROM meios WHERE tipo = 'credito' OR modalidade = 'convenio')
           OR (SELECT modalidade FROM meios WHERE id = meio_id) IS NOT
              (SELECT m.modalidade FROM entradas_fixas e JOIN meios m ON m.id = e.meio_id WHERE e.id = entrada_fixa_id))`, [id]);
      // Corrigir o nome, a categoria ou o valor não pode tirar a compra da fatura ou do salário em que está.
      const mudouACobranca = mudouOMes || (['data', 'meioId', 'parcelas', 'ajusteFatura'] as const)
        .some((campo) => antes[campo] !== dados[campo]);
      if (mudouACobranca) {
        await banco.runAsync('DELETE FROM parcelas WHERE lancamento_id = ?', [id]);
        await this.gerarParcelas(banco, id, dados);
      } else if (antes.valor !== dados.valor) {
        for (const [i, valor] of dividirEmParcelas(dados.valor, dados.parcelas).entries()) {
          await banco.runAsync('UPDATE parcelas SET valor_centavos = ? WHERE lancamento_id = ? AND numero = ?', [valor, id, i + 1]);
        }
      }
      if (antes.data !== dados.data) await this.passarParaOProximoSalario(banco, id);
    });
  }

  /** Um salário que na verdade caiu antes não podia descontar a compra feita depois dele. */
  private async passarParaOProximoSalario(banco: Banco, salarioId: number): Promise<void> {
    const compras = await banco.getAllAsync<Lancamento>(
      `${SELECT_LANCAMENTO}
       JOIN parcelas p ON p.lancamento_id = l.id AND p.numero = 1 AND p.descontada_de = m.desconto_entrada_id
       JOIN lancamentos salario ON salario.entrada_fixa_id = p.descontada_de AND salario.entrada_fixa_mes = p.competencia
       WHERE salario.id = ? AND l.data >= salario.data`, [salarioId]);
    for (const compra of compras) {
      await banco.runAsync('DELETE FROM parcelas WHERE lancamento_id = ?', [compra.id]);
      await this.gerarParcelas(banco, compra.id, compra);
    }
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
    if (!cobraDepois(meio) && dados.parcelas !== 1) throw new Error('Só compras no crédito ou no convênio podem ser parceladas.');
    const { primeira, descontadaDe } = await this.cobranca(banco, meio, dados);
    for (const [i, valor] of dividirEmParcelas(dados.valor, dados.parcelas).entries()) {
      await banco.runAsync(
        'INSERT INTO parcelas (lancamento_id, numero, valor_centavos, competencia, descontada_de) VALUES (?, ?, ?, ?, ?)',
        [id, i + 1, valor, somarMeses(primeira, i), descontadaDe]);
    }
  }

  /** Quando a primeira parcela pesa e, no convênio, em qual salário. */
  private async cobranca(
    banco: Banco, meio: Meio, { data, ajusteFatura }: Pick<DadosDoLancamento, 'data' | 'ajusteFatura'>,
  ): Promise<{ primeira: Competencia; descontadaDe: number | null; recebidos: Recebido[] }> {
    const semSalario = { descontadaDe: null, recebidos: [] };
    if (ehCartao(meio)) return { primeira: faturaDaCompra(data, meio.ciclo, ajusteFatura), ...semSalario };
    const salario = ehConvenio(meio) && meio.desconto.entradaId !== null
      ? await banco.getFirstAsync<RegraDePagamento & { id: number }>(
          'SELECT id, dia, fim_de_semana AS fimDeSemana FROM entradas_fixas WHERE id = ?', [meio.desconto.entradaId])
      : null;
    if (!ehConvenio(meio) || !salario) return { primeira: competenciaDoDia(data), ...semSalario };
    const recebidos = await banco.getAllAsync<Recebido>(
      'SELECT entrada_fixa_mes AS mes, data FROM lancamentos WHERE entrada_fixa_id = ?', [salario.id]);
    const primeira = mesDoDesconto(data, salario, meio.desconto.diaFechamento, ajusteFatura, recebidos);
    return { primeira, descontadaDe: salario.id, recebidos };
  }

  /** Onde está a primeira parcela de uma compra, que pode ter seguido uma regra já trocada. */
  cobrancaGravada(lancamentoId: number): Promise<Cobranca | null> {
    return this.banco.getFirstAsync<Cobranca>(
      `SELECT p.descontada_de AS entradaId, p.competencia AS mes, p.descontada_em AS descontadaEm ${PARCELAS_COM_MEIO}
       WHERE l.id = ? AND p.numero = 1
         AND (m.tipo = 'credito' OR p.descontada_de IS NOT NULL OR p.descontada_em IS NOT NULL)`, [lancamentoId]);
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
    const totais = await this.banco.getFirstAsync<Omit<MovimentoDoPeriodo, 'porCategoria'>>(
      `SELECT COALESCE(SUM(CASE WHEN ${PESA_NA_SAIDA} THEN ${VALOR_COM_SINAL} ELSE 0 END), 0) AS sai,
              COALESCE(SUM(CASE WHEN ${PESA_NA_SAIDA} OR m.modalidade IS NOT NULL OR l.entrada_fixa_id IS NOT NULL
                THEN 0 ELSE p.valor_centavos END), 0) AS entraAvulsa,
              COALESCE(SUM(CASE WHEN ${GASTO_NO_VALE} THEN p.valor_centavos ELSE 0 END), 0) AS noVale
       ${PARCELAS_COM_MEIO} WHERE ${noPeriodo}`, limites);
    const porCategoria = await this.banco.getAllAsync<TotalDaCategoria>(
      `SELECT ${CATEGORIA_COM_TOTAL}
       ${PARCELAS_COM_MEIO} LEFT JOIN categorias c ON c.id = l.categoria_id
       WHERE ${noPeriodo} AND (${PESA_NA_SAIDA} OR ${GASTO_NO_VALE})
       GROUP BY c.id`, limites);
    return { sai: 0, entraAvulsa: 0, noVale: 0, ...totais, porCategoria };
  }

  /** Vale também para um convênio já desligado: o que foi comprado nele ainda será descontado. */
  descontosEmFolha(): Promise<DescontoEmFolha[]> {
    return this.banco.getAllAsync<DescontoEmFolha>(
      `SELECT p.descontada_de AS entradaId, p.competencia AS mes, p.descontada_em AS descontadaEm, ${CATEGORIA_COM_TOTAL}
       FROM parcelas p
       JOIN lancamentos l ON l.id = p.lancamento_id
       LEFT JOIN categorias c ON c.id = l.categoria_id
       WHERE p.descontada_de IS NOT NULL OR p.descontada_em IS NOT NULL
       GROUP BY 1, 2, 3, c.id`, []);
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
      // Quem configurou o convênio antes de ter salário esperava por este.
      const semSalario = await banco.getAllAsync<{ id: number }>(
        `SELECT id FROM meios WHERE desconto = 'meu' AND desconto_entrada_id IS NULL
           AND (SELECT modalidade FROM meios WHERE id = ?) IS NULL`, [dados.meioId]);
      for (const { id } of semSalario) {
        await banco.runAsync('UPDATE meios SET desconto_entrada_id = ? WHERE id = ?', [lastInsertRowId, id]);
        await this.refazerDescontos(banco, id);
      }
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
      // Com outro dia, a compra pode sair do salário de outro mês.
      const convenios = await banco.getAllAsync<{ id: number }>('SELECT id FROM meios WHERE desconto_entrada_id = ?', [id]);
      for (const convenio of convenios) await this.refazerDescontos(banco, convenio.id);
    });
  }

  removerEntradaFixa(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync(
        `UPDATE parcelas SET descontada_em = (SELECT salario.data FROM lancamentos salario
           WHERE salario.entrada_fixa_id = descontada_de AND salario.entrada_fixa_mes = competencia)
         WHERE descontada_de = ?`, [id]);
      // Um pagamento antigo, mesmo sem confirmação, também já descontou o que era dele.
      const salario = await banco.getFirstAsync<RegraDePagamento>(
        'SELECT dia, fim_de_semana AS fimDeSemana FROM entradas_fixas WHERE id = ?', [id]);
      const abertos = await banco.getAllAsync<{ mes: Competencia }>(
        'SELECT DISTINCT competencia AS mes FROM parcelas WHERE descontada_de = ? AND descontada_em IS NULL', [id]);
      for (const { mes } of abertos.filter((a) => jaEncerrou(a.mes, salario!))) {
        await banco.runAsync(
          'UPDATE parcelas SET descontada_em = ? WHERE descontada_de = ? AND competencia = ? AND descontada_em IS NULL',
          [diaDoPagamento(mes, salario!), id, mes]);
      }
      await banco.runAsync('DELETE FROM entradas_fixas WHERE id = ?', [id]);
    });
  }

  entradasRecebidas(): Promise<EntradaRecebida[]> {
    return this.banco.getAllAsync<EntradaRecebida>(
      `SELECT entrada_fixa_id AS entradaId, entrada_fixa_mes AS mes, data, id AS lancamentoId, valor_centavos AS valor
       FROM lancamentos WHERE entrada_fixa_id IS NOT NULL`, []);
  }

  /** Transforma a previsão de um mês em lançamento. O índice único impede confirmar duas vezes. */
  confirmarEntrada(entrada: EntradaFixa, mes: Competencia, data: Dia, valor: Centavos = entrada.valor): Promise<number> {
    return this.escrever(async (banco) => {
      const categoria = await banco.getFirstAsync<{ id: number }>(
        `SELECT id FROM categorias WHERE tipo = 'receita' ORDER BY nome = ? DESC, id LIMIT 1`,
        [entrada.meioTipo === 'vale' ? 'Outras receitas' : 'Salário']);
      return this.inserirLancamento(banco, {
        tipo: 'receita', descricao: entrada.descricao, valor, data, meioId: entrada.meioId,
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

  // Pluggy

  async chavesDaPluggy(): Promise<(Chaves & { guardadasEm: Dia }) | null> {
    return this.banco.getFirstAsync(
      'SELECT client_id AS clientId, client_secret AS clientSecret, guardadas_em AS guardadasEm FROM pluggy_chaves', []);
  }

  guardarChavesDaPluggy({ clientId, clientSecret }: Chaves): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('INSERT OR REPLACE INTO pluggy_chaves (id, client_id, client_secret, guardadas_em) VALUES (1, ?, ?, ?)',
        [clientId, clientSecret, hoje()]);
    });
  }

  conexoes(): Promise<Conexao[]> {
    return this.banco.getAllAsync('SELECT id, item_id AS itemId, instituicao FROM pluggy_conexoes ORDER BY id', []);
  }

  criarConexao(itemId: string, instituicao: string): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('INSERT INTO pluggy_conexoes (item_id, instituicao) VALUES (?, ?) ON CONFLICT (item_id) DO NOTHING', [itemId, instituicao]);
    });
  }

  removerConexao(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM pluggy_conexoes WHERE id = ?', [id]);
    });
  }

  desligarPluggy(): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.execAsync('DELETE FROM pluggy_chaves; DELETE FROM pluggy_conexoes;');
    });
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
