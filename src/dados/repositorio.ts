import {
  descartada, ficaDeFora, ligarIguais, mesmaNoBanco, mesmoValor, reconhecer, type CompraGravada, type CompraLida, type Lancado,
} from '@/dominio/comprasDoBanco';
import { competenciaDoDia, diaCompleto, diasEntre, hoje, somarMeses, type Competencia, type Dia } from '@/dominio/datas';
import { valorPerto, venceEm, type ContaFixa, type Pagamento } from '@/dominio/contasFixas';
import { donosDasDevolucoes } from '@/dominio/devolucoes';
import { dividirEmParcelas, type Centavos } from '@/dominio/dinheiro';
import { ligarSalarios, type Destino } from '@/dominio/entradas';
import type { GastoDoMes } from '@/dominio/gastos';
import { datasDaFatura, faturaDaCompra, type Ciclo } from '@/dominio/fatura';
import type { DadosDoRegistro, Registro, TipoDeInvestimento } from '@/dominio/investimento';
import { semAcento } from '@/dominio/nota/palavras';
import { diaDoPagamento, mesDoDesconto, type FimDeSemana, type Periodo, type Recebido, type RegraDePagamento } from '@/dominio/periodo';
import { diaDoValor, porQueFicaFora, type PosicaoDoBanco, type PosicaoLida } from '@/dominio/posicoes';
import type { Chaves } from '@/pluggy/api';
import type { Banco } from './banco';
import { lerContas, ocorrenciaDe, pagasPeloBanco } from './contas';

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

/** `limite`: quanto a pessoa quer gastar nela por mês. */
export type Categoria = { id: number; nome: string; icone: string; tipo: TipoDeLancamento; limite: Centavos | null };

export type DadosDoLancamento = {
  tipo: TipoDeLancamento;
  descricao: string;
  valor: Centavos;
  data: Dia;
  meioId: number;
  categoriaId: number | null;
  parcelas: number;
  ajusteFatura: number;
  /** De quem é a compra no crédito, quando escolhido à mão: null é o dono do app. Ausente, vale o que o final do cartão diz. */
  pessoaId?: number | null;
  /** A conta fixa que este gasto paga. 'nova': ele se repete todo mês, e a conta nasce dele. Null: não é de nenhuma. Ausente, fica como está. */
  contaFixa?: Ocorrencia | 'nova' | null;
};

/** Uma conta fixa em um mês. */
export type Ocorrencia = { contaId: number; mes: Competencia };
export type DadosDaContaFixa = { descricao: string; valor: Centavos; dia: number; meioId: number; categoriaId: number | null };
export type ContaGravada = ContaFixa & { meioId: number; meioNome: string; categoriaId: number | null; categoriaIcone: string | null };
/** `noBanco` é o texto do banco, se foi ele que trouxe. */
export type PagamentoDeConta = Ocorrencia & { lancamentoId: number; noBanco: string | null; documento: string | null; emDinheiro: number };
/** Um gasto que ainda não é de conta nenhuma. */
export type GastoAvulso = Pagamento & { id: number; nome: string };

/** Quem mais usa os cartões do dono do app, e manda a ele a sua parte da fatura. */
export type Pessoa = { id: number; nome: string };
/** Um final que apareceu em um cartão. `donoId` ausente é sem resposta, e null é o dono do app. */
export type FinalDoCartao = { final: string; compras: number; ultimoDia: Dia; exemplo: string; donoId?: number | null };
/** O que as compras de uma pessoa somam em uma fatura, e o que ela já mandou. */
export type ParteDaFatura = {
  pessoaId: number; nome: string; pessoaDesde: Dia; cartao: Cartao; competencia: Competencia; valor: Centavos; recebido: Centavos;
  /** O dia do último valor registrado à mão. */
  marcadoEm: Dia | null;
};

/** O que só a foto do papel traz, e que fica gravado com o lançamento. `loja` é o nome lido, que a pessoa pode ter trocado. */
export type DadosDaNota = { cnpj: string | null; loja: string | null; finalDoCartao: string | null };

export type CompraAnterior = Pick<DadosDoLancamento, 'descricao' | 'categoriaId' | 'meioId'>;

export type Lancamento = DadosDoLancamento & {
  id: number;
  meioNome: string;
  meioTipo: TipoDeMeio;
  categoriaNome: string | null;
  categoriaIcone: string | null;
  /** Null é o dono do app. */
  donoId: number | null;
  donoNome: string | null;
  contaFixaId: number | null;
  contaFixaMes: Competencia | null;
};

export type LancamentoComNomes = Lancamento & {
  loja: string | null;
  noBanco: string | null;
  /** Não entra em nenhum total: a compra no convênio que é descontado de outra pessoa. */
  daFolhaDeOutro: 0 | 1;
};

export type ItemDaFatura = {
  lancamentoId: number;
  descricao: string;
  data: Dia;
  valor: Centavos;
  numero: number;
  parcelas: number;
  categoriaIcone: string | null;
  donoId: number | null;
  donoNome: string | null;
};
export type ParcelaDoMes = ItemDaFatura & { meioNome: string; categoriaNome: string | null };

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
export type Conexao = {
  id: number; itemId: string; instituicao: string;
  /** Como `lidaEm` nas contas. */
  investimentosLidosEm: string | null;
  /** O dia da última leitura dos investimentos sem nenhum erro. Null: não houve. */
  investimentosDe: Dia | null;
};

/** O que a Pluggy tem de um banco. As duas datas podem ser diferentes: os investimentos às vezes param, e o resto não. */
export type PosicoesRecebidas = {
  investimentos: PosicaoLida[];
  reservas: { contaId: string; reservas: PosicaoLida[] }[];
  lidosEm: string | null;
  investimentosDe: Dia | null;
  dadosDe: Dia;
};

/** Uma conta do banco e onde ela entra no app. `lidaEm` é o momento dos dados que já foram lidos até o fim. */
export type ContaLigada = {
  contaId: string; conexaoId: number; meioId: number; desde: Dia; lidaEm: string | null;
  /** Só na conta: o que entrou antes deste dia não vem. Null é o mesmo que `desde`, e vazio é de quem ainda não tem esse dia. */
  entradasDesde: Dia | null;
};
export type CompraDoBanco = CompraGravada & {
  lancamentoId: number | null;
  /** O valor desse lançamento, que a pessoa pode ter mudado. */
  valorLancado: Centavos | null;
  /** O cartão ou a conta em que ele ficou. */
  meioDoLancado: number | null;
  /** De quem é esse lançamento, e se isso foi escolhido à mão. */
  donoDoLancado: number | null;
  donoEscolhido: boolean;
  /** O dia em que deixou de ser nova. */
  tratadaEm: Dia | null;
  /** Falso quando a pessoa já tinha lançado, e a compra só foi ligada. */
  lancadaDaqui: boolean;
  /** Não é receita: é a parte que esta pessoa mandou da fatura. */
  parteDe: number | null;
  /** O banco parou de mostrar. Pode ter mandado de novo, com outro código ou outro dia. */
  sumiu: boolean;
};

export type EntradaRecebida = Recebido & { entradaId: number; lancamentoId: number; valor: Centavos };

