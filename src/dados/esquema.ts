import type { Banco } from './banco';

const MIGRACOES = [
  `
  CREATE TABLE categorias (
    id INTEGER PRIMARY KEY,
    nome TEXT NOT NULL COLLATE NOCASE UNIQUE,
    icone TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('gasto', 'receita'))
  ) STRICT;

  CREATE TABLE meios (
    id INTEGER PRIMARY KEY,
    nome TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('credito', 'conta', 'dinheiro')),
    dia_fechamento INTEGER CHECK (dia_fechamento BETWEEN 1 AND 31),
    dia_vencimento INTEGER CHECK (dia_vencimento BETWEEN 1 AND 31),
    criado_em TEXT NOT NULL,
    arquivado INTEGER NOT NULL DEFAULT 0,
    CHECK ((tipo = 'credito') = (dia_fechamento IS NOT NULL AND dia_vencimento IS NOT NULL))
  ) STRICT;

  CREATE TABLE lancamentos (
    id INTEGER PRIMARY KEY,
    tipo TEXT NOT NULL CHECK (tipo IN ('gasto', 'receita')),
    descricao TEXT NOT NULL,
    valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
    data TEXT NOT NULL,
    meio_id INTEGER NOT NULL REFERENCES meios (id),
    categoria_id INTEGER REFERENCES categorias (id) ON DELETE SET NULL,
    quantidade_parcelas INTEGER NOT NULL DEFAULT 1 CHECK (quantidade_parcelas BETWEEN 1 AND 48),
    ajuste_fatura INTEGER NOT NULL DEFAULT 0 CHECK (ajuste_fatura BETWEEN -1 AND 1),
    origem TEXT NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'nota', 'importacao'))
  ) STRICT;
  CREATE INDEX lancamentos_por_data ON lancamentos (data);

  -- Cada parcela pesa no mês em que o dinheiro sai: o vencimento da fatura, ou o próprio
  -- mês da compra quando não é crédito.
  CREATE TABLE parcelas (
    id INTEGER PRIMARY KEY,
    lancamento_id INTEGER NOT NULL REFERENCES lancamentos (id) ON DELETE CASCADE,
    numero INTEGER NOT NULL,
    valor_centavos INTEGER NOT NULL,
    competencia TEXT NOT NULL,
    UNIQUE (lancamento_id, numero)
  ) STRICT;
  CREATE INDEX parcelas_por_competencia ON parcelas (competencia);

  CREATE TABLE faturas_pagas (
    meio_id INTEGER NOT NULL REFERENCES meios (id) ON DELETE CASCADE,
    competencia TEXT NOT NULL,
    paga_em TEXT NOT NULL,
    PRIMARY KEY (meio_id, competencia)
  ) STRICT;

  CREATE TABLE preferencias (chave TEXT PRIMARY KEY, valor TEXT NOT NULL) STRICT;

  INSERT INTO categorias (nome, icone, tipo) VALUES
    ('Mercado', 'cart-outline', 'gasto'),
    ('Restaurante', 'restaurant-outline', 'gasto'),
    ('Transporte', 'car-outline', 'gasto'),
    ('Casa', 'home-outline', 'gasto'),
    ('Saúde', 'medkit-outline', 'gasto'),
    ('Lazer', 'film-outline', 'gasto'),
    ('Assinaturas', 'repeat-outline', 'gasto'),
    ('Compras', 'bag-outline', 'gasto'),
    ('Educação', 'school-outline', 'gasto'),
    ('Viagem', 'airplane-outline', 'gasto'),
    ('Outros gastos', 'ellipsis-horizontal-outline', 'gasto'),
    ('Salário', 'briefcase-outline', 'receita'),
    ('Estorno', 'arrow-undo-outline', 'receita'),
    ('Outras receitas', 'add-circle-outline', 'receita');
  `,
  `
  -- Salário e outras entradas que se repetem todo mês. A primeira define o ciclo do Resumo.
  CREATE TABLE entradas_fixas (
    id INTEGER PRIMARY KEY,
    descricao TEXT NOT NULL,
    valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
    dia INTEGER NOT NULL CHECK (dia BETWEEN 1 AND 31),
    fim_de_semana TEXT NOT NULL CHECK (fim_de_semana IN ('antecipa', 'mantem', 'adia')),
    meio_id INTEGER NOT NULL REFERENCES meios (id),
    criado_em TEXT NOT NULL
  ) STRICT;

  -- Liga o que caiu de verdade ao que estava previsto para aquele mês, e só uma vez.
  ALTER TABLE lancamentos ADD COLUMN entrada_fixa_id INTEGER REFERENCES entradas_fixas (id) ON DELETE SET NULL;
  ALTER TABLE lancamentos ADD COLUMN entrada_fixa_mes TEXT;
  CREATE UNIQUE INDEX uma_entrada_por_mes ON lancamentos (entrada_fixa_id, entrada_fixa_mes)
    WHERE entrada_fixa_id IS NOT NULL;
  `,
  `
  CREATE TABLE investimentos (
    id INTEGER PRIMARY KEY,
    nome TEXT NOT NULL,
    instituicao TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('cofrinho', 'cdb')),
    vencimento TEXT,
    criado_em TEXT NOT NULL,
    CHECK (vencimento IS NULL OR tipo = 'cdb')
  ) STRICT;

  -- O valor atual e o rendimento não são gravados: saem sempre desta sequência, na ordem (data, id).
  CREATE TABLE registros_de_investimento (
    id INTEGER PRIMARY KEY,
    investimento_id INTEGER NOT NULL REFERENCES investimentos (id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('inicial', 'aplicacao', 'resgate', 'atualizacao')),
    data TEXT NOT NULL,
    valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
    total INTEGER NOT NULL DEFAULT 0 CHECK (total IN (0, 1)),
    CHECK (total = 0 OR tipo = 'resgate')
  ) STRICT;
  CREATE INDEX registros_por_investimento ON registros_de_investimento (investimento_id, data, id);
  CREATE INDEX registros_por_data ON registros_de_investimento (data);
  CREATE UNIQUE INDEX um_inicial_por_investimento ON registros_de_investimento (investimento_id)
    WHERE tipo = 'inicial';
  `,
  `
  -- Vale e convênio não saem da conta nem da fatura. Ficam ao lado de \`tipo\`, e não dentro dele,
  -- porque mudar aquele CHECK obrigaria a recriar a tabela com os dados de quem já usa o app.
  ALTER TABLE meios ADD COLUMN modalidade TEXT CHECK (modalidade IN ('vale', 'convenio'));
  ALTER TABLE meios ADD COLUMN desconto TEXT CHECK (desconto IN ('meu', 'outro'));
  ALTER TABLE meios ADD COLUMN desconto_entrada_id INTEGER REFERENCES entradas_fixas (id) ON DELETE SET NULL;
  ALTER TABLE meios ADD COLUMN desconto_fechamento INTEGER CHECK (desconto_fechamento BETWEEN 1 AND 31);

  -- O salário que paga esta parcela do convênio, no mês da competência.
  ALTER TABLE parcelas ADD COLUMN descontada_de INTEGER REFERENCES entradas_fixas (id) ON DELETE SET NULL;
  -- O dia em que saiu de um salário que a pessoa depois removeu. Sem isto, sairia também do próximo.
  ALTER TABLE parcelas ADD COLUMN descontada_em TEXT;
  `,
  `
  -- O que a foto da nota diz sobre a loja e o cartão. Serve para sugerir o nome, a categoria e o cartão
  -- na próxima compra, e para reconhecer a mesma compra quando ela aparecer de novo.
  ALTER TABLE lancamentos ADD COLUMN cnpj TEXT;
  ALTER TABLE lancamentos ADD COLUMN loja TEXT;
  ALTER TABLE lancamentos ADD COLUMN final_do_cartao TEXT;
  `,
  `
  -- As chaves da conta na Pluggy, que o backup deixa para trás (src/seguranca/backup.ts).
  CREATE TABLE pluggy_chaves (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    client_id TEXT NOT NULL,
    client_secret TEXT NOT NULL,
    guardadas_em TEXT NOT NULL
  ) STRICT;

  -- Cada banco autorizado no site da Pluggy.
  CREATE TABLE pluggy_conexoes (
    id INTEGER PRIMARY KEY,
    item_id TEXT NOT NULL UNIQUE,
    instituicao TEXT NOT NULL
  ) STRICT;
  `,
  `
  -- Em qual cartão ou conta do app entra cada conta do banco, e a partir de que dia.
  CREATE TABLE pluggy_contas (
    conta_id TEXT PRIMARY KEY,
    conexao_id INTEGER NOT NULL REFERENCES pluggy_conexoes (id) ON DELETE CASCADE,
    meio_id INTEGER NOT NULL REFERENCES meios (id) ON DELETE CASCADE,
    desde TEXT NOT NULL,
    -- Os dados da Pluggy que já foram lidos até o fim. Enquanto ela não atualizar, não há o que buscar.
    lida_em TEXT
  ) STRICT;

  -- Cada compra que o banco mostrou, com as parcelas juntas. \`conta_id\` pode ser de uma conexão que já não existe:
  -- quem reconecta o banco não pode ver de novo o que já tratou. Lançada sem lançamento é a que a pessoa apagou depois.
  -- AUTOINCREMENT: o número de uma que o banco retirou não pode voltar em outra enquanto a tela está aberta.
  CREATE TABLE compras_do_banco (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conta_id TEXT NOT NULL,
    meio_id INTEGER NOT NULL REFERENCES meios (id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('gasto', 'receita')),
    descricao TEXT NOT NULL,
    valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
    parcelas INTEGER NOT NULL,
    dia TEXT NOT NULL,
    pendente INTEGER NOT NULL CHECK (pendente IN (0, 1)),
    ramo TEXT,
    motivo TEXT,
    situacao TEXT NOT NULL CHECK (situacao IN ('nova', 'lancada', 'fora')),
    lancamento_id INTEGER REFERENCES lancamentos (id) ON DELETE SET NULL,
    -- O dia em que deixou de ser nova, para a pessoa poder rever por um tempo.
    tratada_em TEXT,
    -- A outra compra que estava na pergunta quando a pessoa decidiu esta. Sem REFERENCES: o banco pode retirar a outra.
    respondida_com INTEGER,
    -- Não veio na última leitura: o banco desistiu dela, ou vai mandá-la de novo com outro código.
    sumiu INTEGER NOT NULL DEFAULT 0 CHECK (sumiu IN (0, 1))
  ) STRICT;
  CREATE INDEX compras_do_banco_por_lancamento ON compras_do_banco (lancamento_id);

  CREATE TABLE transacoes_do_banco (
    id TEXT PRIMARY KEY,
    compra_id INTEGER NOT NULL REFERENCES compras_do_banco (id) ON DELETE CASCADE
  ) STRICT;
  CREATE INDEX transacoes_por_compra ON transacoes_do_banco (compra_id);
  `,
  `
  -- Quem mais usa os cartões de quem é dono do app. O dono não é uma linha: onde houver \`pessoa_id\`, NULL é ele.
  -- Arquivada não aparece mais para escolher, mas o que já é dela continua sendo.
  CREATE TABLE pessoas (
    id INTEGER PRIMARY KEY,
    nome TEXT NOT NULL,
    criado_em TEXT NOT NULL,
    arquivada INTEGER NOT NULL DEFAULT 0 CHECK (arquivada IN (0, 1))
  ) STRICT;

  -- De quem é cada final do mesmo cartão: o titular, o adicional, os virtuais. Sem linha, ninguém respondeu ainda.
  CREATE TABLE donos_dos_finais (
    meio_id INTEGER NOT NULL REFERENCES meios (id) ON DELETE CASCADE,
    final TEXT NOT NULL,
    pessoa_id INTEGER REFERENCES pessoas (id) ON DELETE CASCADE,
    PRIMARY KEY (meio_id, final)
  ) STRICT;

  -- Escolhida à mão, a resposta sobre o final não muda mais a compra.
  ALTER TABLE lancamentos ADD COLUMN pessoa_id INTEGER REFERENCES pessoas (id) ON DELETE SET NULL;
  ALTER TABLE lancamentos ADD COLUMN pessoa_escolhida INTEGER NOT NULL DEFAULT 0 CHECK (pessoa_escolhida IN (0, 1));
  CREATE INDEX lancamentos_por_pessoa ON lancamentos (pessoa_id) WHERE pessoa_id IS NOT NULL;

  -- Quanto a pessoa já mandou da parte dela em uma fatura. Negativo se o dono do app devolveu.
  CREATE TABLE acertos (
    pessoa_id INTEGER NOT NULL REFERENCES pessoas (id) ON DELETE CASCADE,
    meio_id INTEGER NOT NULL REFERENCES meios (id) ON DELETE CASCADE,
    competencia TEXT NOT NULL,
    valor_centavos INTEGER NOT NULL,
    PRIMARY KEY (pessoa_id, meio_id, competencia)
  ) STRICT;

  -- As compras já lidas não têm o final. A próxima busca lê tudo de novo e o preenche.
  ALTER TABLE compras_do_banco ADD COLUMN final TEXT;
  UPDATE pluggy_contas SET lida_em = NULL WHERE meio_id IN (SELECT id FROM meios WHERE tipo = 'credito');
  `,
  `
  -- Os dados da Pluggy cujos investimentos já foram lidos até o fim, como lida_em nas contas.
  ALTER TABLE pluggy_conexoes ADD COLUMN investimentos_lidos_em TEXT;
  -- O dia da última leitura deles sem nenhum erro. Fica para trás de propósito quando o banco para de mandar os
  -- investimentos: é o que separa a aplicação que parou sozinha do banco que parou inteiro. NULL: a Pluggy não diz.
  ALTER TABLE pluggy_conexoes ADD COLUMN investimentos_de TEXT;

  -- O que o banco diz que a pessoa tem hoje. É só uma cópia: a leitura seguinte a refaz, e nada daqui mexe na sobra do
  -- salário. O que entra no total é decidido ao mostrar.
  CREATE TABLE posicoes_do_banco (
    -- O código da Pluggy ou, no saldo reservado, o da conta com o da reserva. Muda quando a pessoa reconecta o banco.
    id TEXT PRIMARY KEY,
    conexao_id INTEGER NOT NULL REFERENCES pluggy_conexoes (id) ON DELETE CASCADE,
    -- Só no saldo reservado de uma conta, que é como vem o cofrinho do Mercado Pago.
    conta_id TEXT,
    -- Como a Pluggy escreve, sem CHECK: ela cria tipos sem avisar.
    classe TEXT,
    subtipo TEXT,
    situacao TEXT,
    nome TEXT NOT NULL,
    -- Os dois NULL: o banco não informou o valor em reais. Zero no líquido: acabou, e fica guardada só a escolha da pessoa.
    liquido_centavos INTEGER,
    bruto_centavos INTEGER,
    -- NULL quando o banco não diz, e então não há rendimento a mostrar.
    aplicado_centavos INTEGER,
    aplicado_em TEXT,
    vencimento TEXT,
    -- O dia a que o valor se refere, e não o da busca.
    dia TEXT NOT NULL,
    -- A escolha da pessoa. NULL: o app decide se entra no total.
    contar INTEGER CHECK (contar IN (0, 1))
  ) STRICT;

  -- Se o banco já mostra o dinheiro deste cadastro. NULL: falta responder. 1: só o valor do banco entra no total.
  ALTER TABLE investimentos ADD COLUMN no_banco INTEGER CHECK (no_banco IN (0, 1));

  -- A primeira abertura já traz os investimentos, sem esperar a hora da próxima busca.
  DELETE FROM preferencias WHERE chave = 'busca-do-banco';
  `,
  `
  -- O que cada aplicação do banco valia em cada dia. A Pluggy só diz o valor de hoje: o que não for guardado na leitura se
  -- perde. Leva o que porQueFicaFora usa porque a posição some quando a pessoa autoriza o banco de novo, e o histórico fica:
  -- a vencida e a resgatada que o banco ainda mostra têm valor aqui, mas não contam.
  CREATE TABLE historico_das_posicoes (
    posicao_id TEXT NOT NULL,
    -- O dia a que o valor se refere, como em posicoes_do_banco.
    dia TEXT NOT NULL,
    conexao_id INTEGER NOT NULL REFERENCES pluggy_conexoes (id) ON DELETE CASCADE,
    conta_id TEXT,
    classe TEXT,
    subtipo TEXT,
    situacao TEXT,
    vencimento TEXT,
    nome TEXT NOT NULL,
    -- Zero no líquido: acabou neste dia. Sem linhas novas e sem o zero: o banco parou de atualizar.
    liquido_centavos INTEGER,
    bruto_centavos INTEGER,
    aplicado_centavos INTEGER,
    -- A escolha da pessoa na hora da leitura.
    contar INTEGER,
    PRIMARY KEY (posicao_id, dia)
  ) STRICT, WITHOUT ROWID;
  INSERT INTO historico_das_posicoes
    SELECT id, dia, conexao_id, conta_id, classe, subtipo, situacao, vencimento, nome, liquido_centavos, bruto_centavos, aplicado_centavos, contar
    FROM posicoes_do_banco WHERE COALESCE(liquido_centavos, bruto_centavos) <> 0;
  `,
  `
  -- O tipo da operação e quem está do outro lado, para reconhecer quem paga o salário ou manda a parte da fatura.
  -- Do CPF, só os seis algarismos do meio, como nos comprovantes de Pix.
  ALTER TABLE compras_do_banco ADD COLUMN operacao TEXT;
  ALTER TABLE compras_do_banco ADD COLUMN documento TEXT;
  -- A entrada que era a parte de alguém no cartão: não é receita, e fica de fora.
  ALTER TABLE compras_do_banco ADD COLUMN parte_de INTEGER REFERENCES pessoas (id) ON DELETE SET NULL;

  -- Quanto dela foi para cada fatura.
  CREATE TABLE partes_recebidas (
    compra_id INTEGER NOT NULL REFERENCES compras_do_banco (id) ON DELETE CASCADE,
    meio_id INTEGER NOT NULL REFERENCES meios (id) ON DELETE CASCADE,
    competencia TEXT NOT NULL,
    valor_centavos INTEGER NOT NULL,
    -- 0: já estava em acertos, registrada à mão, e esta linha só diz de onde veio.
    somou INTEGER NOT NULL CHECK (somou IN (0, 1)),
    PRIMARY KEY (compra_id, meio_id, competencia)
  ) STRICT;

  -- O dia do último valor registrado à mão, para reconhecer o mesmo dinheiro quando ele aparecer no banco. Null: de antes desta versão.
  ALTER TABLE acertos ADD COLUMN marcado_em TEXT;

  -- O que entra na conta era ignorado. Null traz desde o mesmo dia que as compras. Vazio é de quem já usava o app: a
  -- próxima busca põe o começo do salário em uso, porque o que veio antes não muda mais nada e viraria uma fila de perguntas.
  ALTER TABLE pluggy_contas ADD COLUMN entradas_desde TEXT;
  UPDATE pluggy_contas SET entradas_desde = '';
  DELETE FROM preferencias WHERE chave = 'busca-do-banco';
  `,
  `
  -- Aluguel, internet, assinatura: o que se paga todo mês, em um cartão, uma conta ou dinheiro.
  CREATE TABLE contas_fixas (
    id INTEGER PRIMARY KEY,
    descricao TEXT NOT NULL,
    valor_centavos INTEGER NOT NULL CHECK (valor_centavos > 0),
    -- O previsto é o último valor pago. Este vale até haver um pagamento deste mês em diante.
    valor_desde TEXT NOT NULL DEFAULT '',
    dia INTEGER NOT NULL CHECK (dia BETWEEN 1 AND 31),
    meio_id INTEGER NOT NULL REFERENCES meios (id),
    categoria_id INTEGER REFERENCES categorias (id) ON DELETE SET NULL,
    criada_em TEXT NOT NULL,
    encerrada_em TEXT
  ) STRICT;

  -- O gasto que pagou a conta de cada mês, e só um por mês.
  ALTER TABLE lancamentos ADD COLUMN conta_fixa_id INTEGER REFERENCES contas_fixas (id) ON DELETE SET NULL;
  ALTER TABLE lancamentos ADD COLUMN conta_fixa_mes TEXT;
  CREATE UNIQUE INDEX uma_conta_por_mes ON lancamentos (conta_fixa_id, conta_fixa_mes) WHERE conta_fixa_id IS NOT NULL;

  -- Os meses em que a pessoa disse que não tem.
  CREATE TABLE contas_dispensadas (
    conta_id INTEGER NOT NULL REFERENCES contas_fixas (id) ON DELETE CASCADE,
    mes TEXT NOT NULL,
    PRIMARY KEY (conta_id, mes)
  ) STRICT, WITHOUT ROWID;
  `,
  `
  -- Quanto a pessoa quer gastar por mês. É o mesmo todo mês, e só nas categorias de gasto.
  ALTER TABLE categorias ADD COLUMN limite_centavos INTEGER CHECK (limite_centavos > 0);
  `,
];

export const VERSAO_DO_ESQUEMA = MIGRACOES.length;

export async function versaoDoBanco(banco: Banco): Promise<number> {
  const linha = await banco.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  return linha?.user_version ?? 0;
}

/** `ate` serve aos testes, para partir de um banco como o de uma versão antiga. */
export async function migrar(banco: Banco, ate = VERSAO_DO_ESQUEMA): Promise<void> {
  const atual = await versaoDoBanco(banco);
  if (atual > VERSAO_DO_ESQUEMA) {
    throw new Error('Estes dados foram gravados por uma versão mais nova do Centavo. Atualize o app.');
  }
  for (let versao = atual; versao < ate; versao++) {
    await banco.withTransactionAsync(async () => {
      await banco.execAsync(MIGRACOES[versao]!);
      await banco.execAsync(`PRAGMA user_version = ${versao + 1}`);
    });
  }
}
