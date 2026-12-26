import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { responderBackup } from '@/dados/backupFeito';
import type { Prevista } from '@/dados/entradas';
import type { FinaisSemDono, Parte } from '@/dados/panorama';
import type { Repositorio } from '@/dados/repositorio';
import { diaCurto, hoje, nomeDoMes, type Dia } from '@/dominio/datas';
import { formatarReais, type Centavos } from '@/dominio/dinheiro';
import { separarPerguntas } from '@/dominio/perguntas';
import { avisar, escolherEntre, mensagemDe } from './avisos';
import { Botao, Cartela, Dinheiro, Icone, Linha } from './basico';
import { abrirAcerto, PAUSA_MS } from './Dono';
import { espaco } from './tema';

export type Pergunta = {
  chave: string;
  /** Sempre à vista, mesmo com muitas. */
  fixa?: boolean;
  icone: string; titulo: string; detalhe?: string; alerta?: boolean; valor?: Centavos;
  /** O mais comum, com um toque só. Esconde a seta: só para quando a outra resposta é rara. */
  resposta?: { titulo: string; perigo?: boolean; dar: () => unknown };
  /** O toque no resto da linha. */
  aoTocar?: () => unknown;
};

/** O que espera uma resposta, uma linha para cada. */
export function ParaResponder({ perguntas }: { perguntas: Pergunta[] }) {
  const [todas, setTodas] = useState(false);
  // Depois de uma resposta as linhas sobem, e o segundo toque de um toque duplo responderia pela de baixo.
  const parado = useRef(false);
  if (perguntas.length === 0) return null;
  const { aVista, resto } = separarPerguntas(perguntas);

  async function fazer(tarefa: () => unknown) {
    if (parado.current) return;
    parado.current = true;
    try { await tarefa(); } catch (e) { avisar('Não foi possível salvar', mensagemDe(e)); }
    setTimeout(() => { parado.current = false; }, PAUSA_MS);
  }

  return (
    <Cartela>
      {(todas ? perguntas : aVista).map(({ chave, icone, titulo, detalhe, alerta, valor, resposta, aoTocar }) => (
        // O botão fica fora da linha: dentro de uma que se toca, o leitor de tela não o encontraria.
        <View key={chave} style={{ flexDirection: 'row', alignItems: 'center', gap: espaco.p }}>
          <View style={{ flex: 1 }}>
            <Linha icone={icone} titulo={titulo} linhasDoTitulo={2} detalhe={detalhe} alerta={alerta} aoTocar={aoTocar && (() => void fazer(aoTocar))}
              direita={<>
                {valor === undefined ? null : <Dinheiro tipo="forte" valor={valor} />}
                {aoTocar && !resposta ? <Icone nome="chevron-forward" /> : null}
              </>} />
          </View>
          {resposta ? <Botao justo titulo={resposta.titulo} tipo={resposta.perigo ? 'perigo' : 'vazado'} aoTocar={() => void fazer(resposta.dar)} /> : null}
        </View>
      ))}
      {resto.length > 0 ? (
        <Linha linhasDoTitulo={2} titulo={todas ? 'Mostrar menos' : `Mais ${resto.length} para responder`} aoTocar={() => setTodas(!todas)}
          direita={<Icone nome={todas ? 'chevron-up' : 'chevron-down'} />} />
      ) : null}
    </Cartela>
  );
}

const comoFoi = (valor: Centavos, dia: Dia) => `${formatarReais(valor)} em ${diaCurto(dia)}`;

