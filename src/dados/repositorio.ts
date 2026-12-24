import {
  descartada, ficaDeFora, ligarIguais, mesmaNoBanco, mesmoValor, reconhecer, type CompraGravada, type CompraLida, type Lancado,
} from '@/dominio/comprasDoBanco';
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

/** Uma conta do banco e onde ela entra no app. `lidaEm` é o momento dos dados que já foram lidos até o fim. */
export type ContaLigada = { contaId: string; conexaoId: number; meioId: number; desde: Dia; lidaEm: string | null };
export type CompraDoBanco = CompraGravada & {
  lancamentoId: number | null;
  /** O valor desse lançamento, que a pessoa pode ter mudado. */
  valorLancado: Centavos | null;
  /** O dia em que deixou de ser nova. */
  tratadaEm: Dia | null;
  /** Falso quando a pessoa já tinha lançado, e a compra só foi ligada. */
  lancadaDaqui: boolean;
};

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

/** O que ainda não está ligado a uma compra do banco. Vale e convênio não passam por ele. */
const selectLivres = (ligacao = '') => `
  SELECT l.id, l.meio_id AS meioId, l.tipo, l.descricao, l.valor_centavos AS valor, l.quantidade_parcelas AS parcelas, l.data
  FROM lancamentos l JOIN meios m ON m.id = l.meio_id
  WHERE m.modalidade IS NULL AND l.entrada_fixa_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM compras_do_banco c WHERE c.lancamento_id = l.id ${ligacao})`;

