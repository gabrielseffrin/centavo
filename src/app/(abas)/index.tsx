import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { lerBackupFeito } from '@/dados/backupFeito';
import { previstasParaConfirmar } from '@/dados/entradas';
import { lerGastos, verMes } from '@/dados/gastos';
import { caiNaConta, faturasDeAgora, finaisSemDono, partes, regraDoCiclo, resumo as carregarResumo, type Resumo as DadosDoResumo } from '@/dados/panorama';
import { paraRetomar, prepararNovo, rascunho } from '@/dados/rascunho';
import { competenciaDoDia, diaCurto, diasEntre, hoje, mesPorExtenso, nomeDoMes, somarMeses, type Competencia } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { anteriorInteiro, limitesDoResumo } from '@/dominio/gastos';
import { acompanhar, descreverVencimento, pedeAtencao } from '@/dominio/investimento';
import { periodoDoDia, somarDias } from '@/dominio/periodo';
import { fraseDaSobra, fraseDoMes } from '@/dominio/sobra';
import { buscarCompras, ultimaBusca } from '@/pluggy/busca';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { confirmar } from '@/ui/avisos';
import { Barra, Botao, BotaoDeIcone, Cartela, Dinheiro, Icone, Linha, LinhaQueAbre, Secao, SeletorDeMes, Tela, Texto, Total } from '@/ui/basico';
import { ContasAPagar } from '@/ui/ContasAPagar';
import { LinhaDeFatura } from '@/ui/LinhaDeFatura';
import { LinhaDeGasto } from '@/ui/LinhaDeGasto';
import { ParaResponder, perguntaDaEntrada, perguntaDoBackup, perguntaDosFinais, perguntasDasPartes, type Pergunta } from '@/ui/ParaResponder';
import { espaco } from '@/ui/tema';

const DIAS_ATE_LEMBRAR_DO_BACKUP = 30;

