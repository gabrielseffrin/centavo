import { nomeDaOcorrencia, type Conta } from '@/dados/contas';
import type { Candidato } from '@/dados/entradas';
import type { Reconhecida } from '@/dominio/contasFixas';
import { diaCurto } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { escolherEntre } from './avisos';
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

const comoPrevista = ({ dia, conta }: Reconhecida<Conta>) => `Prevista para ${diaCurto(dia)}, ${formatarReais(conta.valor)}`;

/** Null se a pessoa fechar a pergunta. */
export async function perguntarSeE(paga: Reconhecida<Conta>): Promise<boolean | null> {
  const resposta = await escolherEntre(`É ${nomeDaOcorrencia(paga.conta.descricao, paga.mes)}?`, `${comoPrevista(paga)}. Se for, ela fica paga e sai do que falta pagar.`, ['É outro gasto', 'É esta conta']);
  return resposta && resposta === 'É esta conta';
}

/** As contas fixas que o gasto do banco pode pagar. */
export function ContasQuePaga({ contas, ocupado, aoPagar }: { contas: Reconhecida<Conta>[]; ocupado: boolean; aoPagar: (c: Reconhecida<Conta>) => void }) {
  return contas.map((c) => (
    <Linha key={`${c.conta.id}/${c.mes}`} icone="repeat-outline" titulo={nomeDaOcorrencia(c.conta.descricao, c.mes)} detalhe={comoPrevista(c)}
      direita={<Botao titulo="É esta" tipo="vazado" aoTocar={() => aoPagar(c)} desativado={ocupado} />} />
  ));
}