/** A preferência com o resultado da última busca no banco. */
export const BUSCA_DO_BANCO = 'busca-do-banco';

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
         UNION ALL SELECT 1 FROM compras_do_banco WHERE meio_id = ?1 AND situacao <> 'nova'
         UNION ALL SELECT 1 FROM meios WHERE id = ?1 AND modalidade = 'convenio' LIMIT 1`, [id]);
      await banco.runAsync('DELETE FROM pluggy_contas WHERE meio_id = ?', [id]);
      await this.descartarNovas(banco);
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
   * e o comprovante da maquininha são a mesma compra e podem trazer CNPJs diferentes. O que veio do banco pode
   * estar um dia ao lado.
   */
  gastoIgual({ valor, data, meioId }: Pick<DadosDoLancamento, 'valor' | 'data' | 'meioId'>, cnpj: string | null): Promise<Lancamento | null> {
    return this.banco.getFirstAsync<Lancamento>(
      `${SELECT_LANCAMENTO}
       WHERE l.tipo = 'gasto' AND l.valor_centavos = ?1 AND (l.data = ?2 OR (l.meio_id = ?3
         AND abs(julianday(l.data) - julianday(?2)) <= 1 AND EXISTS (SELECT 1 FROM compras_do_banco WHERE lancamento_id = l.id)))
       ORDER BY l.data = ?2 DESC, l.cnpj IS ?4 DESC, l.id DESC LIMIT 1`, [valor, data, meioId, cnpj]);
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
      await this.ligarAsIguais(banco);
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
      await this.regravar(banco, id, dados, mudouOMes);
      await this.ligarAsIguais(banco);
    });
  }

  private async regravar(banco: Banco, id: number, dados: DadosDoLancamento, mudouOMes = false): Promise<void> {
    const antes = await banco.getFirstAsync<Lancamento>(`${SELECT_LANCAMENTO} WHERE l.id = ?`, [id]);
    if (!antes) throw new Error('Este lançamento não existe mais.');
    await banco.runAsync(
      `UPDATE lancamentos SET tipo = ?, descricao = ?, valor_centavos = ?, data = ?, meio_id = ?,
         categoria_id = ?, quantidade_parcelas = ?, ajuste_fatura = ? WHERE id = ?`,
      [dados.tipo, dados.descricao, dados.valor, dados.data, dados.meioId, dados.categoriaId,
        dados.parcelas, dados.ajusteFatura, id]);
    if (dados.valor !== antes.valor) await banco.runAsync(`UPDATE compras_do_banco SET motivo = NULL WHERE lancamento_id = ? AND motivo = 'valor'`, [id]);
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
      // Volta para a lista das tratadas há pouco: quem apagou por engano a encontra lá.
      await banco.runAsync('UPDATE compras_do_banco SET tratada_em = ? WHERE lancamento_id = ?', [hoje(), id]);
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

  /** O aviso da última busca pode ser da chave que acabou de ser trocada. */
  guardarChavesDaPluggy({ clientId, clientSecret }: Chaves): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM preferencias WHERE chave = ?', [BUSCA_DO_BANCO]);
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
      await this.descartarNovas(banco);
    });
  }

  desligarPluggy(): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.execAsync('DELETE FROM pluggy_chaves; DELETE FROM pluggy_conexoes;');
      await this.descartarNovas(banco);
    });
  }

  // Compras que vêm do banco

  contasLigadas(): Promise<ContaLigada[]> {
    return this.banco.getAllAsync(
      'SELECT conta_id AS contaId, conexao_id AS conexaoId, meio_id AS meioId, desde, lida_em AS lidaEm FROM pluggy_contas ORDER BY rowid', []);
  }

  /**
   * Serve também para trocar o meio ou o dia: o que ainda não foi tratado vem de novo do banco. `noLugarDe` é a mesma conta
   * com o código antigo: solta antes, o que já foi tratado nela é reconhecido na nova.
   */
  ligarConta({ contaId, conexaoId, meioId, desde }: Omit<ContaLigada, 'lidaEm'>, noLugarDe: string | null = null): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM pluggy_contas WHERE conta_id IN (?, ?)', [contaId, noLugarDe]);
      await this.descartarNovas(banco);
      await banco.runAsync('UPDATE compras_do_banco SET meio_id = ? WHERE conta_id = ?', [meioId, contaId]);
      await banco.runAsync('INSERT INTO pluggy_contas (conta_id, conexao_id, meio_id, desde) VALUES (?, ?, ?, ?)', [contaId, conexaoId, meioId, desde]);
    });
  }

  soltarConta(contaId: string): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM pluggy_contas WHERE conta_id = ?', [contaId]);
      await this.descartarNovas(banco);
    });
  }

  /**
   * O que já foi lançado ou deixado de fora continua gravado, para não voltar como novo se a pessoa ligar de novo. Os
   * avisos da última busca podem ser do que acabou de sair.
   */
  private async descartarNovas(banco: Banco): Promise<void> {
    await banco.runAsync('DELETE FROM preferencias WHERE chave = ?', [BUSCA_DO_BANCO]);
    await banco.runAsync(`DELETE FROM compras_do_banco WHERE situacao = 'nova' AND conta_id NOT IN (SELECT conta_id FROM pluggy_contas)`, []);
  }

  comprasDoBanco(): Promise<CompraDoBanco[]> {
    return lerCompras(this.banco);
  }

  async quantasParaConferir(): Promise<number> {
    return (await this.banco.getFirstAsync<{ n: number }>(
      `SELECT count(*) AS n FROM compras_do_banco WHERE situacao = 'nova' OR (motivo = 'valor' AND lancamento_id IS NOT NULL)`, []))?.n ?? 0;
  }

  /**
   * `vindas` é tudo o que o banco tem na conta de `inicio` em diante. O que a pessoa já decidiu não muda; o que ela
   * ainda não viu fica igual ao que o banco diz agora.
   */
  receberDoBanco(contaId: string, inicio: Dia, vindas: CompraLida[], lidaEm: string | null): Promise<void> {
    return this.escrever(async (banco) => {
      const contas = await banco.getAllAsync<{ id: string; meioId: number; desde: Dia; lidaEm: string | null }>(
        'SELECT conta_id AS id, meio_id AS meioId, desde, lida_em AS lidaEm FROM pluggy_contas', []);
      const conta = contas.find((c) => c.id === contaId);
      // Durante a busca, a pessoa pode ter tirado a conta ou pedido um dia anterior: esta leitura não o alcança.
      if (!conta || (!conta.lidaEm && inicio > conta.desde)) return;
      // As de uma conta que não está mais ligada são deste mesmo cartão, lidas antes de a pessoa reconectar o banco.
      const gravadas = (await lerCompras(banco))
        .filter((g) => g.contaId === contaId || (g.meioId === conta.meioId && !contas.some((c) => c.id === g.contaId)));
      // Uma parcelada de antes ainda pesa nas próximas faturas.
      const queEntram = vindas.filter((v) => v.dia >= conta.desde || v.parcelas > 1);
      const achadas = reconhecer(queEntram, gravadas, inicio);
      for (const vinda of queEntram) {
        const antes = achadas.get(vinda);
        const id = antes ? antes.id : await inserirCompra(banco, vinda, contaId, conta.meioId);
        if (antes) await atualizarCompra(banco, antes, vinda, contaId);
        for (const transacao of vinda.ids) await banco.runAsync('INSERT OR REPLACE INTO transacoes_do_banco (id, compra_id) VALUES (?, ?)', [transacao, id]);
      }
      const vistas = new Set([...achadas.values()].map((g) => g.id));
      for (const { id, situacao } of gravadas.filter((g) => !vistas.has(g.id) && g.dia >= inicio)) {
        await banco.runAsync(situacao === 'nova' ? 'DELETE FROM compras_do_banco WHERE id = ?' : 'UPDATE compras_do_banco SET sumiu = 1 WHERE id = ?', [id]);
      }
      await banco.runAsync('UPDATE pluggy_contas SET lida_em = ? WHERE conta_id = ?', [lidaEm, contaId]);
      await banco.runAsync(
        `UPDATE compras_do_banco AS c SET motivo = 'pagamento'
         WHERE situacao = 'nova' AND motivo IS NULL AND meio_id IN (SELECT id FROM meios WHERE tipo = 'conta')
           AND EXISTS (SELECT 1 FROM compras_do_banco p JOIN meios m ON m.id = p.meio_id
             WHERE m.tipo = 'credito' AND p.motivo = 'fatura' AND p.valor_centavos = c.valor_centavos AND abs(julianday(p.dia) - julianday(c.dia)) <= 3)`, []);
      await this.ligarAsIguais(banco);
    });
  }

  /** Lançamentos que podem ser uma compra do banco, até os ligados a uma que ele parou de mostrar: ela pode ter voltado diferente. */
  lancamentosLivres(desde: Dia): Promise<Lancado[]> {
    return this.banco.getAllAsync<Lancado>(`${selectLivres('AND c.sumiu = 0')} AND l.data >= ? ORDER BY l.id`, [desde]);
  }

  private async ligarAsIguais(banco: Banco): Promise<void> {
    const semLancamento = (await lerCompras(banco, 'WHERE c.lancamento_id IS NULL')).filter((c) => !descartada(c));
    if (!semLancamento.some((c) => c.situacao === 'nova')) return;
    const livres = await banco.getAllAsync<Lancado>(`${selectLivres()} ORDER BY l.id`, []);
    for (const [compra, lancamento] of ligarIguais(semLancamento, livres)) await marcarLancada(banco, compra, lancamento);
  }

  /** Os nomes e as categorias que a pessoa deu ao que o banco chama de outro jeito, do mais recente ao mais antigo. */
  nomesDados(): Promise<{ doBanco: string; descricao: string; categoriaId: number | null; tipo: TipoDeLancamento }[]> {
    return this.banco.getAllAsync(
      `SELECT c.descricao AS doBanco, l.descricao, l.categoria_id AS categoriaId, l.tipo
       FROM compras_do_banco c JOIN lancamentos l ON l.id = c.lancamento_id ORDER BY l.id DESC`, []);
  }

  /** `aoAbrir` é a compra como a tela a mostrou: se o banco ou a pessoa mudou algo desde então, ela precisa ver antes. */
  lancarCompra(aoAbrir: CompraDoBanco, dados: DadosDoLancamento): Promise<void> {
    return this.escrever(async (banco) => {
      const [compra] = await lerCompras(banco, 'WHERE c.id = ?', [aoAbrir.id]);
      if (!compra || (['lancamentoId', 'parcelas', 'dia'] as const).some((c) => compra[c] !== aoAbrir[c]) || !mesmoValor(compra.valor, aoAbrir.valor, compra.parcelas)) {
        throw new Error('Esta compra mudou enquanto a tela estava aberta. Volte à lista e abra de novo.');
      }
      await this.lembrarDaPergunta(banco, compra);
      await this.inserirDoBanco(banco, compra.id, dados);
      await this.ligarAsIguais(banco);
    });
  }

  /** Pula as que mudaram entre a tela aparecer e a pessoa confirmar: continuam na lista, para ela ver. */
  lancarNovas(compras: { id: number; dados: DadosDoLancamento }[]): Promise<void> {
    return this.escrever(async (banco) => {
      const novas = await lerCompras(banco, `WHERE situacao = 'nova' AND motivo IS NULL`);
      const iguais = compras.filter(({ id, dados }) => novas.some((n) => n.id === id && n.valor === dados.valor && n.dia === dados.data));
      for (const { id, dados } of iguais) await this.inserirDoBanco(banco, id, dados);
    });
  }

  private async inserirDoBanco(banco: Banco, compraId: number, dados: DadosDoLancamento): Promise<void> {
    const id = await this.inserirLancamento(banco, dados);
    await banco.runAsync(`UPDATE lancamentos SET origem = 'importacao' WHERE id = ?`, [id]);
    await marcarLancada(banco, compraId, id);
  }

  /** A pessoa disse que é a mesma. Valem o cartão, o valor e as parcelas do banco; o dia, o nome e a categoria ficam os dela. */
  ligarCompra(compraId: number, lancamentoId: number): Promise<void> {
    return this.escrever(async (banco) => {
      const [compra] = await lerCompras(banco, 'WHERE c.id = ?', [compraId]);
      const antes = await banco.getFirstAsync<Lancamento>(`${SELECT_LANCAMENTO} WHERE l.id = ?`, [lancamentoId]);
      if (!compra || !antes) throw new Error('Este lançamento não existe mais.');
      const { meioId, parcelas } = compra;
      // A versão pendente não corrige o valor final, que já está no lançamento.
      const jaCobrada = compra.pendente && (await lerCompras(banco, 'WHERE c.lancamento_id = ? AND c.pendente = 0', [lancamentoId])).length > 0;
      const valor = jaCobrada || compra.motivo === 'moeda' || mesmoValor(compra.valor, antes.valor, parcelas) ? antes.valor : compra.valor;
      const ajusteFatura = meioId === antes.meioId ? antes.ajusteFatura : 0;
      await this.regravar(banco, lancamentoId, { ...antes, meioId, valor, parcelas, ajusteFatura });
      await marcarLancada(banco, compraId, lancamentoId);
    });
  }

  /** O banco mudou o valor de uma já lançada, e a pessoa quer continuar com o dela. */
  manterValor(compraId: number): Promise<void> {
    return this.escrever(async (banco) => { await banco.runAsync(`UPDATE compras_do_banco SET motivo = NULL WHERE id = ? AND motivo = 'valor'`, [compraId]); });
  }

  private async lembrarDaPergunta(banco: Banco, compra: CompraDoBanco): Promise<void> {
    const mesma = compra.situacao === 'nova' ? mesmaNoBanco(compra, await lerCompras(banco)) : null;
    if (mesma) await banco.runAsync('UPDATE compras_do_banco SET respondida_com = ? WHERE id = ?', [mesma.outra.id, compra.id]);
  }

  deixarDeFora(compraId: number): Promise<void> {
    return this.escrever(async (banco) => {
      const [compra] = await lerCompras(banco, 'WHERE c.id = ?', [compraId]);
      if (compra) await this.lembrarDaPergunta(banco, compra);
      await banco.runAsync(`UPDATE compras_do_banco SET situacao = 'fora', lancamento_id = NULL, tratada_em = ? WHERE id = ?`, [hoje(), compraId]);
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

async function lerCompras(banco: Banco, onde = '', valores: (string | number)[] = []): Promise<CompraDoBanco[]> {
  type Linha = Omit<CompraDoBanco, 'ids' | 'lancadaDaqui' | 'pendente' | 'contaLigada' | 'noCredito'>
    & { ids: string | null; origem: string | null; pendente: number; contaLigada: number; noCredito: number };
  const linhas = await banco.getAllAsync<Linha>(
    `SELECT c.id, c.conta_id AS contaId, c.meio_id AS meioId, c.tipo, c.descricao, c.valor_centavos AS valor, c.parcelas, c.dia, c.pendente, c.ramo,
            c.motivo, c.situacao, c.tratada_em AS tratadaEm, c.respondida_com AS respondidaCom,
            c.lancamento_id AS lancamentoId, l.origem, l.valor_centavos AS valorLancado, m.tipo = 'credito' AS noCredito,
            EXISTS (SELECT 1 FROM pluggy_contas WHERE conta_id = c.conta_id) AS contaLigada,
            (SELECT group_concat(id) FROM transacoes_do_banco WHERE compra_id = c.id) AS ids
     FROM compras_do_banco c JOIN meios m ON m.id = c.meio_id LEFT JOIN lancamentos l ON l.id = c.lancamento_id
     ${onde} ORDER BY c.dia DESC, c.id`, valores);
  return linhas.map(({ ids, origem, pendente, contaLigada, noCredito, ...l }) => ({
    ...l, pendente: pendente === 1, contaLigada: contaLigada === 1, noCredito: noCredito === 1, ids: ids?.split(',') ?? [], lancadaDaqui: origem === 'importacao',
  }));
}

async function inserirCompra(banco: Banco, c: CompraLida, contaId: string, meioId: number): Promise<number> {
  const { lastInsertRowId } = await banco.runAsync(
    `INSERT INTO compras_do_banco (conta_id, meio_id, tipo, descricao, valor_centavos, parcelas, dia, pendente, ramo, motivo, situacao, tratada_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [contaId, meioId, c.tipo, c.descricao, c.valor, c.parcelas, c.dia, Number(c.pendente), c.ramo, c.motivo,
      ...(ficaDeFora(c.motivo) ? ['fora', hoje()] : ['nova', null])]);
  return lastInsertRowId;
}