export default function Resumo() {
  const agora = hoje();
  const [mes, setMes] = useState<Competencia | null>(null);
  const [contaAberta, setContaAberta] = useState(false);
  const [pendente, setPendente] = useState(paraRetomar);
  useFocusEffect(useCallback(() => setPendente(paraRetomar()), []));
  const faturas = useConsulta(async (r) => faturasDeAgora(r, agora, regraDoCiclo(await r.entradasFixas())), [agora]);
  const resumo = useConsulta((r) => carregarResumo(r, mes, agora), [mes, agora]);
  const aConfirmar = useConsulta((r) => previstasParaConfirmar(r, agora), [agora]);
  const backup = useConsulta(lerBackupFeito);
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

  if (!faturas || !resumo || !aConfirmar || !investimentos || !backup || !doBanco || !divisao || !gastos) return null;

  const { regra, periodo, aPagar, proximos, fixasPorMes } = resumo;
  const mesDeAgora = periodoDoDia(agora, regra).mes;
  const outroMes = periodo.mes !== mesDeAgora;
  const temDados = gastos.temAlgum || investimentos.length > 0 || proximos.length > 0 || faturas.some((f) => f.total !== 0);
  const comecando = !temDados && !regra && faturas.length === 0 && fixasPorMes === 0 && resumo.entra === 0 && !outroMes;

  const emAndamento = pendente && ([pendente.dados.descricao, pendente.dados.valor > 0 ? formatarReais(pendente.dados.valor) : '']
    .filter(Boolean).join(', ') || 'Lido de uma foto');
  const querDescartar = () => confirmar('Descartar o lançamento em andamento?', `${emAndamento} ainda não foi salvo.`, 'Descartar');
  const novo = () => { prepararNovo(); router.push('/lancamento'); };
  async function fotografar() {
    // O que foi lido basta fotografar de novo; o que foi digitado se perderia.
    prepararNovo();
    if (rascunho.ler() && !(await querDescartar())) return;
    rascunho.descartar();
    router.navigate('/nota');
  }

  // O salário que o banco já mostra tem a pergunta dele logo abaixo.
  const paraConferir = doBanco.novas - aConfirmar.filter((p) => p.noBanco).length;
  const backupVelho = !backup.ultimo || diasEntre(backup.ultimo, agora) > DIAS_ATE_LEMBRAR_DO_BACKUP;
  const perguntas = [
    emAndamento && {
      chave: 'rascunho', fixa: true, icone: 'create-outline', titulo: 'Lançamento em andamento', detalhe: emAndamento, aoTocar: () => router.push('/lancamento'),
      resposta: { titulo: 'Descartar', perigo: true, dar: async () => { if (await querDescartar()) { rascunho.descartar(); setPendente(null); } } },
    },
    doBanco.problema && {
      chave: 'problema', fixa: true, icone: 'alert-circle-outline', titulo: 'O banco precisa de atenção', detalhe: doBanco.problema, alerta: true, aoTocar: () => router.push('/pluggy'),
    },
    paraConferir > 0 && {
      chave: 'banco', icone: 'business-outline', titulo: `${paraConferir} do banco para conferir`,
      detalhe: `${paraConferir === 1 ? 'Pode' : 'Podem'} mudar ${regra ? 'a sobra' : 'o total'}`, aoTocar: () => router.push('/banco'),
    },
    // O salário muda a sobra. O vale esquecido pode esperar no "Mais".
    ...[...aConfirmar].sort((a, b) => Number(caiNaConta(b.entrada)) - Number(caiNaConta(a.entrada))).map((prevista) => perguntaDaEntrada(repo, prevista)),
    ...investimentos.map(({ id, nome, vencimento, registros }) => vencimento !== null && pedeAtencao(vencimento, acompanhar(registros).valor, agora) && {
      chave: `investimento/${id}`, icone: 'calendar-outline', titulo: descreverVencimento(vencimento, agora),
      detalhe: `${nome}${vencimento < agora ? '. Falta registrar o resgate.' : ''}`, aoTocar: () => router.push({ pathname: '/investimento/[id]', params: { id } }),
    }),
    ...perguntasDasPartes(divisao.partes),
    backup.porConfirmar ? perguntaDoBackup(repo, backup.porConfirmar) : temDados && backupVelho && {
      chave: 'backup', fixa: true, icone: 'cloud-offline-outline', titulo: backup.ultimo ? 'Backup com mais de um mês' : 'Você ainda não tem backup',
      detalhe: 'Sem ele, perder o celular é perder tudo.', aoTocar: () => router.push('/backup'),
    },
    ...divisao.semDono.map(perguntaDosFinais),
    !regra && !comecando && {
      chave: 'salario', fixa: true, icone: 'cash-outline', titulo: 'Quando cai o seu salário?', detalhe: 'Para mostrar quanto sobra', aoTocar: () => router.push('/entrada'),
    },
  ].filter((p): p is Pergunta => !!p);

  const conta = <ContaDoPeriodo resumo={resumo} outroMes={outroMes} passado={periodo.fim <= agora} aberta={contaAberta} aoAbrir={setContaAberta} aoMudar={setMes} />;
  const contasFixas = <ContasAPagar {...aPagar} naSobra={regra !== null} />;
  const [atuais, zeradas] = [faturas.filter((f) => f.total !== 0), faturas.filter((f) => f.total === 0)];
  const repetido = (cartaoId: number) => faturas.filter((f) => f.cartao.id === cartaoId).length > 1;
  const novoCartao = <Linha icone="card-outline" titulo="Adicionar cartão" detalhe="Com o dia em que fecha e o dia em que vence" direita={<Icone nome="chevron-forward" />} aoTocar={() => router.push('/meio/editar')} />;
  const limites = limitesDoResumo(gastos.categorias);

  return (
    <Tela topo rodape={
      <View style={{ flexDirection: 'row', gap: espaco.p }}>
        <BotaoDeIcone cheio nome="camera-outline" rotulo="Fotografar a nota" aoTocar={() => void fotografar()} />
        <View style={{ flex: 1 }}><Botao titulo="Lançar gasto" aoTocar={novo} /></View>
      </View>
    }>
      {comecando ? (
        <>
          <Texto tipo="titulo">Comece por aqui</Texto>
          <ParaResponder perguntas={perguntas} />
          <Cartela>
            {novoCartao}
            <Linha icone="cash-outline" titulo="Adicionar salário" detalhe="Para mostrar quanto sobra" direita={<Icone nome="chevron-forward" />} aoTocar={() => router.push('/entrada')} />
          </Cartela>
        </>
      ) : outroMes ? (
        <>
          {/* A foto de uma nota pode ter ficado pela metade, e o próximo lançamento a descarta. */}
          <ParaResponder perguntas={perguntas.filter((p) => p.chave === 'rascunho')} />
          {conta}
          {aPagar.itens.length > 0 ? <Cartela>{contasFixas}</Cartela> : null}
          <Botao titulo={`Voltar para ${nomeDoMes(mesDeAgora)}`} tipo="vazado" aoTocar={() => setMes(null)} />
        </>
      ) : (
        <>
          {conta}
          <ParaResponder perguntas={perguntas} />
          <Secao titulo="A pagar">
            <Cartela>
              {atuais.map((f) => <LinhaDeFatura key={`${f.cartao.id}/${f.competencia}`} fatura={f} hoje={agora} periodo={periodo} repetido={repetido(f.cartao.id)} />)}
              {zeradas.map((f) => <LinhaDeFatura key={`${f.cartao.id}/${f.competencia}`} fatura={f} hoje={agora} periodo={periodo} repetido={repetido(f.cartao.id)} />)}
              {faturas.length === 0 ? novoCartao : null}
              {contasFixas}
            </Cartela>
          </Secao>
          {gastos.temAlgum ? (
            <Secao titulo={`Gastos de ${nomeDoMes(gastos.mes)}`}>
              <Cartela>
                <LinhaDeGasto seta gasto={{ nome: 'Até agora', icone: 'bar-chart-outline', total: gastos.total, limite: null, porVir: 0 }}
                  detalhe={anteriorInteiro(gastos.anterior, gastos.mes)} aoTocar={() => router.push('/gastos')} />
                {limites.aVista.map((c) => (
                  <LinhaDeGasto key={c.id} gasto={c} detalhe={null} destaque="resta" aoTocar={() => router.push({ pathname: '/categoria', params: { id: c.id! } })} />
                ))}
                {limites.outros > 0 ? (
                  <Linha titulo={`Mais ${limites.outros} com limite`} aoTocar={() => router.push('/gastos')} direita={<Icone nome="chevron-forward" />} />
                ) : null}
              </Cartela>
            </Secao>
          ) : null}
          {proximos.length > 0 ? <Comprometido proximos={proximos} fixasPorMes={fixasPorMes} doSalario={regra !== null} /> : null}
        </>
      )}
    </Tela>
  );
}

