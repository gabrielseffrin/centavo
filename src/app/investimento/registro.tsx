import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import type { Investimento } from '@/dados/repositorio';
import { diaCompleto, diaPorExtenso, hoje } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { acompanhar, AINDA_SEM_ID, type DadosDoRegistro, type Registro, type TipoDeRegistro } from '@/dominio/investimento';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, CampoDeValor, Cartela, Interruptor, Linha, Tela, Texto } from '@/ui/basico';
import { escolherDia } from '@/ui/escolherDia';
import { frasesDeRendimento, NOME_DO_REGISTRO } from '@/ui/investimentos';

const ACAO: Record<TipoDeRegistro, string> = {
  inicial: 'Valor inicial', aplicacao: 'Aplicar', resgate: 'Resgatar', atualizacao: 'Atualizar valor',
};
const EXPLICACAO: Record<TipoDeRegistro, string> = {
  inicial: 'O que você tinha aplicado quando cadastrou este investimento. Não entra no Resumo.',
  aplicacao: 'Sai da sobra do salário no Resumo, sem contar como gasto.',
  resgate: 'Informe o que caiu na conta. Volta para a sobra do salário no Resumo.',
  atualizacao: 'Copie do app do banco. Se ele mostrar bruto e líquido, use sempre o líquido, que é o que você receberia.',
};

export default function TelaDeRegistro() {
  const parametros = useLocalSearchParams<{ investimento: string; tipo?: TipoDeRegistro; registro?: string }>();
  const investimento = useConsulta((r) => r.investimento(Number(parametros.investimento)), [parametros.investimento]);
  const existente = investimento?.registros.find((r) => r.id === Number(parametros.registro)) ?? null;
  const tipo = existente?.tipo ?? parametros.tipo;
  return (
    <>
      <Stack.Screen options={{ title: existente ? NOME_DO_REGISTRO[existente.tipo] : tipo ? ACAO[tipo] : '' }} />
      {investimento && tipo ? <Formulario investimento={investimento} existente={existente} tipo={tipo} /> : null}
    </>
  );
}

function Formulario({ investimento, existente, tipo }: {
  investimento: Investimento; existente: Registro | null; tipo: TipoDeRegistro;
}) {
  const repo = useRepositorio();
  const [dados, setDados] = useState<DadosDoRegistro>(existente ?? { tipo, data: hoje(), valor: 0, total: false });
  const [ocupado, setOcupado] = useState(false);
  const mudar = (parte: Partial<DadosDoRegistro>) => setDados((d) => ({ ...d, ...parte }));

  const outros = investimento.registros.filter((r) => r.id !== existente?.id);
  const inicial = investimento.registros.find((r) => r.tipo === 'inicial');
  const id = existente?.id ?? AINDA_SEM_ID;
  const antes = acompanhar(outros);
  const depois = acompanhar([...outros, { ...dados, id }]);
  // Dentro do mesmo dia, este registro soma ou desconta de um valor que talvez já o incluísse.
  const informadoNoDia = tipo === 'aplicacao' || tipo === 'resgate'
    ? outros.filter((r) => r.data === dados.data && r.id < id && (r.tipo === 'inicial' || r.tipo === 'atualizacao')) : [];

  async function salvar() {
    setOcupado(true);
    try {
      if (existente) await repo.editarRegistro(existente.id, dados);
      else await repo.registrar(investimento.id, dados);
      router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  async function remover() {
    if (!(await confirmar('Apagar este registro?', 'O valor e o rendimento são recalculados sem ele.', 'Apagar'))) return;
    await repo.removerRegistro(existente!.id);
    router.back();
  }

  return (
    <Tela rodape={<Botao titulo="Salvar" aoTocar={salvar} ocupado={ocupado} desativado={dados.valor === 0} />}>
      <CampoDeValor valor={dados.valor} aoMudar={(valor) => mudar({ valor })} jaAberto={!existente} />
      <Texto cor="suave">{EXPLICACAO[tipo]}</Texto>
      <Cartela>
        {tipo === 'inicial' ? <Linha icone="calendar-outline" titulo={diaCompleto(dados.data)} detalhe="Dia do cadastro" /> : (
          <Linha icone="calendar-outline" titulo={diaPorExtenso(dados.data)} detalhe="Data"
            aoTocar={() => escolherDia(dados.data, (data) => mudar({ data }), { de: inicial?.data, ate: hoje() })} />
        )}
        {tipo === 'resgate' ? (
          <Linha icone="checkmark-done-outline" titulo="Resgatei tudo" detalhe="Zera o investimento, qualquer que seja o valor"
            direita={(
              <Interruptor rotulo="Resgatei tudo" ligado={dados.total}
                // No que o banco mostra, a conta à mão ficou velha: melhor digitar quanto caiu.
                aoMudar={(total) => mudar({ total, valor: total && dados.valor === 0 && !investimento.noBanco ? antes.valor : dados.valor })} />
            )} />
        ) : null}
      </Cartela>
      {dados.valor > 0 && !investimento.noBanco ? (
        <Texto>{`Depois de salvar: ${formatarReais(depois.valor)}. ${frasesDeRendimento(depois.rendimento).ateAgora}`}</Texto>
      ) : null}
      {informadoNoDia.length > 0 && !investimento.noBanco ? (
        <Texto cor="suave">
          {informadoNoDia.some((r) => r.tipo === 'inicial')
            ? 'O valor inicial é deste mesmo dia. Se ele já contava este dinheiro, corrija-o no histórico.'
            : 'Você já informou o valor deste dia. Se ele já contava este dinheiro, atualize o valor de novo depois de salvar.'}
        </Texto>
      ) : null}
      {existente && tipo !== 'inicial' ? <Botao titulo="Apagar registro" tipo="perigo" aoTocar={remover} /> : null}
    </Tela>
  );
}