async function atualizarCompra(banco: Banco, antes: CompraDoBanco, agora: CompraLida, contaId: string): Promise<void> {
  // Depois de cobrada, a parcela pode parar de dizer o dia da compra: vale o que ela dizia.
  const esqueceuODia = agora.motivo === 'dia' && antes.motivo !== 'dia';
  const nova = antes.situacao === 'nova';
  const saiu = nova && ficaDeFora(agora.motivo);
  await banco.runAsync(
    `UPDATE compras_do_banco SET conta_id = ?, descricao = ?, valor_centavos = ?, parcelas = ?, dia = ?, pendente = ?, ramo = ?, motivo = ?,
       situacao = ?, tratada_em = ?, sumiu = 0
     WHERE id = ?`,
    [contaId, agora.descricao, agora.valor, agora.parcelas, esqueceuODia ? antes.dia : agora.dia, Number(agora.pendente), agora.ramo,
      !nova ? motivoDaTratada(antes, agora) : esqueceuODia ? antes.motivo : agora.motivo,
      saiu ? 'fora' : antes.situacao, saiu ? hoje() : antes.tratadaEm, antes.id]);
}

/** Lançada pelo valor que o banco mostrava, e agora ele mostra outro, ou só agora disse quanto deu em reais: a pessoa decide. */
function motivoDaTratada({ motivo, valor, parcelas, valorLancado }: CompraDoBanco, agora: CompraLida): CompraDoBanco['motivo'] {
  if (agora.motivo === 'moeda' && motivo === 'moeda') return motivo;
  const lancouPor = (v: number) => valorLancado === null || mesmoValor(v, valorLancado, parcelas);
  const vinhaDoBanco = motivo === 'moeda' || motivo === 'valor' || lancouPor(valor);
  if (vinhaDoBanco && agora.parcelas === parcelas && !lancouPor(agora.valor)) return 'valor';
  return motivo === 'moeda' || motivo === 'valor' ? null : motivo;
}

async function marcarLancada(banco: Banco, compraId: number, lancamentoId: number): Promise<void> {
  await banco.runAsync(`UPDATE compras_do_banco SET situacao = 'lancada', lancamento_id = ?, tratada_em = ? WHERE id = ?`, [lancamentoId, hoje(), compraId]);
}