const quantoDe = (valor: number, deQuem: string) => (valor > 0 ? `${formatarReais(valor)} d${deQuem}` : '');

/** O número grande e, com um toque, a conta que chega a ele. Em outro mês ela já vem aberta: é só o que há para ver. */
function ContaDoPeriodo({ resumo, outroMes, passado, aberta, aoAbrir, aoMudar }: {
  resumo: DadosDoResumo; outroMes: boolean; passado: boolean; aberta: boolean; aoAbrir: (aberta: boolean) => void; aoMudar: (mes: Competencia) => void;
}) {
  const { regra, periodo, entra, sai, guardado, sobra, aPagar, temPrevisao, noVale, noConvenio, dosOutros, porCategoria } = resumo;
  const comFixas = aPagar.total > 0;
  const deOutros = dosOutros.map(({ nome, total }) => `${formatarReais(total)} de ${nome}`).join(' e ');
  const foraDaConta = [quantoDe(noVale, 'o vale'), quantoDe(noConvenio, 'o convênio')].filter(Boolean).join(' e ');
  const maior = porCategoria[0]?.total ?? 0;
  const mostrar = outroMes || aberta;
  // De antes do cadastro, o salário não aparece, e dizer que faltou dinheiro seria falso.
  const temSobra = regra !== null && !(passado && entra === 0);

  const numero = (
    <>
      <Dinheiro tipo="destaque" valor={temSobra ? Math.abs(sobra) : sai + aPagar.total} cor={temSobra && sobra < 0 ? 'alerta' : 'tinta'} adjustsFontSizeToFit numberOfLines={1} />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
        <Texto tipo="nota" cor="suave" style={{ flexShrink: 1, textAlign: 'center' }}>
          {temSobra ? fraseDaSobra({ sobra, comFixas, temPrevisao, passado }) : fraseDoMes({ dividido: deOutros !== '', comFixas, passado })}
        </Texto>
        {outroMes ? null : <Icone nome={aberta ? 'chevron-up' : 'chevron-down'} tamanho={16} />}
      </View>
    </>
  );

  return (
    <View style={{ gap: espaco.m }}>
      <View style={{ gap: espaco.p }}>
        <SeletorDeMes
          titulo={regra ? `Salário de ${nomeDoMes(periodo.mes)}` : mesPorExtenso(periodo.mes)}
          detalhe={regra ? `${diaCurto(periodo.inicio)} a ${diaCurto(somarDias(periodo.fim, -1))}` : undefined}
          aoVoltar={() => aoMudar(somarMeses(periodo.mes, -1))} aoAvancar={() => aoMudar(somarMeses(periodo.mes, 1))} />
        {outroMes ? <View style={{ alignItems: 'center' }}>{numero}</View> : (
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberta }} accessibilityHint="Mostra a conta" onPress={() => aoAbrir(!aberta)}
            style={({ pressed }) => ({ alignItems: 'center', opacity: pressed ? 0.6 : 1 })}>
            {numero}
          </Pressable>
        )}
      </View>
      {mostrar ? (
        <>
          <Cartela>
            {regra || entra !== 0 ? <Total rotulo={temPrevisao ? 'Entra (previsto)' : 'Entra'} valor={entra} /> : null}
            <Total rotulo={deOutros ? 'Sai do seu bolso' : 'Sai em faturas e débito'} valor={sai} />
            {guardado !== 0 ? <Total rotulo={guardado > 0 ? 'Foi para investimentos' : 'Voltou de investimentos'} valor={Math.abs(guardado)} /> : null}
            {comFixas ? <Total rotulo="Contas fixas a pagar" valor={aPagar.total} /> : null}
            {deOutros ? <Texto tipo="nota" cor="suave" style={{ paddingVertical: espaco.p }}>{`Sem os ${deOutros}, que também estão nas faturas.`}</Texto> : null}
          </Cartela>
          {porCategoria.length > 0 ? (
            <Secao titulo="Por categoria, pelo dia em que o dinheiro sai">
              <Cartela>
                {porCategoria.map((c) => (
                  <View key={c.id ?? 'sem'} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 }}>
                    <Icone nome={c.icone} />
                    <View style={{ flex: 1, gap: 6 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Texto>{c.nome}</Texto>
                        <Dinheiro valor={c.total} />
                      </View>
                      <Barra fracao={maior > 0 ? c.total / maior : 0} />
                    </View>
                  </View>
                ))}
              </Cartela>
              {foraDaConta ? <Texto tipo="nota" cor="suave">{`${foraDaConta} não saem da conta.`}</Texto> : null}
            </Secao>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

/** Só o que já foi lançado. Fica depois dos gastos: somado às faturas acima, contaria o mesmo dinheiro duas vezes. */
function Comprometido({ proximos, fixasPorMes, doSalario }: Pick<DadosDoResumo, 'proximos' | 'fixasPorMes'> & { doSalario: boolean }) {
  const [aberto, setAberto] = useState(false);
  const [primeiro, ...outros] = proximos;
  const temMais = outros.length > 0 || fixasPorMes > 0;
  return (
    <Cartela>
      <LinhaQueAbre titulo={`Comprometido ${doSalario ? 'do salário de' : 'em'} ${nomeDoMes(primeiro!.mes)}`} valor={primeiro!.total} aberta={aberto} aoTocar={temMais ? () => setAberto(!aberto) : undefined} />
      {aberto ? (
        <>
          {outros.map((p) => <Total key={p.mes} rotulo={doSalario ? `Salário de ${nomeDoMes(p.mes)}` : mesPorExtenso(p.mes)} valor={p.total} />)}
          {fixasPorMes > 0 ? <Texto tipo="nota" cor="suave" style={{ paddingVertical: espaco.p }}>{`Mais ${formatarReais(fixasPorMes)} por mês de contas fixas.`}</Texto> : null}
        </>
      ) : null}
    </Cartela>
  );
}