export type TotalDaCategoria = { id: number | null; nome: string; icone: string; total: Centavos };
export type MovimentoDoPeriodo = {
  sai: Centavos;
  /** Receitas que não vieram de uma entrada fixa. */
  entraAvulsa: Centavos;
  /** Gasto com o saldo do vale: aparece nas categorias, mas não sai do salário. */
  noVale: Centavos;
  /** Está nas faturas do período, mas não conta em nada acima: é de quem mais usa o cartão. */
  dosOutros: { nome: string; total: Centavos }[];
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
export type Investimento = DadosDoInvestimento & {
  id: number; registros: Registro[];
  /** Se o banco já mostra este dinheiro. Null: ninguém respondeu. */
  noBanco: boolean | null;
};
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
         l.ajuste_fatura AS ajusteFatura, m.nome AS meioNome, COALESCE(m.modalidade, m.tipo) AS meioTipo,
         c.nome AS categoriaNome, c.icone AS categoriaIcone, l.pessoa_id AS donoId, dono.nome AS donoNome,
         l.conta_fixa_id AS contaFixaId, l.conta_fixa_mes AS contaFixaMes
  FROM lancamentos l
  JOIN meios m ON m.id = l.meio_id
  LEFT JOIN categorias c ON c.id = l.categoria_id
  LEFT JOIN pessoas dono ON dono.id = l.pessoa_id`;

/** Receita no crédito é estorno: abate a fatura em vez de contar como dinheiro que entrou. */
const VALOR_COM_SINAL = `CASE l.tipo WHEN 'receita' THEN -p.valor_centavos ELSE p.valor_centavos END`;
/** O vale tem saldo próprio, e o convênio já vem descontado do salário: nenhum dos dois sai da conta. */
const PESA_NA_SAIDA = `(m.modalidade IS NULL AND (l.tipo = 'gasto' OR m.tipo = 'credito'))`;
/** O que outra pessoa comprou no cartão está na fatura, mas não é gasto nem estorno do dono do app. */
const E_MEU = 'l.pessoa_id IS NULL';
const GASTO_NO_VALE = `(m.modalidade IS 'vale' AND l.tipo = 'gasto')`;
/** O dia em que o dinheiro se move: o vencimento da fatura ou, fora do crédito, a própria data. */
const DIA_DO_DINHEIRO = `CASE m.tipo WHEN 'credito'
  THEN p.competencia || '-' || printf('%02d', MIN(m.dia_vencimento,
    CAST(strftime('%d', p.competencia || '-01', '+1 month', '-1 day') AS INTEGER)))
  ELSE l.data END`;
const PARCELAS_COM_MEIO = `FROM parcelas p
  JOIN lancamentos l ON l.id = p.lancamento_id
  JOIN meios m ON m.id = l.meio_id`;
const SELECT_PARCELA = `
  SELECT l.id AS lancamentoId, l.descricao, l.data, ${VALOR_COM_SINAL} AS valor, p.numero, l.quantidade_parcelas AS parcelas,
         m.nome AS meioNome, c.nome AS categoriaNome, c.icone AS categoriaIcone, l.pessoa_id AS donoId, dono.nome AS donoNome
  ${PARCELAS_COM_MEIO}
  LEFT JOIN categorias c ON c.id = l.categoria_id
  LEFT JOIN pessoas dono ON dono.id = l.pessoa_id`;
/** Uma parcela por mês, a partir do mês da compra: em qual fatura ela cai é outra conta. */
const MES_DA_PARCELA = `strftime('%Y-%m', substr(l.data, 1, 7) || '-01', '+' || (p.numero - 1) || ' months')`;
/**
 * Receita no cartão e no convênio é estorno e abate. No vale é recarga, e na conta é dinheiro que entrou. O convênio na folha
 * de outra pessoa não é gasto do dono do app.
 */
const E_GASTO = `CASE WHEN m.modalidade IS 'convenio' THEN m.desconto IS 'meu' OR p.descontada_de IS NOT NULL OR p.descontada_em IS NOT NULL
  ELSE l.tipo = 'gasto' OR m.tipo = 'credito' END`;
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
  SELECT l.id, l.meio_id AS meioId, l.tipo, l.descricao, l.valor_centavos AS valor, l.quantidade_parcelas AS parcelas, l.data,
         l.pessoa_id AS donoId, l.entrada_fixa_id AS entradaFixaId, l.conta_fixa_id AS contaFixaId
  FROM lancamentos l JOIN meios m ON m.id = l.meio_id
  WHERE m.modalidade IS NULL
    AND NOT EXISTS (SELECT 1 FROM compras_do_banco c WHERE c.lancamento_id = l.id ${ligacao})`;

/** A preferência com o resultado da última busca no banco. */
export const BUSCA_DO_BANCO = 'busca-do-banco';

const ULTIMO_CONVENIO = `SELECT * FROM meios WHERE modalidade = 'convenio' ORDER BY arquivado, id DESC LIMIT 1`;

export const MUDOU_NO_BANCO = 'O banco mudou este movimento. Volte à lista e abra de novo.';

const sim = (valor: number | null) => (valor === null ? null : valor === 1);

/** O que sumiu da lista do banco há mais tempo que isto não volta. */
const DIAS_ATE_ESQUECER = 90;

const NO_HISTORICO = [
  'conexao_id', 'conta_id', 'classe', 'subtipo', 'situacao', 'vencimento', 'nome', 'liquido_centavos', 'bruto_centavos', 'aplicado_centavos', 'contar',
];

async function gravarPosicao(banco: Banco, conexaoId: number, p: PosicaoLida, dia: Dia): Promise<void> {
  const semValor = 'COALESCE(excluded.liquido_centavos, excluded.bruto_centavos) IS NULL';
  await banco.runAsync(
    `INSERT INTO posicoes_do_banco (id, conexao_id, conta_id, classe, subtipo, situacao, nome, liquido_centavos, bruto_centavos,
       aplicado_centavos, aplicado_em, vencimento, dia)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET conexao_id = excluded.conexao_id, classe = excluded.classe, subtipo = excluded.subtipo,
       situacao = excluded.situacao, nome = excluded.nome, aplicado_centavos = excluded.aplicado_centavos,
       aplicado_em = excluded.aplicado_em, vencimento = excluded.vencimento,
       -- Sem valor nenhum desta vez, continua o último, com o dia dele. Se nunca houve um, vale o dia desta leitura.
       dia = CASE WHEN ${semValor} AND COALESCE(liquido_centavos, bruto_centavos) IS NOT NULL THEN dia ELSE excluded.dia END,
       bruto_centavos = CASE WHEN ${semValor} THEN bruto_centavos ELSE excluded.bruto_centavos END,
       liquido_centavos = CASE WHEN ${semValor} THEN liquido_centavos ELSE excluded.liquido_centavos END`,
    [p.id, conexaoId, p.contaId, p.classe, p.subtipo, p.situacao, p.nome, p.liquido, p.bruto, p.aplicado, p.aplicadoEm, p.vencimento, dia]);
}

/** O que acabou fica guardado com valor zero, para a escolha da pessoa continuar valendo se voltar. */
async function lerPosicoes(banco: Banco): Promise<PosicaoDoBanco[]> {
  const lidas = await banco.getAllAsync<Omit<PosicaoDoBanco, 'contar'> & { contar: number | null }>(
    `SELECT id, conexao_id AS conexaoId, conta_id AS contaId, classe, subtipo, situacao, nome, liquido_centavos AS liquido,
       bruto_centavos AS bruto, aplicado_centavos AS aplicado, aplicado_em AS aplicadoEm, vencimento, dia, contar
     FROM posicoes_do_banco WHERE liquido_centavos IS NOT 0 ORDER BY COALESCE(liquido_centavos, bruto_centavos, 0) DESC, id`, []);
  return lidas.map((p) => ({ ...p, contar: sim(p.contar) }));
}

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
         UNION ALL SELECT 1 FROM contas_fixas WHERE meio_id = ?1
         UNION ALL SELECT 1 FROM acertos WHERE meio_id = ?1
         UNION ALL SELECT 1 FROM compras_do_banco WHERE meio_id = ?1 AND situacao <> 'nova'
         UNION ALL SELECT 1 FROM meios WHERE id = ?1 AND modalidade = 'convenio' LIMIT 1`, [id]);
      await banco.runAsync('DELETE FROM pluggy_contas WHERE meio_id = ?', [id]);
      await this.descartarNovas(banco);
      await banco.runAsync(uso ? 'UPDATE meios SET arquivado = 1 WHERE id = ?' : 'DELETE FROM meios WHERE id = ?', [id]);
    });
  }

  // Quem mais usa os cartões

  pessoas(): Promise<Pessoa[]> {
    return this.banco.getAllAsync('SELECT id, nome FROM pessoas WHERE arquivada = 0 ORDER BY nome COLLATE NOCASE', []);
  }

  /** Inclui quem já saiu das listas: o que era dela continua com o nome. */
  async nomesDasPessoas(): Promise<Map<number, string>> {
    return new Map((await this.banco.getAllAsync<Pessoa>('SELECT id, nome FROM pessoas', [])).map((p) => [p.id, p.nome]));
  }

  /** Quem volta a usar um cartão continua sendo a mesma pessoa, com o que já era dela. */
  criarPessoa(nome: string): Promise<number> {
    return this.escrever(async (banco) => {
      const antiga = await banco.getFirstAsync<Pessoa>('SELECT id, nome FROM pessoas WHERE arquivada = 1 AND nome = ? COLLATE NOCASE ORDER BY id DESC', [nome]);
      if (antiga) {
        await banco.runAsync('UPDATE pessoas SET arquivada = 0, nome = ? WHERE id = ?', [nome, antiga.id]);
        return antiga.id;
      }
      return (await banco.runAsync('INSERT INTO pessoas (nome, criado_em) VALUES (?, ?)', [nome, hoje()])).lastInsertRowId;
    });
  }

  renomearPessoa(id: number, nome: string): Promise<void> {
    return this.escrever(async (banco) => { await banco.runAsync('UPDATE pessoas SET nome = ? WHERE id = ?', [nome, id]); });
  }

  /**
   * Quem já tem compras só sai das listas, para os meses passados não virarem gasto do dono do app. Nem quando ele disser que
   * o final agora é dele: por isso o que já é dela fica como se tivesse sido escolhido à mão.
   */
  removerPessoa(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('UPDATE lancamentos SET pessoa_escolhida = 1 WHERE pessoa_id = ?', [id]);
      await banco.runAsync('DELETE FROM donos_dos_finais WHERE pessoa_id = ?', [id]);
      const uso = await banco.getFirstAsync(
        'SELECT 1 FROM lancamentos WHERE pessoa_id = ?1 UNION ALL SELECT 1 FROM acertos WHERE pessoa_id = ?1 LIMIT 1', [id]);
      await banco.runAsync(uso ? 'UPDATE pessoas SET arquivada = 1 WHERE id = ?' : 'DELETE FROM pessoas WHERE id = ?', [id]);
    });
  }

  /** Os finais que o banco mostrou neste cartão, e os que a foto do papel leu. */
  async finaisDoCartao(meioId: number): Promise<FinalDoCartao[]> {
    const linhas = await this.banco.getAllAsync<Omit<FinalDoCartao, 'donoId'> & { respondido: number; donoId: number | null }>(
      `SELECT v.final, count(*) AS compras, MAX(v.dia) AS ultimoDia, v.descricao AS exemplo, d.final IS NOT NULL AS respondido, d.pessoa_id AS donoId
       FROM (SELECT final, dia, descricao FROM compras_do_banco WHERE meio_id = ?1 AND final IS NOT NULL AND motivo IS NOT 'fatura'
             UNION ALL
             SELECT final_do_cartao, data, descricao FROM lancamentos l WHERE meio_id = ?1 AND final_do_cartao IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM compras_do_banco c WHERE c.lancamento_id = l.id AND c.final IS NOT NULL)) v
       LEFT JOIN donos_dos_finais d ON d.meio_id = ?1 AND d.final = v.final
       GROUP BY v.final ORDER BY compras DESC, v.final`, [meioId]);
    return linhas.map(({ respondido, donoId, ...l }) => ({ ...l, ...(respondido ? { donoId } : {}) }));
  }

  /** O que já foi respondido, para o lançamento sugerir de quem é a compra lida no papel. */
  donosDosFinais(): Promise<{ meioId: number; final: string; donoId: number | null }[]> {
    return this.banco.getAllAsync('SELECT meio_id AS meioId, final, pessoa_id AS donoId FROM donos_dos_finais', []);
  }

  /** Vale também para o que já foi lançado com estes finais, menos o que foi escolhido à mão. */
  responderFinais(meioId: number, finais: string[], donoId: number | null): Promise<void> {
    return this.escrever(async (banco) => {
      for (const final of finais) {
        await banco.runAsync('INSERT OR REPLACE INTO donos_dos_finais (meio_id, final, pessoa_id) VALUES (?, ?, ?)', [meioId, final, donoId]);
      }
      await this.acertarLigacoes(banco);
    });
  }

  definirDono(lancamentoId: number, donoId: number | null): Promise<void> {
    return this.escrever(async (banco) => {
      await gravarDono(banco, lancamentoId, donoId);
      await aplicarDonos(banco);
    });
  }

  /**
   * Compras de um final que não estão na fatura porque a pessoa as deixou de fora ou apagou, talvez por não ter outro
   * jeito de separá-las. A repetição de outra só conta se o banco não mostra mais a outra, e ela também não foi lançada.
   */
  foraDoFinal(meioId: number, final: string): Promise<{ id: number; tipo: TipoDeLancamento; valor: Centavos }[]> {
    return this.banco.getAllAsync(
      `SELECT id, tipo, valor_centavos AS valor FROM compras_do_banco c
       WHERE meio_id = ? AND final = ? AND situacao <> 'nova' AND lancamento_id IS NULL
         AND sumiu = 0 AND COALESCE(motivo, '') NOT IN ('fatura', 'guardado', 'transferencia')
         AND NOT EXISTS (SELECT 1 FROM compras_do_banco o WHERE o.id = c.respondida_com AND (o.sumiu = 0 OR o.lancamento_id IS NOT NULL))`,
      [meioId, final]);
  }

  trazerDeVolta(compras: number[]): Promise<void> {
    return this.escrever(async (banco) => {
      for (const id of compras) {
        // O aviso de que o valor mudou era do lançamento que ela tinha.
        await banco.runAsync(
          `UPDATE compras_do_banco SET situacao = 'nova', tratada_em = NULL, motivo = NULLIF(motivo, 'valor') WHERE id = ? AND lancamento_id IS NULL`, [id]);
      }
      await this.acertarLigacoes(banco);
    });
  }

  /** Inclui os cartões arquivados: as parcelas que faltam continuam caindo. */
  async partesDasFaturas(): Promise<ParteDaFatura[]> {
    const linhas = await this.banco.getAllAsync<LinhaDeMeio & Omit<ParteDaFatura, 'cartao' | 'nome'> & { nomeDaPessoa: string }>(
      `SELECT m.*, s.pessoaId, pe.nome AS nomeDaPessoa, pe.criado_em AS pessoaDesde, s.competencia, SUM(s.valor) AS valor, SUM(s.recebido) AS recebido, MAX(s.marcadoEm) AS marcadoEm
       FROM (SELECT l.pessoa_id AS pessoaId, l.meio_id AS meioId, p.competencia, ${VALOR_COM_SINAL} AS valor, 0 AS recebido, NULL AS marcadoEm
             FROM lancamentos l JOIN parcelas p ON p.lancamento_id = l.id WHERE l.pessoa_id IS NOT NULL
             UNION ALL
             SELECT pessoa_id, meio_id, competencia, 0, valor_centavos, marcado_em FROM acertos) s
       JOIN pessoas pe ON pe.id = s.pessoaId JOIN meios m ON m.id = s.meioId
       WHERE m.tipo = 'credito'
       GROUP BY s.pessoaId, s.meioId, s.competencia
       ORDER BY s.competencia, pe.nome COLLATE NOCASE, m.nome`, []);
    return linhas.map(({ pessoaId, nomeDaPessoa, pessoaDesde, competencia, valor, recebido, marcadoEm, ...meio }) =>
      ({ pessoaId, nome: nomeDaPessoa, pessoaDesde, cartao: paraMeio(meio) as Cartao, competencia, valor, recebido, marcadoEm }));
  }

  /** Soma ao que ela já tinha mandado desta fatura. */
  registrarAcerto(pessoaId: number, meioId: number, competencia: Competencia, valor: Centavos): Promise<void> {
    return this.escrever(async (banco) => {
      await somarAcerto(banco, pessoaId, meioId, competencia, valor);
      await banco.runAsync('UPDATE acertos SET marcado_em = ? WHERE pessoa_id = ? AND meio_id = ? AND competencia = ?', [hoje(), pessoaId, meioId, competencia]);
    });
  }

  /** As entradas do banco que pagaram esta parte voltam para a lista, e as outras faturas que elas também pagavam voltam a faltar. */
  desfazerAcerto(pessoaId: number, meioId: number, competencia: Competencia): Promise<void> {
    return this.escrever(async (banco) => {
      const entradas = await banco.getAllAsync<{ id: number }>(
        `SELECT r.compra_id AS id FROM partes_recebidas r JOIN compras_do_banco c ON c.id = r.compra_id
         WHERE c.parte_de = ? AND r.meio_id = ? AND r.competencia = ?`, [pessoaId, meioId, competencia]);
      for (const { id } of entradas) await devolverParte(banco, id);
      await banco.runAsync('DELETE FROM acertos WHERE pessoa_id = ? AND meio_id = ? AND competencia = ?', [pessoaId, meioId, competencia]);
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
      'SELECT id, nome, icone, tipo, limite_centavos AS limite FROM categorias WHERE ?1 IS NULL OR tipo = ?1 ORDER BY id', [tipo ?? null]);
  }

  criarCategoria(nome: string, tipo: TipoDeLancamento): Promise<number> {
    return this.escrever(async (banco) => {
      const { lastInsertRowId } = await banco.runAsync(
        `INSERT INTO categorias (nome, icone, tipo) VALUES (?, 'pricetag-outline', ?)`, [nome, tipo]);
      return lastInsertRowId;
    });
  }

  /** Null tira o limite. */
  definirLimite(categoriaId: number, limite: Centavos | null): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync(`UPDATE categorias SET limite_centavos = ? WHERE id = ? AND tipo = 'gasto'`, [limite, categoriaId]);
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

  /** O final da compra, e se o dono foi escolhido à mão: sem escolha, quem responde é o final, no cartão em que ela ficar. */
  donoGravado(id: number): Promise<{ final: string | null; escolhido: number } | null> {
    return this.banco.getFirstAsync(`SELECT ${FINAL_USADO} AS final, l.pessoa_escolhida AS escolhido FROM lancamentos l WHERE l.id = ?`, [id]);
  }

  lancamentosDoMes(competencia: Competencia): Promise<Lancamento[]> {
    return this.banco.getAllAsync<Lancamento>(
      `${SELECT_LANCAMENTO} WHERE l.data LIKE ? || '-%' ORDER BY l.data DESC, l.id DESC`, [competencia]);
  }

  /** Todos, do mais novo ao mais antigo, com os nomes que só o banco e a nota usam. */
  todosOsLancamentos(): Promise<LancamentoComNomes[]> {
    return this.banco.getAllAsync<LancamentoComNomes>(
      `${SELECT_LANCAMENTO.replace('SELECT', `SELECT l.loja,
         m.modalidade IS 'convenio' AND NOT EXISTS (SELECT 1 FROM parcelas p WHERE p.lancamento_id = l.id AND ${E_GASTO}) AS daFolhaDeOutro,
         (SELECT group_concat(b.descricao, ' ') FROM compras_do_banco b WHERE b.lancamento_id = l.id) AS noBanco,`)}
       ORDER BY l.data DESC, l.id DESC`, []);
  }

  /** O que o dono do app gastou, em cada mês da compra e em cada categoria. */
  gastosPorMes(): Promise<GastoDoMes[]> {
    return this.banco.getAllAsync<GastoDoMes>(
      `SELECT ${MES_DA_PARCELA} AS mes, l.categoria_id AS categoriaId, SUM(${VALOR_COM_SINAL}) AS total
       ${PARCELAS_COM_MEIO} WHERE ${E_MEU} AND ${E_GASTO} GROUP BY 1, 2 ORDER BY 1`, []);
  }

  /** O mês da primeira compra à vista. Antes dele, só há parcelas de compras antigas. */
  async primeiroMesDeGasto(): Promise<Competencia | null> {
    const linha = await this.banco.getFirstAsync<{ mes: Competencia | null }>(
      `SELECT MIN(substr(l.data, 1, 7)) AS mes ${PARCELAS_COM_MEIO}
       WHERE l.tipo = 'gasto' AND l.quantidade_parcelas = 1 AND ${E_MEU} AND ${E_GASTO}`, []);
    return linha?.mes ?? null;
  }

  /** O que entrou nessa soma. `categoriaId` null é o que está sem categoria. */
  itensDoGasto(competencia: Competencia, categoriaId: number | null): Promise<ParcelaDoMes[]> {
    return this.banco.getAllAsync<ParcelaDoMes>(
      `${SELECT_PARCELA} WHERE ${MES_DA_PARCELA} = ? AND l.categoria_id IS ? AND ${E_MEU} AND ${E_GASTO}
       ORDER BY l.data DESC, l.id DESC`, [competencia, categoriaId]);
  }

  /** As parcelas que, contando do dia da compra, caem neste mês. A primeira já aparece como a própria compra. */
  parcelasDoMes(competencia: Competencia): Promise<ParcelaDoMes[]> {
    return this.banco.getAllAsync<ParcelaDoMes>(
      `${SELECT_PARCELA} WHERE p.numero > 1 AND ${MES_DA_PARCELA} = ?
       ORDER BY l.data DESC, l.id DESC`, [competencia]);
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
      await aplicarDonos(banco);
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
      await this.acertarLigacoes(banco);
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
    await gravarDono(banco, lastInsertRowId, dados.pessoaId);
    await gravarConta(banco, lastInsertRowId, dados);
    return lastInsertRowId;
  }

  /**
   * `mudouOMes` recalcula mesmo com o ajuste igual: o cartão ou o convênio pode ter outra regra desde
   * que a compra foi gravada.
   */
  editarLancamento(id: number, dados: DadosDoLancamento, mudouOMes = false): Promise<void> {
    return this.escrever(async (banco) => {
      await this.regravar(banco, id, dados, mudouOMes);
      await this.acertarLigacoes(banco);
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
    // A resposta do final é de cada cartão, e a da devolução só vale para ela. A regra de agora é aplicada no fim da gravação.
    if (dados.meioId !== antes.meioId || dados.tipo !== antes.tipo) {
      await banco.runAsync('UPDATE lancamentos SET pessoa_id = NULL WHERE id = ? AND pessoa_escolhida = 0', [id]);
    }
    await gravarDono(banco, id, dados.pessoaId);
    await gravarConta(banco, id, dados);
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
      const convenios = await banco.getAllAsync<{ id: number }>(
        'SELECT m.id FROM meios m JOIN lancamentos l ON l.entrada_fixa_id = m.desconto_entrada_id WHERE l.id = ?', [id]);
      await banco.runAsync('DELETE FROM lancamentos WHERE id = ?', [id]);
      // Sem o salário, a compra que passou para o próximo por ele ter caído antes volta para o mês dela.
      for (const convenio of convenios) await this.refazerDescontos(banco, convenio.id);
      await aplicarDonos(banco);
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

  /** Quanto do total é de quem mais usa o cartão. */
  async parteDosOutros(meioId: number, fatura: Competencia): Promise<Centavos> {
    const linha = await this.banco.getFirstAsync<{ total: number }>(
      `SELECT COALESCE(SUM(${VALOR_COM_SINAL}), 0) AS total
       FROM parcelas p JOIN lancamentos l ON l.id = p.lancamento_id
       WHERE l.meio_id = ? AND p.competencia = ? AND l.pessoa_id IS NOT NULL`, [meioId, fatura]);
    return linha?.total ?? 0;
  }

  itensDaFatura(meioId: number, fatura: Competencia): Promise<ItemDaFatura[]> {
    return this.banco.getAllAsync<ItemDaFatura>(
      `SELECT l.id AS lancamentoId, l.descricao, l.data, ${VALOR_COM_SINAL} AS valor, p.numero,
              l.quantidade_parcelas AS parcelas, c.icone AS categoriaIcone, l.pessoa_id AS donoId, dono.nome AS donoNome
       FROM parcelas p
       JOIN lancamentos l ON l.id = p.lancamento_id
       LEFT JOIN categorias c ON c.id = l.categoria_id
       LEFT JOIN pessoas dono ON dono.id = l.pessoa_id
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
    const totais = await this.banco.getFirstAsync<Omit<MovimentoDoPeriodo, 'porCategoria' | 'dosOutros'>>(
      `SELECT COALESCE(SUM(CASE WHEN ${PESA_NA_SAIDA} THEN ${VALOR_COM_SINAL} ELSE 0 END), 0) AS sai,
              COALESCE(SUM(CASE WHEN ${PESA_NA_SAIDA} OR m.modalidade IS NOT NULL OR l.entrada_fixa_id IS NOT NULL
                THEN 0 ELSE p.valor_centavos END), 0) AS entraAvulsa,
              COALESCE(SUM(CASE WHEN ${GASTO_NO_VALE} THEN p.valor_centavos ELSE 0 END), 0) AS noVale
       ${PARCELAS_COM_MEIO} WHERE ${noPeriodo} AND ${E_MEU}`, limites);
    const porCategoria = await this.banco.getAllAsync<TotalDaCategoria>(
      `SELECT ${CATEGORIA_COM_TOTAL}
       ${PARCELAS_COM_MEIO} LEFT JOIN categorias c ON c.id = l.categoria_id
       WHERE ${noPeriodo} AND ${E_MEU} AND (${PESA_NA_SAIDA} OR ${GASTO_NO_VALE})
       GROUP BY c.id`, limites);
    const dosOutros = await this.banco.getAllAsync<{ nome: string; total: Centavos }>(
      `SELECT pe.nome, SUM(${VALOR_COM_SINAL}) AS total
       ${PARCELAS_COM_MEIO} JOIN pessoas pe ON pe.id = l.pessoa_id
       WHERE ${noPeriodo} GROUP BY pe.id HAVING total <> 0 ORDER BY total DESC`, limites);
    return { sai: 0, entraAvulsa: 0, noVale: 0, ...totais, porCategoria, dosOutros };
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
       ${PARCELAS_COM_MEIO} WHERE ${PESA_NA_SAIDA} AND ${E_MEU} AND ${DIA_DO_DINHEIRO} >= ?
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
      const id = await this.inserirEntrada(banco, entrada, mes, data, valor);
      await this.acertarLigacoes(banco);
      return id;
    });
  }

  /** O salário que o banco mostrou: valem o dia, o valor e a conta dele. */
  confirmarPeloBanco(entrada: EntradaFixa, mes: Competencia, aoAbrir: { id: number; valor: Centavos }): Promise<void> {
    return this.escrever(async (banco) => {
      const { id: compraId, dia, valor, meioId } = await lerEntradaAberta(banco, aoAbrir);
      const id = await this.inserirEntrada(banco, { ...entrada, meioId }, mes, dia, valor);
      await banco.runAsync(`UPDATE lancamentos SET origem = 'importacao' WHERE id = ?`, [id]);
      await marcarLancada(banco, compraId, id);
      // Pode ter caído antes do dia previsto, e o que foi comprado no convênio depois disso é do próximo.
      await this.passarParaOProximoSalario(banco, id);
    });
  }

  /** A receita que a pessoa já tinha lançado era o salário deste mês. */
  dizerQueEraEntrada(lancamentoId: number, entradaId: number, mes: Competencia): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync(
        `UPDATE lancamentos SET entrada_fixa_id = ?, entrada_fixa_mes = ? WHERE id = ? AND tipo = 'receita' AND entrada_fixa_id IS NULL`, [entradaId, mes, lancamentoId]);
      await this.passarParaOProximoSalario(banco, lancamentoId);
    });
  }

  /** O que entrou em contas e não é o salário nem outra entrada fixa. */
  receitasAvulsas(de: Dia, ate: Dia): Promise<Lancado[]> {
    return this.banco.getAllAsync(
      `SELECT l.id, l.meio_id AS meioId, l.tipo, l.descricao, l.valor_centavos AS valor, 1 AS parcelas, l.data
       FROM lancamentos l JOIN meios m ON m.id = l.meio_id
       WHERE l.tipo = 'receita' AND l.entrada_fixa_id IS NULL AND m.tipo <> 'credito' AND m.modalidade IS NULL AND l.data BETWEEN ? AND ? ORDER BY l.data`, [de, ate]);
  }

  private async inserirEntrada(banco: Banco, entrada: EntradaFixa, mes: Competencia, data: Dia, valor: Centavos): Promise<number> {
    const categoria = await banco.getFirstAsync<{ id: number }>(
      `SELECT id FROM categorias WHERE tipo = 'receita' ORDER BY nome = ? DESC, id LIMIT 1`,
      [entrada.meioTipo === 'vale' ? 'Outras receitas' : 'Salário']);
    return this.inserirLancamento(banco, {
      tipo: 'receita', descricao: entrada.descricao, valor, data, meioId: entrada.meioId,
      categoriaId: categoria?.id ?? null, parcelas: 1, ajusteFatura: 0,
    }, { entradaId: entrada.id, mes });
  }

  // Investimentos

  async investimentos(): Promise<Investimento[]> {
    const [investimentos, registros] = await Promise.all([
      this.banco.getAllAsync<Omit<Investimento, 'registros' | 'noBanco'> & { noBanco: number | null }>(
        'SELECT id, nome, instituicao, tipo, vencimento, no_banco AS noBanco FROM investimentos ORDER BY id', []),
      this.banco.getAllAsync<LinhaDeRegistro>(
        `SELECT id, investimento_id AS investimentoId, tipo, data, valor_centavos AS valor, total
         FROM registros_de_investimento ORDER BY data, id`, []),
    ]);
    return investimentos.map((i) => ({
      ...i,
      noBanco: sim(i.noBanco),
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
    return this.banco.getAllAsync(
      `SELECT id, item_id AS itemId, instituicao, investimentos_lidos_em AS investimentosLidosEm, investimentos_de AS investimentosDe
       FROM pluggy_conexoes ORDER BY id`, []);
  }

  /** O mesmo banco, autorizado de novo com outro código. O que já veio fica à vista até a primeira leitura com o novo. */
  trocarConexao(id: number, itemId: string): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM preferencias WHERE chave = ?', [BUSCA_DO_BANCO]);
      await banco.runAsync('UPDATE pluggy_conexoes SET item_id = ?, investimentos_lidos_em = NULL WHERE id = ?', [itemId, id]);
    });
  }

  criarConexao(itemId: string, instituicao: string): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('DELETE FROM preferencias WHERE chave = ?', [BUSCA_DO_BANCO]);
      await banco.runAsync('INSERT INTO pluggy_conexoes (item_id, instituicao) VALUES (?, ?) ON CONFLICT (item_id) DO NOTHING', [itemId, instituicao]);
    });
  }

  removerConexao(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      // O cadastro dado como "o mesmo" podia ser deste banco, a não ser que ele nunca tenha mostrado nada e ainda haja outro.
      await banco.runAsync(
        `UPDATE investimentos SET no_banco = NULL WHERE no_banco = 1 AND (EXISTS (SELECT 1 FROM posicoes_do_banco WHERE conexao_id = ?)
           OR NOT EXISTS (SELECT 1 FROM pluggy_conexoes WHERE id <> ?))`, [id, id]);
      await banco.runAsync('DELETE FROM pluggy_conexoes WHERE id = ?', [id]);
      await this.descartarNovas(banco);
    });
  }

  desligarPluggy(): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.execAsync(`DELETE FROM pluggy_chaves; DELETE FROM pluggy_conexoes;
        UPDATE investimentos SET no_banco = NULL WHERE no_banco = 1;`);
      await this.descartarNovas(banco);
    });
  }

  // Investimentos que vêm do banco

  posicoes(): Promise<PosicaoDoBanco[]> {
    return lerPosicoes(this.banco);
  }

  /**
   * `investimentos` é a lista inteira do banco, e `reservas`, o saldo reservado de cada conta que o informou. O que falta na
   * lista não foi resgatado: só deixa de se atualizar, e `porQueFicaFora` decide.
   */
  receberPosicoes({ id: conexaoId, itemId }: Pick<Conexao, 'id' | 'itemId'>,
    { investimentos, reservas, lidosEm, investimentosDe, dadosDe }: PosicoesRecebidas): Promise<void> {
    return this.escrever(async (banco) => {
      // Durante a busca, o banco pode ter sido trocado ou tirado, e o próximo adicionado pode herdar o número dele.
      const conexao = await banco.getFirstAsync<{ lidosEm: string | null }>(
        'SELECT investimentos_lidos_em AS lidosEm FROM pluggy_conexoes WHERE id = ? AND item_id = ?', [conexaoId, itemId]);
      if (!conexao) return;
      const antes = await banco.getAllAsync<{ id: string; contaId: string | null; dia: Dia; liquido: Centavos | null }>(
        'SELECT id, conta_id AS contaId, dia, liquido_centavos AS liquido FROM posicoes_do_banco WHERE conexao_id = ?', [conexaoId]);
      const todas = [...investimentos, ...reservas.flatMap((r) => r.reservas)];
      const vindas = todas.filter((p) => !p.encerrada);
      const dias = new Map(investimentos.map((p) => [p.id, diaDoValor(p, investimentos, investimentosDe, dadosDe)]));
      for (const p of vindas) await gravarPosicao(banco, conexaoId, p, dias.get(p.id) ?? dadosDe);

      const ficam = new Set(vindas.map((p) => p.id));
      const encerradas = new Set(todas.filter((p) => p.encerrada).map((p) => p.id));
      const contas = new Set(reservas.map((r) => r.contaId));
      const ultimoDia = [investimentosDe, ...dias.values()].reduce((maior, dia) => (dia && (!maior || dia > maior) ? dia : maior), null);
      // Com o código novo do banco, as aplicações que vieram com o antigo saem de uma vez.
      const trocou = conexao.lidosEm === null && investimentos.length > 0;
      const some = ({ contaId, dia }: { contaId: string | null; dia: Dia }) => (contaId
        ? contas.has(contaId) || diasEntre(dia, dadosDe) > DIAS_ATE_ESQUECER
        : trocou || (investimentos.length > 0 && ultimoDia !== null && diasEntre(dia, ultimoDia) > DIAS_ATE_ESQUECER));
      // Com o código novo vem o mesmo dinheiro: a antiga acaba no primeiro dia em que ele já aparece, para não contar em dobro.
      const fimDaAntiga = (dia: Dia) => vindas.flatMap((p) => dias.get(p.id) ?? []).filter((d) => d >= dia).sort()[0] ?? dia;
      const saem: string[] = [];
      for (const antiga of antes) {
        if (ficam.has(antiga.id)) continue;
        const encerrada = encerradas.has(antiga.id);
        // Fora daqui, o que falta na lista só parou de se atualizar.
        if (encerrada || (antiga.contaId ? contas.has(antiga.contaId) : trocou)) {
          await banco.runAsync('UPDATE posicoes_do_banco SET liquido_centavos = 0, bruto_centavos = NULL, dia = ? WHERE id = ?',
            [encerrada || antiga.contaId ? dadosDe : fimDaAntiga(antiga.dia), antiga.id]);
        }
        if (!encerrada && some(antiga)) saem.push(antiga.id);
      }

      // Voltou com um valor de antes do zero: o banco a deu como encerrada por engano.
      for (const { id } of antes.filter((a) => a.liquido === 0 && ficam.has(a.id))) {
        await banco.runAsync(
          `DELETE FROM historico_das_posicoes WHERE posicao_id = ? AND liquido_centavos = 0
             AND dia > (SELECT dia FROM posicoes_do_banco WHERE id = posicao_id AND liquido_centavos IS NOT 0)`, [id]);
      }
      // Quem acabou ganha um único zero.
      await banco.runAsync(
        `INSERT INTO historico_das_posicoes (posicao_id, dia, ${NO_HISTORICO.join(', ')})
         SELECT id, dia, ${NO_HISTORICO.join(', ')} FROM posicoes_do_banco p
         WHERE conexao_id = ? AND COALESCE(liquido_centavos, bruto_centavos) IS NOT NULL
           AND (liquido_centavos IS NOT 0 OR (SELECT COALESCE(h.liquido_centavos, h.bruto_centavos) FROM historico_das_posicoes h
             WHERE h.posicao_id = p.id ORDER BY h.dia DESC LIMIT 1) <> 0)
         ON CONFLICT (posicao_id, dia) DO UPDATE SET ${NO_HISTORICO.map((c) => `${c} = excluded.${c}`).join(', ')}`, [conexaoId]);
      for (const id of saem) await banco.runAsync('DELETE FROM posicoes_do_banco WHERE id = ?', [id]);

      // Um banco que passou a mostrar investimentos pode ter algum que a pessoa disse não estar em nenhum.
      const tem = (lista: { contaId: string | null }[]) => lista.some((p) => p.contaId === null);
      if (tem(vindas) ? !tem(antes) : vindas.length > 0 && antes.length === 0) {
        await banco.runAsync('UPDATE investimentos SET no_banco = NULL WHERE no_banco = 0', []);
      }
      // Lista vazia no lugar de uma que tinha algo pode ser falta de autorização: nada envelhece, e a próxima busca lê de novo.
      if (investimentos.length === 0 && antes.some((a) => a.contaId === null && a.liquido !== 0)) return;
      await banco.runAsync('UPDATE pluggy_conexoes SET investimentos_lidos_em = ?, investimentos_de = ? WHERE id = ?', [lidosEm, investimentosDe, conexaoId]);

      // Quem mandou somar uma aplicação que parecia parada não quer dizer que ela conte para sempre: quando o banco volta a
      // atualizá-la, o app volta a decidir.
      const deste = (await lerPosicoes(banco)).filter((p) => p.conexaoId === conexaoId);
      const andou = (p: PosicaoDoBanco) => antes.some((a) => a.id === p.id && a.dia < p.dia);
      for (const p of deste.filter((d) => d.contar && andou(d) && porQueFicaFora(d, deste, investimentosDe) === null)) {
        await banco.runAsync('UPDATE posicoes_do_banco SET contar = NULL WHERE id = ?', [p.id]);
      }
    });
  }

  /** Null devolve a decisão ao app. */
  contarPosicao(id: string, contar: boolean | null): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('UPDATE posicoes_do_banco SET contar = ? WHERE id = ?', [contar === null ? null : Number(contar), id]);
    });
  }

  dizerSeEstaNoBanco(investimentoId: number, noBanco: boolean): Promise<void> {
    return this.escrever(async (banco) => {
      await banco.runAsync('UPDATE investimentos SET no_banco = ? WHERE id = ?', [Number(noBanco), investimentoId]);
    });
  }

  // Compras que vêm do banco

  contasLigadas(): Promise<ContaLigada[]> {
    return this.banco.getAllAsync(
      `SELECT conta_id AS contaId, conexao_id AS conexaoId, meio_id AS meioId, desde, lida_em AS lidaEm, entradas_desde AS entradasDesde
       FROM pluggy_contas ORDER BY rowid`, []);
  }

  /**
   * Serve também para trocar o meio ou o dia: o que ainda não foi tratado vem de novo do banco. `noLugarDe` é a mesma conta
   * com o código antigo: solta antes, o que já foi tratado nela é reconhecido na nova.
   */
  ligarConta({ contaId, conexaoId, meioId, desde }: Omit<ContaLigada, 'lidaEm' | 'entradasDesde'>, noLugarDe: string | null = null): Promise<void> {
    return this.escrever(async (banco) => {
      // Pedir um dia anterior traz também as entradas de lá. Trocar só o código ou o meio não pode desenterrar as antigas.
      const antes = await banco.getFirstAsync<{ entradasDesde: Dia | null }>(
        'SELECT entradas_desde AS entradasDesde FROM pluggy_contas WHERE conta_id IN (?, ?) AND desde <= ?', [contaId, noLugarDe, desde]);
      await banco.runAsync('DELETE FROM pluggy_contas WHERE conta_id IN (?, ?)', [contaId, noLugarDe]);
      await this.descartarNovas(banco);
      await banco.runAsync('UPDATE compras_do_banco SET meio_id = ? WHERE conta_id = ?', [meioId, contaId]);
      await banco.runAsync('INSERT INTO pluggy_contas (conta_id, conexao_id, meio_id, desde, entradas_desde) VALUES (?, ?, ?, ?, ?)',
        [contaId, conexaoId, meioId, desde, antes?.entradasDesde ?? null]);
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
    await aplicarDonos(banco);
  }

  comprasDoBanco(): Promise<CompraDoBanco[]> {
    return lerCompras(this.banco);
  }

  /** O que o banco mostra que saiu e a pessoa ainda não viu. */
  gastosDoBancoEmAberto(): Promise<CompraDoBanco[]> {
    return lerCompras(this.banco, `WHERE c.situacao = 'nova' AND c.tipo = 'gasto'`);
  }

  async quantasParaConferir(): Promise<number> {
    return (await this.banco.getFirstAsync<{ n: number }>(
      `SELECT count(*) AS n FROM compras_do_banco WHERE situacao = 'nova' OR (motivo = 'valor' AND lancamento_id IS NOT NULL)`, []))?.n ?? 0;
  }

  /**
   * `vindas` é tudo o que o banco tem na conta de `inicio` em diante. O que a pessoa já decidiu não muda; o que ela
   * ainda não viu fica igual ao que o banco diz agora.
   */
  receberDoBanco(contaId: string, inicio: Dia, vindas: CompraLida[], lidaEm: string | null, entradasDesde: Dia | null = null): Promise<void> {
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
      await banco.runAsync('UPDATE pluggy_contas SET lida_em = ?, entradas_desde = ? WHERE conta_id = ?', [lidaEm, entradasDesde, contaId]);
      await banco.runAsync(
        `UPDATE compras_do_banco AS c SET motivo = 'pagamento'
         WHERE situacao = 'nova' AND motivo IS NULL AND tipo = 'gasto' AND meio_id IN (SELECT id FROM meios WHERE tipo = 'conta')
           AND EXISTS (SELECT 1 FROM compras_do_banco p JOIN meios m ON m.id = p.meio_id
             WHERE m.tipo = 'credito' AND p.motivo = 'fatura' AND p.valor_centavos = c.valor_centavos AND abs(julianday(p.dia) - julianday(c.dia)) <= 3)`, []);
      await this.acertarLigacoes(banco);
    });
  }

  /** Lançamentos que podem ser uma compra do banco, até os ligados a uma que ele parou de mostrar: ela pode ter voltado diferente. */
  lancamentosLivres(desde: Dia): Promise<Lancado[]> {
    return this.banco.getAllAsync<Lancado>(`${selectLivres('AND c.sumiu = 0')} AND l.data >= ? ORDER BY l.id`, [desde]);
  }

  private async acertarLigacoes(banco: Banco): Promise<void> {
    await this.ligarAsIguais(banco);
    await aplicarDonos(banco);
  }

  private async ligarAsIguais(banco: Banco): Promise<void> {
    const semLancamento = (await lerCompras(banco, 'WHERE c.lancamento_id IS NULL')).filter((c) => !descartada(c));
    if (!semLancamento.some((c) => c.situacao === 'nova')) return;
    const livres = await banco.getAllAsync<Lancado>(`${selectLivres()} ORDER BY l.id`, []);
    const ligadas = ligarIguais(semLancamento, livres);
    const salarios = ligarSalarios(semLancamento.filter((c) => !ligadas.has(c.id)), livres.filter((l) => ![...ligadas.values()].includes(l.id)));
    // Antes de marcar, enquanto ainda são novas. O que a pessoa digitou com outro nome também paga a conta que o banco reconhece.
    const pagam = ligadas.size > 0 ? pagasPeloBanco(await lerContas(this), semLancamento, hoje()) : null;
    for (const [compra, lancamento] of [...ligadas, ...salarios]) {
      const lancado = livres.find((l) => l.id === lancamento)!;
      const pode = lancado.contaFixaId ? undefined : pagam?.get(compra)?.contas[0];
      const paga = pode?.certa ? pode : null;
      // Outro Pix para quem recebe o aluguel não pode pagar o aluguel calado: fica na lista, e a pessoa diz.
      if (paga && !valorPerto(lancado.valor, paga.conta)) continue;
      await marcarLancada(banco, compra, lancamento);
      if (paga) await ligarAConta(banco, lancamento, ocorrenciaDe(paga));
    }
  }

  /**
   * Os nomes e as categorias que a pessoa deu ao que o banco chama de outro jeito, do mais recente ao mais antigo. O nome
   * de uma conta fixa é só do pagamento dela, e não de tudo o que se compra no mesmo lugar: por isso vem marcado.
   */
  nomesDados(): Promise<{ doBanco: string; noCartao: number; descricao: string; categoriaId: number | null; tipo: TipoDeLancamento; daConta: 0 | 1 }[]> {
    return this.banco.getAllAsync(
      `SELECT c.descricao AS doBanco, m.tipo = 'credito' AS noCartao, l.descricao, l.categoria_id AS categoriaId, l.tipo, l.conta_fixa_id IS NOT NULL AS daConta
       FROM compras_do_banco c JOIN lancamentos l ON l.id = c.lancamento_id JOIN meios m ON m.id = c.meio_id
       ORDER BY l.id DESC`, []);
  }

  /** Quantas vezes cada categoria foi usada. `ate` fica de fora. */
  async usoDasCategorias(de: Dia, ate: Dia): Promise<Map<number, number>> {
    const linhas = await this.banco.getAllAsync<{ id: number; vezes: number }>(
      'SELECT categoria_id AS id, count(*) AS vezes FROM lancamentos WHERE data >= ? AND data < ? AND categoria_id IS NOT NULL GROUP BY categoria_id', [de, ate]);
    return new Map(linhas.map(({ id, vezes }) => [id, vezes]));
  }

  /** A categoria de cada lançamento que o banco também mostra, inclusive o pagamento de conta fixa. */
  async categoriasDoQueVeioDoBanco(): Promise<Map<number, number>> {
    const linhas = await this.banco.getAllAsync<{ id: number; categoriaId: number }>(
      `SELECT id, categoria_id AS categoriaId FROM lancamentos
       WHERE categoria_id IS NOT NULL AND id IN (SELECT lancamento_id FROM compras_do_banco)`, []);
    return new Map(linhas.map((l) => [l.id, l.categoriaId]));
  }

  /** `aoAbrir` é a compra como a tela a mostrou: se o banco ou a pessoa mudou algo desde então, ela precisa ver antes. */
  lancarCompra(aoAbrir: CompraDoBanco, dados: DadosDoLancamento): Promise<void> {
    return this.escrever(async (banco) => {
      const [compra] = await lerCompras(banco, 'WHERE c.id = ?', [aoAbrir.id]);
      if (!compra || compra.parteDe !== null || (['lancamentoId', 'parcelas', 'dia'] as const).some((c) => compra[c] !== aoAbrir[c]) || !mesmoValor(compra.valor, aoAbrir.valor, compra.parcelas)) {
        throw new Error(MUDOU_NO_BANCO);
      }
      await this.lembrarDaPergunta(banco, compra);
      await this.inserirDoBanco(banco, compra.id, dados);
      await this.acertarLigacoes(banco);
    });
  }

  /** Pula as que mudaram entre a tela aparecer e a pessoa confirmar: continuam na lista, para ela ver. Devolve quantas lançou. */
  lancarNovas(compras: { id: number; dados: DadosDoLancamento }[]): Promise<number> {
    return this.escrever(async (banco) => {
      const novas = await lerCompras(banco, `WHERE situacao = 'nova' AND motivo IS NULL`);
      const iguais = compras.filter(({ id, dados }) => novas.some((n) => n.id === id && n.valor === dados.valor && n.dia === dados.data));
      for (const { id, dados } of iguais) await this.inserirDoBanco(banco, id, dados);
      await aplicarDonos(banco);
      return iguais.length;
    });
  }

  private async inserirDoBanco(banco: Banco, compraId: number, dados: DadosDoLancamento): Promise<void> {
    const id = await this.inserirLancamento(banco, dados);
    await banco.runAsync(`UPDATE lancamentos SET origem = 'importacao' WHERE id = ?`, [id]);
    await marcarLancada(banco, compraId, id);
  }

  /**
   * A pessoa disse que é a mesma. Valem o cartão, o valor e as parcelas do banco; o dia, o nome e a categoria ficam os dela.
   * `paga` é a conta fixa que o banco reconhece nesta compra.
   */
  ligarCompra(compraId: number, lancamentoId: number, paga: Ocorrencia | null = null): Promise<void> {
    return this.escrever(async (banco) => {
      const [compra] = await lerCompras(banco, 'WHERE c.id = ?', [compraId]);
      const antes = await banco.getFirstAsync<Lancamento>(`${SELECT_LANCAMENTO} WHERE l.id = ?`, [lancamentoId]);
      if (!compra || !antes) throw new Error('Este lançamento não existe mais.');
      if (compra.parteDe !== null) throw new Error(MUDOU_NO_BANCO);
      const { meioId, parcelas } = compra;
      // A versão pendente não corrige o valor final, que já está no lançamento.
      const jaCobrada = compra.pendente && (await lerCompras(banco, 'WHERE c.lancamento_id = ? AND c.pendente = 0', [lancamentoId])).length > 0;
      const valor = jaCobrada || compra.motivo === 'moeda' || mesmoValor(compra.valor, antes.valor, parcelas) ? antes.valor : compra.valor;
      const ajusteFatura = meioId === antes.meioId ? antes.ajusteFatura : 0;
      await this.regravar(banco, lancamentoId, { ...antes, meioId, valor, parcelas, ajusteFatura });
      await marcarLancada(banco, compraId, lancamentoId);
      if (paga && !antes.contaFixaId) await ligarAConta(banco, lancamentoId, paga);
      await aplicarDonos(banco);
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
      await aplicarDonos(banco);
    });
  }

  /** O dinheiro só passou de uma conta da pessoa para outra. */
  marcarTransferencias(compras: number[]): Promise<void> {
    return this.escrever(async (banco) => {
      for (const id of compras) {
        await banco.runAsync(`UPDATE compras_do_banco SET situacao = 'fora', motivo = 'transferencia', tratada_em = ? WHERE id = ? AND situacao = 'nova'`, [hoje(), id]);
      }
    });
  }

  /** Quanto de cada entrada foi para cada fatura. Uma que o banco parou de mostrar não conta: ela volta com outro código. */
  partesRecebidas(): Promise<(Destino & { pessoaId: number })[]> {
    return this.banco.getAllAsync(
      `SELECT c.parte_de AS pessoaId, r.meio_id AS meioId, r.competencia, r.valor_centavos AS valor
       FROM partes_recebidas r JOIN compras_do_banco c ON c.id = r.compra_id WHERE c.parte_de IS NOT NULL AND c.sumiu = 0`, []);
  }

  /** A parte que alguém mandou da fatura. `jaMarcado`: a pessoa já tinha registrado à mão, e aqui só se diz de onde veio. */
  receberParte(aoAbrir: { id: number; valor: Centavos }, pessoaId: number, destinos: Destino[], jaMarcado: boolean): Promise<void> {
    return this.escrever(async (banco) => {
      const { id } = await lerEntradaAberta(banco, aoAbrir);
      const trocada = jaMarcado && await assumirParte(banco, id, pessoaId, aoAbrir.valor);
      for (const { meioId, competencia, valor } of trocada ? [] : destinos) {
        await banco.runAsync('INSERT INTO partes_recebidas (compra_id, meio_id, competencia, valor_centavos, somou) VALUES (?, ?, ?, ?, ?)',
          [id, meioId, competencia, valor, Number(!jaMarcado)]);
        if (!jaMarcado) await somarAcerto(banco, pessoaId, meioId, competencia, valor);
      }
      await banco.runAsync(`UPDATE compras_do_banco SET situacao = 'fora', parte_de = ?, tratada_em = ? WHERE id = ?`, [pessoaId, hoje(), id]);
    });
  }

  /** Não era a parte de ninguém: volta a faltar, e a entrada volta para a lista. */
  desfazerParte(compraId: number): Promise<void> {
    return this.escrever((banco) => devolverParte(banco, compraId));
  }

  // Contas fixas

  /** Também as encerradas: um gasto antigo ainda diz de qual era. */
  async contasFixas(): Promise<ContaGravada[]> {
    const linhas = await this.banco.getAllAsync<Omit<ContaGravada, 'ciclo'> & { fechamento: number | null; vencimento: number | null }>(
      `SELECT f.id, f.descricao, f.dia, f.meio_id AS meioId, f.categoria_id AS categoriaId, f.criada_em AS criadaEm, f.encerrada_em AS encerradaEm,
              m.nome AS meioNome, m.dia_fechamento AS fechamento, m.dia_vencimento AS vencimento, c.icone AS categoriaIcone,
              COALESCE((SELECT l.valor_centavos FROM lancamentos l WHERE l.conta_fixa_id = f.id AND l.conta_fixa_mes >= f.valor_desde AND ${PODE_SER_CONTA}
                ORDER BY l.conta_fixa_mes DESC LIMIT 1), f.valor_centavos) AS valor
       FROM contas_fixas f JOIN meios m ON m.id = f.meio_id LEFT JOIN categorias c ON c.id = f.categoria_id
       ORDER BY f.dia, f.descricao COLLATE NOCASE`, []);
    return linhas.map(({ fechamento, vencimento, ...conta }) => ({ ...conta, ciclo: fechamento === null ? null : { diaFechamento: fechamento, diaVencimento: vencimento! } }));
  }

  /** O que virou estorno, parcelado ou de outra pessoa não conta. A ligação fica guardada: se a pessoa se enganou, ela volta. */
  pagamentosDeContas(): Promise<PagamentoDeConta[]> {
    return this.banco.getAllAsync(
      `SELECT l.conta_fixa_id AS contaId, l.conta_fixa_mes AS mes, l.id AS lancamentoId, c.descricao AS noBanco, c.documento, m.tipo = 'dinheiro' AS emDinheiro
       FROM lancamentos l JOIN meios m ON m.id = l.meio_id LEFT JOIN compras_do_banco c ON c.lancamento_id = l.id
       WHERE l.conta_fixa_id IS NOT NULL AND ${PODE_SER_CONTA} ORDER BY l.conta_fixa_mes, l.id`, []);
  }

  contasDispensadas(): Promise<Ocorrencia[]> {
    return this.banco.getAllAsync('SELECT conta_id AS contaId, mes FROM contas_dispensadas', []);
  }

  /** O que já foi lançado e pode ser o pagamento de uma conta. Se veio do banco, com o texto de lá. */
  gastosSemConta(desde: Dia): Promise<GastoAvulso[]> {
    return this.banco.getAllAsync<Omit<GastoAvulso, 'noCredito'> & { noCredito: number }>(
      `SELECT l.id, l.descricao AS nome, COALESCE(c.descricao, l.descricao) AS descricao, c.documento, l.valor_centavos AS valor, l.data AS dia, m.tipo = 'credito' AS noCredito
       FROM lancamentos l JOIN meios m ON m.id = l.meio_id LEFT JOIN compras_do_banco c ON c.lancamento_id = l.id
       WHERE l.conta_fixa_id IS NULL AND ${PODE_SER_CONTA} AND l.data >= ? GROUP BY l.id ORDER BY l.data DESC, l.id DESC`, [desde])
      .then((linhas) => linhas.map((l) => ({ ...l, noCredito: l.noCredito === 1 })));
  }

  /** `pagamento` é um gasto já lançado que é dela. Sem categoria escolhida, vale a dele. */
  criarContaFixa(dados: DadosDaContaFixa, pagamento: { lancamentoId: number; mes: Competencia } | null = null): Promise<number> {
    return this.escrever(async (banco) => {
      const doGasto = pagamento && await banco.getFirstAsync<{ categoriaId: number | null; data: Dia }>('SELECT categoria_id AS categoriaId, data FROM lancamentos WHERE id = ?', [pagamento.lancamentoId]);
      const contaId = await inserirConta(banco, { ...dados, categoriaId: dados.categoriaId ?? doGasto?.categoriaId ?? null }, comecaEm(doGasto?.data));
      if (pagamento) await pagarCom(banco, pagamento.lancamentoId, { contaId, mes: pagamento.mes });
      return contaId;
    });
  }

  /** Um valor novo vale para os próximos meses, e não muda o que já foi pago. */
  editarContaFixa(id: number, dados: DadosDaContaFixa): Promise<void> {
    return this.escrever(async (banco) => {
      const antes = (await this.contasFixas()).find((c) => c.id === id);
      if (!antes) throw new Error('Esta conta fixa não existe mais.');
      await banco.runAsync('UPDATE contas_fixas SET descricao = ?, dia = ?, meio_id = ?, categoria_id = ? WHERE id = ?',
        [dados.descricao, dados.dia, dados.meioId, dados.categoriaId, id]);
      // Com o dia mais para o fim do mês, o vencimento do mês passado voltaria a contar.
      const esteMes = competenciaDoDia(hoje());
      const oPassadoJaNaoConta = venceEm(antes, esteMes) <= hoje() || venceEm(antes, somarMeses(esteMes, -1)) < antes.criadaEm;
      if (dados.dia !== antes.dia && oPassadoJaNaoConta) await banco.runAsync('UPDATE contas_fixas SET criada_em = MAX(criada_em, ?) WHERE id = ?', [`${esteMes}-01`, id]);
      if (dados.valor === antes.valor) return;
      const pago = await banco.getFirstAsync<{ mes: Competencia | null }>(`SELECT MAX(l.conta_fixa_mes) AS mes FROM lancamentos l WHERE l.conta_fixa_id = ? AND ${PODE_SER_CONTA}`, [id]);
      await banco.runAsync('UPDATE contas_fixas SET valor_centavos = ?, valor_desde = ? WHERE id = ?', [dados.valor, pago?.mes ? somarMeses(pago.mes, 1) : '', id]);
    });
  }

  /** A previsão some. O que já foi pago continua nos lançamentos, dizendo de que conta era. */
  encerrarContaFixa(id: number): Promise<void> {
    return this.escrever(async (banco) => {
      const paga = await banco.getFirstAsync(`SELECT 1 FROM lancamentos l WHERE l.conta_fixa_id = ? AND ${PODE_SER_CONTA} LIMIT 1`, [id]);
      if (paga) await banco.runAsync('UPDATE contas_fixas SET encerrada_em = ? WHERE id = ?', [hoje(), id]);
      else await banco.runAsync('DELETE FROM contas_fixas WHERE id = ?', [id]);
    });
  }

  /** Nestes meses não tem. */
  dispensarConta(contaId: number, meses: Competencia[]): Promise<void> {
    return this.escrever(async (banco) => {
      for (const mes of meses) await banco.runAsync('INSERT OR IGNORE INTO contas_dispensadas (conta_id, mes) VALUES (?, ?)', [contaId, mes]);
    });
  }

  voltarAContar({ contaId, mes }: Ocorrencia): Promise<void> {
    return this.escrever(async (banco) => { await banco.runAsync('DELETE FROM contas_dispensadas WHERE conta_id = ? AND mes = ?', [contaId, mes]); });
  }

  /** Um gasto já lançado é o pagamento deste mês. */
  pagarConta(lancamentoId: number, ocorrencia: Ocorrencia): Promise<void> {
    return this.escrever((banco) => pagarCom(banco, lancamentoId, ocorrencia));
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
  type Linha = Omit<CompraDoBanco, 'ids' | 'lancadaDaqui' | 'pendente' | 'contaLigada' | 'noCredito' | 'donoDoFinal' | 'donoEscolhido' | 'sumiu'> & {
    ids: string | null; origem: string | null; pendente: number; sumiu: number; contaLigada: number; noCredito: number;
    respondido: number; donoDoFinal: number | null; donoEscolhido: number | null;
  };
  const linhas = await banco.getAllAsync<Linha>(
    `SELECT c.id, c.conta_id AS contaId, c.meio_id AS meioId, c.tipo, c.descricao, c.valor_centavos AS valor, c.parcelas, c.dia, c.pendente, c.ramo,
            c.final, c.operacao, c.documento, c.parte_de AS parteDe, d.final IS NOT NULL AS respondido, d.pessoa_id AS donoDoFinal, l.pessoa_id AS donoDoLancado, l.pessoa_escolhida AS donoEscolhido,
            c.motivo, c.situacao, c.sumiu, c.tratada_em AS tratadaEm, c.respondida_com AS respondidaCom,
            c.lancamento_id AS lancamentoId, l.origem, l.valor_centavos AS valorLancado, l.meio_id AS meioDoLancado, m.tipo = 'credito' AS noCredito,
            EXISTS (SELECT 1 FROM pluggy_contas WHERE conta_id = c.conta_id) AS contaLigada,
            (SELECT group_concat(id) FROM transacoes_do_banco WHERE compra_id = c.id) AS ids
     FROM compras_do_banco c JOIN meios m ON m.id = c.meio_id LEFT JOIN lancamentos l ON l.id = c.lancamento_id
       LEFT JOIN donos_dos_finais d ON d.meio_id = c.meio_id AND d.final = c.final
     ${onde} ORDER BY c.dia DESC, c.id`, valores);
  return linhas.map(({ ids, origem, pendente, sumiu, contaLigada, noCredito, respondido, donoDoFinal, donoEscolhido, ...l }) => ({
    ...l, ...(respondido ? { donoDoFinal } : {}), donoEscolhido: donoEscolhido === 1, pendente: pendente === 1, sumiu: sumiu === 1, contaLigada: contaLigada === 1,
    noCredito: noCredito === 1, ids: ids?.split(',') ?? [], lancadaDaqui: origem === 'importacao',
  }));
}

