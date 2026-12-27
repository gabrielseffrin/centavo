import { router } from 'expo-router';
import type { Parte } from '@/dados/panorama';
import type { Pessoa } from '@/dados/repositorio';
import { formatarReais } from '@/dominio/dinheiro';
import { Cartela, Dinheiro, Escolha, Icone, Linha } from './basico';

/** Depois de uma resposta a lista sobe, e o segundo toque de um toque duplo responderia pela pergunta seguinte. */
export const PAUSA_MS = 500;
/** Nas pílulas, quem usa o app não tem número de pessoa, e "Tudo" não é ninguém. */
const [EU, TUDO] = [0, -1];

const opcoesDe = (pessoas: Pessoa[]) => [{ valor: EU, rotulo: 'Eu' }, ...pessoas.map((p) => ({ valor: p.id, rotulo: p.nome }))];

/** `valor` null é quem usa o app, e ausente é sem resposta. */
export function EscolhaDeDono({ pessoas, valor, aoEscolher }: {
  pessoas: Pessoa[]; valor: number | null | undefined; aoEscolher: (donoId: number | null) => void;
}) {
  return <Escolha opcoes={opcoesDe(pessoas)} valor={valor === undefined ? null : valor ?? EU} aoEscolher={(v) => aoEscolher(v === EU ? null : v)} />;
}

/** Null mostra tudo. */
export type Filtro = { donoId: number | null } | null;
export const passa = (filtro: Filtro, { donoId }: { donoId: number | null }) => !filtro || filtro.donoId === donoId;

type ComDono = { donoId: number | null; donoNome: string | null };
/** Em outro mês, quem está no filtro pode não ter nenhuma compra, e as pílulas somem: volta a mostrar tudo. */
export const filtroQueServe = (filtro: Filtro, itens: ComDono[]): Filtro =>
  (itens.some((i) => i.donoId && (filtro?.donoId === null || passa(filtro, i))) ? filtro : null);

/** Só aparece onde há compras de mais alguém. */
export function FiltroDeDono({ itens, filtro, aoFiltrar }: {
  itens: ComDono[]; filtro: Filtro; aoFiltrar: (filtro: Filtro) => void;
}) {
  const outros = new Map(itens.flatMap(({ donoId, donoNome }) => (donoId ? [[donoId, { id: donoId, nome: donoNome! }] as const] : [])));
  if (outros.size === 0) return null;
  return (
    <Escolha opcoes={[{ valor: TUDO, rotulo: 'Tudo' }, ...opcoesDe([...outros.values()])]} valor={filtro ? filtro.donoId ?? EU : TUDO}
      aoEscolher={(v) => aoFiltrar(v === TUDO ? null : { donoId: v === EU ? null : v })} />
  );
}

function situacaoDaParte({ falta, recebido, fechada }: Parte): string {
  if (falta === null) return 'De antes do cadastro: conta como acertada';
  if (falta < 0) return `Falta devolver ${formatarReais(-falta)}`;
  if (falta === 0) return recebido === 0 ? 'Nada a receber' : recebido < 0 ? 'Devolvido' : 'Recebido';
  if (recebido !== 0) return `Falta receber ${formatarReais(falta)}`;
  return fechada ? 'Falta receber' : '';
}

export const abrirAcerto = ({ pessoaId, cartao, competencia }: Parte) =>
  router.navigate({ pathname: '/acerto', params: { pessoa: pessoaId, meio: cartao.id, fatura: competencia } });

/** Como o total da fatura se divide. */
export function PartesDaFatura({ meu, partes }: { meu: number; partes: Parte[] }) {
  if (partes.length === 0) return null;
  return (
    <Cartela>
      <Linha icone="person-outline" titulo="Sua parte" direita={<Dinheiro tipo="forte" valor={meu} />} />
      {partes.map((parte) => (
        <Linha key={parte.pessoaId} icone="people-outline" titulo={parte.nome} detalhe={situacaoDaParte(parte)}
          aoTocar={parte.falta === null ? undefined : () => abrirAcerto(parte)}
          direita={<><Dinheiro tipo="forte" valor={parte.valor} />{parte.falta === null ? null : <Icone nome="chevron-forward" />}</>} />
      ))}
    </Cartela>
  );
}
