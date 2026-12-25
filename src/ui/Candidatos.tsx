import type { Candidato } from '@/dados/entradas';
import { diaCurto } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { Botao, Linha } from './basico';

/** O que a entrada do banco pode ser. A resposta vale na hora. */
export function Candidatos({ candidatos, ocupado, aoAceitar }: { candidatos: Candidato[]; ocupado: boolean; aoAceitar: (c: Candidato) => void }) {
  return candidatos.map((c) => {
    const [chave, icone, titulo, detalhe] = c.tipo === 'salario'
      ? [`${c.entrada.id}/${c.mes}`, 'cash-outline', c.entrada.descricao, `Previsto para ${diaCurto(c.dia)}, ${formatarReais(c.valor)}`]
      : [`${c.pessoaId}/${c.jaMarcado}`, 'people-outline', `Parte de ${c.nome}`, c.detalhe];
    return (
      <Linha key={`${c.tipo} ${chave}`} icone={icone} titulo={titulo} detalhe={detalhe}
        direita={<Botao titulo="É este" tipo="vazado" aoTocar={() => aoAceitar(c)} desativado={ocupado} />} />
    );
  });
}