async function inserirCompra(banco: Banco, c: CompraLida, contaId: string, meioId: number): Promise<number> {
  const { lastInsertRowId } = await banco.runAsync(
    `INSERT INTO compras_do_banco (conta_id, meio_id, tipo, descricao, valor_centavos, parcelas, dia, pendente, ramo, final, operacao, documento, motivo, situacao, tratada_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [contaId, meioId, c.tipo, c.descricao, c.valor, c.parcelas, c.dia, Number(c.pendente), c.ramo, c.final, c.operacao, c.documento, c.motivo,
      ...(ficaDeFora(c.motivo) ? ['fora', hoje()] : ['nova', null])]);
  return lastInsertRowId;
}

async function atualizarCompra(banco: Banco, antes: CompraDoBanco, agora: CompraLida, contaId: string): Promise<void> {
  // Depois de cobrada, a parcela pode parar de dizer o dia da compra: vale o que ela dizia.
  const esqueceuODia = agora.motivo === 'dia' && antes.motivo !== 'dia';
  // Sem o dia, a parcela pode ser de outra compra igual, feita no cartão de outra pessoa. O final da primeira é o que vale.
  const final = esqueceuODia && antes.final ? antes.final : agora.final;
  const nova = antes.situacao === 'nova';
  const saiu = nova && ficaDeFora(agora.motivo);
  await banco.runAsync(
    `UPDATE compras_do_banco SET conta_id = ?, descricao = ?, valor_centavos = ?, parcelas = ?, dia = ?, pendente = ?, ramo = ?,
       final = COALESCE(?, final), operacao = COALESCE(?, operacao), documento = COALESCE(?, documento), motivo = ?, situacao = ?, tratada_em = ?, sumiu = 0
     WHERE id = ?`,
    [contaId, agora.descricao, agora.valor, agora.parcelas, esqueceuODia ? antes.dia : agora.dia, Number(agora.pendente), agora.ramo, final, agora.operacao, agora.documento,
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

/** `donoId` ausente deixa como está. Fora do crédito não há fatura para dividir. */
async function gravarDono(banco: Banco, lancamentoId: number, donoId: number | null | undefined): Promise<void> {
  if (donoId !== undefined) await banco.runAsync('UPDATE lancamentos SET pessoa_id = ?, pessoa_escolhida = 1 WHERE id = ?', [donoId, lancamentoId]);
  await banco.runAsync(
    `UPDATE lancamentos SET pessoa_id = NULL, pessoa_escolhida = 0 WHERE id = ? AND meio_id NOT IN (SELECT id FROM meios WHERE tipo = 'credito')`, [lancamentoId]);
}

/** Só o que o dono do app pagou de uma vez, com o dinheiro dele. */
const PODE_SER_CONTA = `l.tipo = 'gasto' AND l.quantidade_parcelas = 1 AND l.pessoa_id IS NULL AND (SELECT modalidade FROM meios WHERE id = l.meio_id) IS NULL`;

/** Os vencimentos contam do cadastro em diante. Com o primeiro pagamento mais para a frente, a partir dele. */
const comecaEm = (pagaEm?: Dia): Dia => (pagaEm && pagaEm > hoje() ? pagaEm : hoje());

async function inserirConta(banco: Banco, { descricao, valor, dia, meioId, categoriaId }: DadosDaContaFixa, criadaEm: Dia): Promise<number> {
  const { lastInsertRowId } = await banco.runAsync(
    'INSERT INTO contas_fixas (descricao, valor_centavos, dia, meio_id, categoria_id, criada_em) VALUES (?, ?, ?, ?, ?, ?)',
    [descricao, valor, dia, meioId, categoriaId, criadaEm]);
  return lastInsertRowId;
}

/** Se o mês já tem outro pagamento, este fica como um gasto qualquer. */
async function ligarAConta(banco: Banco, lancamentoId: number, { contaId, mes }: Ocorrencia): Promise<void> {
  // O que era o pagamento e deixou de servir, por ser de outra pessoa ou parcelado, não segura mais o mês.
  await banco.runAsync(`UPDATE lancamentos AS l SET conta_fixa_id = NULL, conta_fixa_mes = NULL WHERE l.conta_fixa_id = ? AND l.conta_fixa_mes = ? AND NOT (${PODE_SER_CONTA})`, [contaId, mes]);
  await banco.runAsync(
    `UPDATE OR IGNORE lancamentos AS l SET conta_fixa_id = ?, conta_fixa_mes = ?
     WHERE id = ? AND ${PODE_SER_CONTA} AND EXISTS (SELECT 1 FROM contas_fixas WHERE id = ?)`, [contaId, mes, lancamentoId, contaId]);
  await banco.runAsync('DELETE FROM contas_dispensadas WHERE conta_id = ?1 AND mes = ?2 AND EXISTS (SELECT 1 FROM lancamentos WHERE conta_fixa_id = ?1 AND conta_fixa_mes = ?2)', [contaId, mes]);
}

/** Quando foi a pessoa que disse que este é o pagamento, não dá para deixar de ligar calado. */
async function pagarCom(banco: Banco, lancamentoId: number, ocorrencia: Ocorrencia): Promise<void> {
  await ligarAConta(banco, lancamentoId, ocorrencia);
  const ligou = await banco.getFirstAsync('SELECT 1 FROM lancamentos WHERE id = ? AND conta_fixa_id = ? AND conta_fixa_mes = ?', [lancamentoId, ocorrencia.contaId, ocorrencia.mes]);
  if (!ligou) throw new Error('Este gasto não pode pagar a conta. Ele é de outra pessoa, é parcelado, ou o mês já foi pago.');
}

async function gravarConta(banco: Banco, lancamentoId: number, { contaFixa, ...dados }: DadosDoLancamento): Promise<void> {
  if (contaFixa === null) await banco.runAsync('UPDATE lancamentos SET conta_fixa_id = NULL, conta_fixa_mes = NULL WHERE id = ?', [lancamentoId]);
  if (!contaFixa) return;
  const ocorrencia = contaFixa !== 'nova' ? contaFixa
    : { contaId: await inserirConta(banco, { ...dados, dia: Number(dados.data.slice(8)) }, comecaEm(dados.data)), mes: competenciaDoDia(dados.data) };
  await ligarAConta(banco, lancamentoId, ocorrencia);
}

/** O final que o banco diz ou, sem ele, o que a foto leu. Pelo celular, o papel pode trazer um número que não é o do cartão. */
const FINAL_USADO = `COALESCE((SELECT c.final FROM compras_do_banco c WHERE c.lancamento_id = l.id AND c.final IS NOT NULL ORDER BY c.pendente, c.id LIMIT 1),
  l.final_do_cartao)`;

/** A mesma folga de `mesmoValor`: com a sobra de centavos, o total de uma parcelada muda conforme as parcelas que o banco mostra. */
const VALOR_DEVOLVIDO = (devolucao: string) => `abs(c.valor_centavos - ${devolucao}.valor_centavos) <= c.parcelas * (c.parcelas - 1)`;

/** Cada compra fica com quem usa o cartão dela. Não mexe no que foi escolhido à mão, nem onde o final não tem resposta. */
async function aplicarDonos(banco: Banco): Promise<void> {
  // A devolução que era de alguém por causa de uma compra volta ao começo: a compra pode ter saído, ou ser de outra devolução.
  await banco.runAsync(
    `UPDATE lancamentos AS l SET pessoa_id = NULL
     WHERE l.tipo = 'receita' AND l.pessoa_escolhida = 0 AND l.pessoa_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM compras_do_banco v JOIN compras_do_banco c ON c.meio_id = v.meio_id AND ${VALOR_DEVOLVIDO('v')}
         WHERE v.lancamento_id = l.id AND c.tipo = 'gasto')`, []);
  await banco.runAsync(
    `UPDATE lancamentos AS l SET pessoa_id = (SELECT d.pessoa_id FROM donos_dos_finais d WHERE d.meio_id = l.meio_id AND d.final = ${FINAL_USADO})
     WHERE l.pessoa_escolhida = 0
       AND EXISTS (SELECT 1 FROM donos_dos_finais d WHERE d.meio_id = l.meio_id AND d.final = ${FINAL_USADO} AND d.pessoa_id IS NOT l.pessoa_id)`, []);
  await aplicarDonosDasDevolucoes(banco);
}

/** Vem depois da regra do final, e acompanha a compra: se ela muda de dono, a devolução também muda. */
async function aplicarDonosDasDevolucoes(banco: Banco): Promise<void> {
  const devolucoes = await banco.getAllAsync<{ id: number; donoId: number | null; compraId: number }>(
    `SELECT l.id, l.pessoa_id AS donoId, c.id AS compraId FROM lancamentos l JOIN compras_do_banco c ON c.lancamento_id = l.id JOIN meios m ON m.id = l.meio_id
     WHERE l.tipo = 'receita' AND l.pessoa_escolhida = 0 AND m.tipo = 'credito' AND EXISTS (SELECT 1 FROM pessoas)`, []);
  if (devolucoes.length === 0) return;
  const donos = donosDasDevolucoes(await lerCompras(banco,
    `WHERE m.tipo = 'credito' AND EXISTS (SELECT 1 FROM compras_do_banco r WHERE r.tipo = 'receita' AND r.meio_id = c.meio_id AND (r.id = c.id OR ${VALOR_DEVOLVIDO('r')}))`));
  for (const { id, donoId, compraId } of devolucoes) {
    const dono = donos.get(compraId);
    if (dono !== undefined && dono !== donoId) await banco.runAsync('UPDATE lancamentos SET pessoa_id = ? WHERE id = ?', [dono, id]);
  }
}

async function somarAcerto(banco: Banco, pessoaId: number, meioId: number, competencia: Competencia, valor: Centavos): Promise<void> {
  await banco.runAsync(
    `INSERT INTO acertos (pessoa_id, meio_id, competencia, valor_centavos) VALUES (?, ?, ?, ?)
     ON CONFLICT (pessoa_id, meio_id, competencia) DO UPDATE SET valor_centavos = valor_centavos + excluded.valor_centavos`,
    [pessoaId, meioId, competencia, valor]);
}

/** Sai de todas as faturas que ela pagou, e só o que ela somou: o registrado à mão fica. */
async function devolverParte(banco: Banco, compraId: number): Promise<void> {
  const somadas = await banco.getAllAsync<Destino & { pessoaId: number }>(
    `SELECT c.parte_de AS pessoaId, r.meio_id AS meioId, r.competencia, r.valor_centavos AS valor
     FROM partes_recebidas r JOIN compras_do_banco c ON c.id = r.compra_id WHERE r.compra_id = ? AND r.somou = 1 AND c.parte_de IS NOT NULL`, [compraId]);
  for (const { pessoaId, meioId, competencia, valor } of somadas) await somarAcerto(banco, pessoaId, meioId, competencia, -valor);
  await banco.runAsync('DELETE FROM acertos WHERE valor_centavos = 0', []);
  await banco.runAsync('DELETE FROM partes_recebidas WHERE compra_id = ?', [compraId]);
  await banco.runAsync(
    `UPDATE compras_do_banco SET parte_de = NULL, situacao = 'nova', tratada_em = NULL
     WHERE id = ?1 AND parte_de IS NOT NULL AND (motivo IS NULL OR motivo NOT IN ('fatura', 'guardado', 'transferencia'))`, [compraId]);
  // A que o app já deixava de fora continua fora.
  await banco.runAsync('UPDATE compras_do_banco SET parte_de = NULL WHERE id = ?', [compraId]);
  await banco.runAsync('DELETE FROM compras_do_banco WHERE id = ? AND lancamento_id IS NULL AND sumiu = 1', [compraId]);
}

/** O banco tirou uma entrada que já era a parte de alguém e a mandou de novo: a nova fica no lugar dela, com o que ela somou. */
async function assumirParte(banco: Banco, compraId: number, pessoaId: number, valor: Centavos): Promise<boolean> {
  // Quem manda sempre a mesma quantia pode ter duas trocadas: vale a do dia mais perto.
  const antiga = await banco.getFirstAsync<{ id: number }>(
    `SELECT c.id FROM compras_do_banco c JOIN compras_do_banco nova ON nova.id = ?
     WHERE c.parte_de = ? AND c.valor_centavos = ? AND c.sumiu = 1 AND abs(julianday(c.dia) - julianday(nova.dia)) <= 5
     ORDER BY abs(julianday(c.dia) - julianday(nova.dia)), c.id LIMIT 1`, [compraId, pessoaId, valor]);
  if (!antiga) return false;
  await banco.runAsync('UPDATE partes_recebidas SET compra_id = ? WHERE compra_id = ?', [compraId, antiga.id]);
  // Com os códigos das duas, ela é reconhecida mesmo que o banco volte ao antigo.
  await banco.runAsync('UPDATE transacoes_do_banco SET compra_id = ? WHERE compra_id = ?', [compraId, antiga.id]);
  await banco.runAsync('DELETE FROM compras_do_banco WHERE id = ?', [antiga.id]);
  return true;
}

/** Uma entrada que ainda não virou nada, como a tela a mostrou. */
async function lerEntradaAberta(banco: Banco, { id, valor }: { id: number; valor: Centavos }): Promise<CompraDoBanco> {
  const [compra] = await lerCompras(banco, `WHERE c.id = ? AND c.lancamento_id IS NULL AND c.parte_de IS NULL AND c.tipo = 'receita'`, [id]);
  if (compra?.valor !== valor) throw new Error(MUDOU_NO_BANCO);
  return compra;
}

async function marcarLancada(banco: Banco, compraId: number, lancamentoId: number): Promise<void> {
  await banco.runAsync(`UPDATE compras_do_banco SET situacao = 'lancada', lancamento_id = ?, tratada_em = ? WHERE id = ?`, [lancamentoId, hoje(), compraId]);
}
