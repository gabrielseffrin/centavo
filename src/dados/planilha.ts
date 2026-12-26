import type { Competencia } from '@/dominio/datas';
import type { Celula, Folha } from '@/dominio/planilha';
import { semCpf } from '@/dominio/textosDoBanco';
import { lerGastos } from './gastos';
import type { LancamentoComNomes, Repositorio } from './repositorio';

/** Os anos em que há o que levar, do mais novo ao mais antigo. */
export async function anosComLancamentos(repo: Repositorio): Promise<string[]> {
  return [...new Set((await repo.todosOsLancamentos()).map((l) => l.data.slice(0, 4)))];
}

function tipoDe({ tipo, meioTipo }: LancamentoComNomes): string {
  if (tipo === 'gasto') return 'Gasto';
  return meioTipo === 'credito' || meioTipo === 'convenio' ? 'Estorno' : meioTipo === 'vale' ? 'Recarga' : 'Entrada';
}

/** Alguns bancos escrevem o documento de quem recebeu no nome do Pix ou do boleto. No arquivo sem senha, ele não vai. */
const semDocumento = (descricao: string) => semCpf(descricao).replace(/(?<![\d.])\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g, '').replace(/\s+/g, ' ').trim() || 'Sem nome';

/** `ano` null é tudo. Só vai o que a tela já mostra: final de cartão, documento e o texto original do banco ficam. */
export async function folhasDaPlanilha(repo: Repositorio, ano: string | null): Promise<Folha[]> {
  const [todos, { gastos, categorias }] = await Promise.all([repo.todosOsLancamentos(), lerGastos(repo)]);
  const doAno = (quando: string) => ano === null || quando.startsWith(`${ano}-`);
  const lancamentos = todos.filter((l) => doAno(l.data)).reverse();
  const temDono = lancamentos.some((l) => l.donoNome || l.daFolhaDeOutro);

  const linhas = lancamentos.map((l): Celula[] => {
    const tipo = tipoDe(l);
    return [{ dia: l.data }, tipo, semDocumento(l.descricao), l.categoriaNome, l.meioNome, ...(temDono ? [l.donoNome ?? (l.daFolhaDeOutro ? 'Outra pessoa' : 'Eu')] : []), l.parcelas,
      { reais: tipo === 'Estorno' ? -l.valor : l.valor }];
  });

  const contam = gastos.filter((g) => doAno(g.mes));
  const meses = [...new Set(contam.map((g) => g.mes))].sort();
  const somar = (mes: Competencia, serve: (id: number | null) => boolean) =>
    contam.reduce((soma, g) => (g.mes === mes && serve(g.categoriaId) ? soma + g.total : soma), 0);
  const daCategoria = (nome: string, serve: (id: number | null) => boolean): Celula[] =>
    [nome, ...meses.map((mes) => ({ reais: somar(mes, serve) }))];
  const usadas = categorias.filter((c) => contam.some((g) => g.categoriaId === c.id));

  return [
    {
      nome: 'Lançamentos', larguras: [12, 10, 36, 18, 20, ...(temDono ? [14] : []), 10, 17],
      linhas: [['Data', 'Tipo', 'Descrição', 'Categoria', 'Onde', ...(temDono ? ['De quem'] : []), 'Parcelas', 'Valor da compra'], ...linhas],
    },
    {
      nome: 'Por mês', larguras: [20, ...meses.map(() => 13)],
      linhas: [
        ['Categoria', ...meses.map((mes) => ({ mes }))],
        ...usadas.map((c) => daCategoria(c.nome, (id) => id === c.id)),
        ...(contam.some((g) => g.categoriaId === null) ? [daCategoria('Sem categoria', (id) => id === null)] : []),
        daCategoria('Total', () => true),
        [],
        ['Só os seus gastos. A compra parcelada conta uma parcela por mês, mesmo a de anos anteriores.'],
      ],
    },
  ];
}
