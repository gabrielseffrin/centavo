import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { previstasParaConfirmar, type Prevista } from '@/dados/entradas';
import { lerGastos, verMes } from '@/dados/gastos';
import { faturasDeAgora, finaisSemDono, partes, regraDoCiclo, resumo as carregarResumo } from '@/dados/panorama';
import { paraRetomar, prepararNovo, rascunho } from '@/dados/rascunho';
import { competenciaDoDia, diaCurto, diasEntre, hoje, mesPorExtenso, nomeDoMes, somarMeses, type Competencia, type Dia } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { comoFoiOAnterior } from '@/dominio/gastos';
import { acompanhar, descreverVencimento, pedeAtencao } from '@/dominio/investimento';
import { somarDias } from '@/dominio/periodo';
import { buscarCompras, ultimaBusca } from '@/pluggy/busca';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Barra, Botao, BotaoDeIcone, Cartela, Dinheiro, Icone, Linha, Secao, SeletorDeMes, Tela, Texto } from '@/ui/basico';
import { ContasAPagar } from '@/ui/ContasAPagar';
import { AReceber, AvisoDeFinais } from '@/ui/Dono';
import { LinhaDeGasto } from '@/ui/LinhaDeGasto';
import { LinhaDeFatura } from '@/ui/LinhaDeFatura';
import { espaco } from '@/ui/tema';

const DIAS_ATE_LEMBRAR_DO_BACKUP = 30;

