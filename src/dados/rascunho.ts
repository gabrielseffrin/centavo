import type { Dia } from '@/dominio/datas';
import type { Centavos } from '@/dominio/dinheiro';
import type { TipoDeInvestimento } from '@/dominio/investimento';
import type { AConferir } from '@/nota/preencher';
import type { DadosDaNota, DadosDoLancamento } from './repositorio';

/** `nota` só existe quando o preenchimento veio de uma foto. `digitado` é o que a pessoa mudou à mão. */
export type RascunhoDeLancamento = {
  dados: DadosDoLancamento; nota: DadosDaNota | null; conferir: AConferir; digitado: Partial<DadosDoLancamento>;
};

export type CadastroDeInvestimento = {
  tipo: TipoDeInvestimento;
  nome: string;
  instituicao: string;
  vencimento: Dia | null;
  temHoje: Centavos;
  aplicou: Centavos;
};

/**
 * O app tranca ao sair da tela, e é comum sair no meio de um preenchimento para conferir o
 * valor no app do banco. O rascunho fica só na memória, nunca em disco.
 */
function criarRascunho<T>(temAlgo: (dados: T) => boolean) {
  let atual: T | null = null;
  return {
    ler: () => atual,
    guardar: (dados: T) => { atual = temAlgo(dados) ? dados : null; },
    descartar: () => { atual = null; },
  };
}

export const rascunho = criarRascunho<RascunhoDeLancamento>(
  ({ nota, digitado }) => nota !== null || Object.values(digitado).some(Boolean));
export const rascunhoDeInvestimento = criarRascunho<CadastroDeInvestimento>(
  (d) => d.nome !== '' || d.instituicao !== '' || d.vencimento !== null || d.temHoje > 0);

/** Copiar cada código do site tranca o app. A Client Secret fica de fora: ela só existe no cofre ou no campo. */
export const rascunhoDaPluggy = criarRascunho<{ clientId?: string; itemId?: string; nome?: string }>((d) => Object.values(d).some(Boolean));

/** Tocar em uma opção e desistir não deixa nada a retomar. */
export function paraRetomar() {
  const atual = rascunho.ler();
  return atual && (atual.nota || atual.dados.valor > 0 || atual.dados.descricao) ? atual : null;
}

/** Quem saiu da lista não pode continuar escolhido no lançamento em andamento. */
export function esquecerPessoa(id: number) {
  const atual = rascunho.ler();
  if (atual?.dados.pessoaId !== id) return;
  rascunho.guardar({ ...atual, dados: { ...atual.dados, pessoaId: undefined }, digitado: { ...atual.digitado, pessoaId: undefined } });
}

/** Outra compra não pode herdar a loja da foto anterior, nem o dia de um lançamento em branco. O digitado continua. */
export function prepararNovo() {
  const atual = paraRetomar();
  if (!atual || atual.nota) rascunho.descartar();
}

export function descartarRascunhos() {
  rascunho.descartar();
  rascunhoDeInvestimento.descartar();
  rascunhoDaPluggy.descartar();
}