/** O previsto só vira lançamento quando você confirma, porque a data e o valor podem mudar. */
export function perguntaDaEntrada(repo: Repositorio, { entrada, mes, dia, valor, desconto, noBanco, jaLancada }: Prevista): Pergunta {
  const titulo = `${entrada.descricao} de ${diaCurto(dia)} caiu?`;
  const pergunta = { chave: `entrada/${entrada.id}/${mes}`, icone: 'cash-outline', titulo };
  if (noBanco) {
    return {
      ...pergunta, detalhe: `O banco mostra ${comoFoi(noBanco.valor, noBanco.dia)}.${noBanco.valor === valor ? '' : ` O previsto era ${formatarReais(valor)}.`}`,
      resposta: { titulo: 'É este', dar: () => repo.confirmarPeloBanco(entrada, mes, noBanco) }, aoTocar: () => router.push('/banco'),
    };
  }

  async function caiu(ajustar: boolean) {
    const id = await repo.confirmarEntrada(entrada, mes, dia < hoje() ? dia : hoje(), valor);
    if (ajustar) router.push({ pathname: '/lancamento', params: { id } });
  }
  const quanto = `${formatarReais(valor)}${entrada.meioNome === entrada.descricao ? '' : ` em ${entrada.meioNome}`}${desconto > 0 ? `, já sem ${formatarReais(desconto)} do convênio` : ''}`;
  const perguntarQuanto = async () => {
    const resposta = await escolherEntre(titulo, `O previsto é ${quanto}.`, ['Caiu diferente', 'Caiu']);
    if (resposta) await caiu(resposta === 'Caiu diferente');
  };
  if (jaLancada) {
    const qual = `${jaLancada.descricao}, ${comoFoi(jaLancada.valor, jaLancada.data)}`;
    return {
      ...pergunta, detalhe: `Você já lançou ${qual}`,
      aoTocar: async () => {
        const resposta = await escolherEntre('Foi este?', `${qual}, já está nos lançamentos.`, ['Foi outro', 'Foi este']);
        if (resposta === 'Foi este') await repo.dizerQueEraEntrada(jaLancada.id, entrada.id, mes);
        else if (resposta && valor > 0) await perguntarQuanto();
      },
    };
  }
  return valor <= 0 ? { ...pergunta, detalhe: 'O desconto do convênio cobre todo o valor. Confira as compras lançadas nele.' }
    : { ...pergunta, detalhe: quanto, aoTocar: perguntarQuanto, resposta: { titulo: 'Caiu', dar: () => caiu(false) } };
}

/** Sem resposta de um toque: "só eu" jogaria as compras de outra pessoa nos seus gastos, e a pergunta não voltaria. */
export function perguntaDosFinais({ cartao, finais, temOutraPessoa }: FinaisSemDono): Pergunta {
  const [titulo, detalhe] = temOutraPessoa
    ? [finais.length === 1 ? `De quem é o final ${finais[0]!.final}?` : `De quem são ${finais.length} finais?`, cartao.nome]
    : [`Alguém mais usa ${cartao.nome}?`, 'Há mais de um final'];
  return {
    chave: `finais/${cartao.id}`, icone: 'people-outline', titulo, detalhe: `${detalhe}. Pode ser seu cartão virtual.`,
    aoTocar: () => router.navigate({ pathname: '/meio/pessoas', params: { id: cartao.id } }),
  };
}

/** O que falta acertar das faturas que já fecharam. */
export const perguntasDasPartes = (partes: Parte[]): Pergunta[] => partes.filter((p) => p.fechada && p.falta).map((parte) => ({
  chave: `parte/${parte.pessoaId}/${parte.cartao.id}/${parte.competencia}`, icone: 'people-outline',
  titulo: parte.falta! > 0 ? `Receber de ${parte.nome}` : `Devolver para ${parte.nome}`, detalhe: `Fatura de ${nomeDoMes(parte.competencia)}, ${parte.cartao.nome}`,
  valor: Math.abs(parte.falta!), aoTocar: () => abrirAcerto(parte),
}));

export function perguntaDoBackup(repo: Repositorio, dia: Dia): Pergunta {
  const titulo = `Guardou o backup de ${diaCurto(dia)}?`;
  return {
    chave: 'backup-por-confirmar', fixa: true, icone: 'archive-outline', titulo, detalhe: 'Fora deste celular, no Google Drive ou no computador.',
    aoTocar: async () => {
      const resposta = await escolherEntre(titulo, 'Só conta o arquivo que ficou fora deste celular.', ['Não guardei', 'Guardei']);
      if (resposta) await responderBackup(repo, dia, resposta === 'Guardei');
    },
  };
}