export default function Resumo() {
  const agora = hoje();
  const [mes, setMes] = useState<Competencia | null>(null);
  const [pendente, setPendente] = useState(paraRetomar);
  useFocusEffect(useCallback(() => setPendente(paraRetomar()), []));
  const faturas = useConsulta(async (r) => faturasDeAgora(r, agora, regraDoCiclo(await r.entradasFixas())), [agora]);
  const resumo = useConsulta((r) => carregarResumo(r, mes, agora), [mes, agora]);
  const aConfirmar = useConsulta((r) => previstasParaConfirmar(r, agora), [agora]);
  const ultimoBackup = useConsulta(async (r) => ({ dia: await r.preferencia('ultimo-backup') }));

  const investimentos = useConsulta((r) => r.investimentos());
  const doBanco = useConsulta(async (r) => ({ novas: await r.quantasParaConferir(), problema: (await ultimaBusca(r)).problemas[0] }));
  const divisao = useConsulta(async (r) => ({ semDono: await finaisSemDono(r), partes: await partes(r, agora) }), [agora]);
  const gastos = useConsulta(async (r) => {
    const [lidos, deHoje] = [await lerGastos(r), competenciaDoDia(agora)];
    const mes = verMes(lidos, deHoje, deHoje);
    // Sem gasto agora, ainda é daqui que se chega aos outros meses.
    return { ...mes, temAlgum: lidos.gastos.length > 0 || mes.categorias.length > 0 };
  }, [agora]);
  const repo = useRepositorio();
  // Sem internet, ou se o app trancar no meio, a próxima abertura busca.
  useEffect(() => { buscarCompras(repo).catch(() => {}); }, [repo]);

  if (!faturas || !resumo || !aConfirmar || !investimentos || !ultimoBackup || !doBanco || !divisao || !gastos) return null;

  // O salário que o banco já mostra tem a pergunta dele logo abaixo.
  const paraConferir = doBanco.novas - aConfirmar.filter((p) => p.noBanco).length;
  const { regra, periodo, entra, sai, guardado, sobra, aPagar, fixasPorMes, noVale, noConvenio, dosOutros, porCategoria, proximos } = resumo;
  const comFixas = aPagar.total > 0;
  const emAndamento = pendente && ([pendente.dados.descricao, pendente.dados.valor > 0 ? formatarReais(pendente.dados.valor) : '']
    .filter(Boolean).join(', ') || 'Lido de uma foto');
  const novo = () => { prepararNovo(); router.push('/lancamento'); };
  async function fotografar() {
    // O que foi lido basta fotografar de novo; o que foi digitado se perderia.
    prepararNovo();
    if (rascunho.ler() && !(await confirmar('Descartar o lançamento em andamento?', `${emAndamento} ainda não foi salvo.`, 'Descartar'))) return;
    rascunho.descartar();
    router.navigate('/nota');
  }
  const maiorCategoria = porCategoria[0]?.total ?? 0;
  const temDados = porCategoria.length > 0 || investimentos.length > 0 || proximos.length > 0 || faturas.some((f) => f.total !== 0);
  const foraDaConta = [
    noVale > 0 ? `${formatarReais(noVale)} do vale` : '', noConvenio > 0 ? `${formatarReais(noConvenio)} do convênio` : '',
  ].filter(Boolean).join(' e ');
  const partesDeOutros = dosOutros.map(({ nome, total }) => `${formatarReais(total)} de ${nome}`).join(' e ');
  const lembrarDoBackup = temDados
    && (!ultimoBackup.dia || diasEntre(ultimoBackup.dia, agora) > DIAS_ATE_LEMBRAR_DO_BACKUP);

  return (
    <Tela topo rodape={
      <View style={{ flexDirection: 'row', gap: espaco.p }}>
        <BotaoDeIcone cheio nome="camera-outline" rotulo="Fotografar a nota" aoTocar={() => void fotografar()} />
        <View style={{ flex: 1 }}><Botao titulo="Lançar gasto" aoTocar={novo} /></View>
      </View>
    }>
      {emAndamento ? (
        <Cartela>
          <Linha icone="create-outline" titulo="Lançamento em andamento" detalhe={emAndamento} />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Botao titulo="Descartar" tipo="perigo" aoTocar={() => { rascunho.descartar(); setPendente(null); }} />
            <Botao titulo="Continuar" tipo="vazado" aoTocar={() => router.push('/lancamento')} />
          </View>
        </Cartela>
      ) : null}

      {paraConferir > 0 || doBanco.problema ? (
        <Cartela>
          {paraConferir > 0 ? (
            <Linha icone="business-outline" titulo={`${paraConferir} para conferir`}
              detalhe={paraConferir === 1 ? 'Veio do banco e ainda não foi lançado' : 'Vieram do banco e ainda não foram lançados'} aoTocar={() => router.push('/banco')} direita={<Icone nome="chevron-forward" />} />
          ) : null}
          {doBanco.problema ? (
            <Linha icone="alert-circle-outline" titulo="O banco precisa de atenção" detalhe={doBanco.problema} aoTocar={() => router.push('/pluggy')}
              direita={<Icone nome="chevron-forward" />} />
          ) : null}
        </Cartela>
      ) : null}

      <AvisoDeFinais semDono={divisao.semDono} />
      <AReceber partes={divisao.partes} />

      {aConfirmar.map((e) => <ConfirmarEntrada key={`${e.entrada.id}/${e.mes}`} prevista={e} />)}

      {investimentos.map(({ id, nome, vencimento, registros }) =>
        vencimento && pedeAtencao(vencimento, acompanhar(registros).valor, agora) ? (
          <Cartela key={id}>
            <Linha icone="calendar-outline" titulo={descreverVencimento(vencimento, agora)}
              detalhe={`${nome}. Quando cair, registre o resgate.`} direita={<Icone nome="chevron-forward" />}
              aoTocar={() => router.push({ pathname: '/investimento/[id]', params: { id } })} />
          </Cartela>
        ) : null)}

      <Secao titulo="Cartões agora">
        {faturas.length > 0
          ? faturas.map((f) => <LinhaDeFatura key={`${f.cartao.id}/${f.competencia}`} fatura={f} hoje={agora} />)
          : (
            <Cartela style={{ paddingVertical: espaco.m }}>
              <Texto>Cadastre seus cartões com o dia de fechamento e o de vencimento. O Centavo calcula em qual fatura cada compra entra.</Texto>
              <Botao titulo="Cadastrar cartão" tipo="vazado" aoTocar={() => router.push('/meio/editar')} />
            </Cartela>
          )}
      </Secao>

      <View style={{ gap: espaco.p }}>
        <SeletorDeMes
          titulo={regra ? `Salário de ${nomeDoMes(periodo.mes)}` : mesPorExtenso(periodo.mes)}
          detalhe={regra ? `${diaCurto(periodo.inicio)} a ${diaCurto(somarDias(periodo.fim, -1))}` : undefined}
          aoVoltar={() => setMes(somarMeses(periodo.mes, -1))} aoAvancar={() => setMes(somarMeses(periodo.mes, 1))} />
        {regra ? (
          <>
            <View style={{ alignItems: 'center' }}>
              <Dinheiro tipo="destaque" valor={Math.abs(sobra)} cor={sobra < 0 ? 'alerta' : 'tinta'} adjustsFontSizeToFit numberOfLines={1} />
              <Texto tipo="nota" cor="suave">{sobra < 0 ? (comFixas ? 'faltam, contando as contas fixas' : 'faltam para cobrir o que já foi lançado')
                : comFixas ? 'sobram depois das contas fixas' : 'sobram, com o que já foi lançado'}</Texto>
            </View>
            <Cartela>
              <Conta rotulo={resumo.temPrevisao ? 'Entra (previsto)' : 'Entra'} valor={entra} />
              <Conta rotulo={partesDeOutros ? 'Sai do seu bolso' : 'Sai em faturas e débito'} valor={sai} />
              {guardado !== 0 ? <Conta rotulo={rotuloDoGuardado(guardado)} valor={Math.abs(guardado)} /> : null}
            </Cartela>
            <ContasAPagar {...aPagar} />
          </>
        ) : (
          <>
            <View style={{ alignItems: 'center' }}>
              <Dinheiro tipo="destaque" valor={sai + aPagar.total} adjustsFontSizeToFit numberOfLines={1} />
              <Texto tipo="nota" cor="suave">{`${partesDeOutros ? 'do seu bolso no mês' : 'a pagar no mês'}, ${comFixas ? 'contando as contas fixas' : 'em faturas e débito'}`}</Texto>
              {entra > 0 ? <Texto tipo="nota" cor="suave">{`entram ${formatarReais(entra)}`}</Texto> : null}
              {guardado !== 0 ? <Texto tipo="nota" cor="suave">{`${rotuloDoGuardado(guardado).toLowerCase()}: ${formatarReais(Math.abs(guardado))}`}</Texto> : null}
            </View>
            <ContasAPagar {...aPagar} />
            <Cartela>
              <Linha icone="calendar-outline" titulo="Quando cai o seu salário?" aoTocar={() => router.push('/entrada')}
                detalhe="Com o dia e o valor, o Resumo mostra quanto sobra de cada um."
                direita={<Icone nome="chevron-forward" />} />
            </Cartela>
          </>
        )}
        {partesDeOutros ? <Texto tipo="nota" cor="suave">{`Não inclui ${partesDeOutros}, que também estão nas faturas.`}</Texto> : null}
      </View>

      {gastos.temAlgum ? (
        <Secao titulo={`Gastos de ${nomeDoMes(gastos.mes)}`}>
          <Cartela>
            <LinhaDeGasto seta gasto={{ nome: 'Até agora', icone: 'bar-chart-outline', total: gastos.total, limite: null, porVir: 0 }}
              detalhe={comoFoiOAnterior(gastos.total, gastos.anterior, gastos.mes, gastos.mes)} aoTocar={() => router.push('/gastos')} />
            {gastos.categorias.filter((c) => c.limite !== null).map((c) => (
              <LinhaDeGasto key={c.id} gasto={c} detalhe={null} aoTocar={() => router.push({ pathname: '/categoria', params: { id: c.id! } })} />
            ))}
          </Cartela>
        </Secao>
      ) : null}

      {porCategoria.length > 0 ? (
        <Secao titulo={`Por categoria, ${regra ? `no salário de ${nomeDoMes(periodo.mes)}` : 'pelo vencimento'}`}>
          <Cartela>
            {porCategoria.map((c) => (
              <View key={c.id ?? 'sem'} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
                <Icone nome={c.icone} />
                <View style={{ flex: 1, gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Texto>{c.nome}</Texto>
                    <Dinheiro valor={c.total} />
                  </View>
                  <Barra fracao={maiorCategoria > 0 ? c.total / maiorCategoria : 0} />
                </View>
              </View>
            ))}
          </Cartela>
          {gastos.temAlgum ? <Texto tipo="nota" cor="suave">Aqui conta quando o dinheiro sai. Acima, o dia da compra.</Texto> : null}
          {foraDaConta ? <Texto tipo="nota" cor="suave">{`Desse total, ${foraDaConta} não saem da conta.`}</Texto> : null}
        </Secao>
      ) : null}

      {proximos.length > 0 ? (
        <Secao titulo={regra ? 'Já comprometido dos próximos salários' : 'Já comprometido depois'}>
          <Cartela>
            {proximos.map((p) => <Conta key={p.mes} rotulo={mesPorExtenso(p.mes)} valor={p.total} />)}
          </Cartela>
          {fixasPorMes > 0 ? <Texto tipo="nota" cor="suave">{`Sem contar as contas fixas, ${formatarReais(fixasPorMes)} por mês.`}</Texto> : null}
        </Secao>
      ) : null}

      {lembrarDoBackup ? (
        <Cartela>
          <Linha icone="cloud-offline-outline" aoTocar={() => router.push('/backup')}
            titulo={ultimoBackup.dia ? 'Seu backup tem mais de um mês' : 'Você ainda não tem backup'}
            detalhe="Se perder este celular, só o backup traz seus dados de volta."
            direita={<Icone nome="chevron-forward" />} />
        </Cartela>
      ) : null}
    </Tela>
  );
}

const rotuloDoGuardado = (guardado: number) => (guardado > 0 ? 'Foi para investimentos' : 'Voltou de investimentos');

function Conta({ rotulo, valor }: { rotulo: string; valor: number }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: espaco.m, paddingVertical: 10 }}>
      <Texto style={{ flex: 1 }}>{rotulo}</Texto>
      <Dinheiro valor={valor} />
    </View>
  );
}

