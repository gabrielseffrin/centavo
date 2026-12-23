import type { Dia } from '@/dominio/datas';
import type { Centavos } from '@/dominio/dinheiro';
import type { TipoDeInvestimento } from '@/dominio/investimento';
import type { DadosDoLancamento } from './repositorio';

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

export const rascunho = criarRascunho<DadosDoLancamento>((d) => d.valor > 0 || d.descricao !== '');
export const rascunhoDeInvestimento = criarRascunho<CadastroDeInvestimento>(
  (d) => d.nome !== '' || d.instituicao !== '' || d.vencimento !== null || d.temHoje > 0);

export function descartarRascunhos() {
  rascunho.descartar();
  rascunhoDeInvestimento.descartar();
}