const comoFoi = (valor: number, dia: Dia) => `${formatarReais(valor)} em ${diaCurto(dia)}`;

/** O previsto só vira lançamento quando você confirma, porque a data e o valor podem mudar. */
function ConfirmarEntrada({ prevista }: { prevista: Prevista }) {
  const repo = useRepositorio();
  const [ocupado, setOcupado] = useState(false);
  const { entrada, mes, dia, valor, desconto, noBanco, jaLancada } = prevista;
  const titulo = `${entrada.descricao} de ${diaCurto(dia)} já caiu?`;

  async function fazer(tarefa: () => Promise<void>) {
    setOcupado(true);
    try {
      await tarefa();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }
  const confirmar = (ajustar: boolean) => fazer(async () => {
    const data = dia < hoje() ? dia : hoje();
    const id = await repo.confirmarEntrada(entrada, mes, data, valor);
    if (ajustar) router.push({ pathname: '/lancamento', params: { id } });
  });

  if (noBanco) {
    return (
      <Cartela>
        <Linha icone="cash-outline" titulo={titulo}
          detalhe={`O banco mostra ${comoFoi(noBanco.valor, noBanco.dia)}.${noBanco.valor === valor ? '' : ` O previsto era ${formatarReais(valor)}.`}`} />
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Botao titulo="Conferir" tipo="vazado" aoTocar={() => router.push('/banco')} desativado={ocupado} />
          <Botao titulo="É este" tipo="vazado" aoTocar={() => void fazer(() => repo.confirmarPeloBanco(entrada, mes, noBanco))} desativado={ocupado} />
        </View>
      </Cartela>
    );
  }

  return (
    <Cartela>
      <Linha icone="cash-outline" titulo={titulo}
        detalhe={valor <= 0 ? 'O desconto do convênio cobre todo o valor. Confira as compras lançadas nele.'
          : `${formatarReais(valor)} em ${entrada.meioNome}${desconto > 0 ? `, já sem ${formatarReais(desconto)} do convênio` : ''}`} />
      {jaLancada ? (
        <Linha icone="copy-outline" titulo={jaLancada.descricao} detalhe={`Você já lançou ${comoFoi(jaLancada.valor, jaLancada.data)}`}
          direita={<Botao titulo="É este" tipo="vazado" aoTocar={() => void fazer(() => repo.dizerQueEraEntrada(jaLancada.id, entrada.id, mes))} desativado={ocupado} />} />
      ) : null}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <Botao titulo="Caiu diferente" tipo="vazado" aoTocar={() => confirmar(true)} desativado={ocupado || valor <= 0} />
        <Botao titulo="Caiu" tipo="vazado" aoTocar={() => confirmar(false)} desativado={ocupado || valor <= 0} />
      </View>
    </Cartela>
  );
}
