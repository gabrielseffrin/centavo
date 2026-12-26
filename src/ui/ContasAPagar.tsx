import { router } from 'expo-router';
import { useState } from 'react';
import { jaLancadosQuePagam, nomeDaOcorrencia, ocorrenciaDe, precisaDeResposta, type ContaDoMes, type ContasAPagar as Lista } from '@/dados/contas';
import { saiEm } from '@/dominio/contasFixas';
import { diaCurto, hoje, nomeDoMes } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { useRepositorio } from '@/seguranca/Sessao';
import { avisar, escolherEntre, mensagemDe } from './avisos';
import { Cartela, Dinheiro, Icone, Linha } from './basico';

function comoEsta(item: ContaDoMes): string {
  const { situacao, mes, dia, conta, semAparecer, soma } = item;
  switch (situacao) {
    case 'a-vencer': return conta.ciclo ? `Cobrança em ${diaCurto(dia)}, ${conta.meioNome}` : `Vence em ${diaCurto(dia)}`;
    case 'vencida':
      if (!soma) return `Não veio em ${diaCurto(dia)}. Se vier, sai em ${diaCurto(saiEm(item, hoje()))}. Toque para responder`;
      return `${conta.ciclo ? 'Devia aparecer em' : 'Venceu em'} ${diaCurto(dia)}. Toque para responder`;
    case 'esquecida': return `Não aparece há ${semAparecer.length} meses. Toque para responder`;
    case 'chegou': return 'Chegou um parecido. Toque para conferir';
    case 'dispensada': return `Em ${nomeDoMes(mes)}, não. Toque para voltar a contar`;
  }
}

/** O que falta pagar das contas fixas. Fica recolhido: na maior parte do mês, basta o total. */
export function ContasAPagar({ itens, total }: Lista) {
  const repo = useRepositorio();
  const [aberta, setAberta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  if (itens.length === 0) return null;
  const semResposta = itens.filter((i) => precisaDeResposta(i.situacao)).length;

  async function jaPaguei({ conta, mes }: ContaDoMes) {
    // Quem já lançou como um gasto qualquer não precisa lançar de novo.
    const [achado] = await jaLancadosQuePagam(repo, conta, hoje(), mes);
    const resposta = achado ? await escolherEntre('Foi este?', `${achado.gasto.nome}, ${formatarReais(achado.gasto.valor)} em ${diaCurto(achado.gasto.dia)}, já está nos lançamentos.`, ['Foi outro', 'Foi este']) : 'Foi outro';
    if (achado && resposta === 'Foi este') await repo.pagarConta(achado.gasto.id, ocorrenciaDe({ conta, mes }));
    else if (resposta) router.push({ pathname: '/lancamento', params: { conta: conta.id, mes } });
  }

  async function responder(item: ContaDoMes) {
    const { conta, mes, dia, situacao, semAparecer } = item;
    if (situacao === 'chegou') return router.push('/banco');
    if (situacao === 'dispensada') return repo.voltarAContar(ocorrenciaDe(item));
    if (situacao === 'esquecida') {
      const resposta = await escolherEntre(`Ainda paga ${conta.descricao}?`, `Não aparece um pagamento há ${semAparecer.length} meses.`, ['Não pago mais', 'Ainda pago']);
      if (resposta === 'Não pago mais') await repo.encerrarContaFixa(conta.id);
      // Os mais antigos ficam respondidos. O último ainda pode estar por pagar.
      if (resposta === 'Ainda pago') await repo.dispensarConta(conta.id, semAparecer.slice(1));
      return;
    }
    const resposta = await escolherEntre(nomeDaOcorrencia(conta.descricao, mes), `${formatarReais(conta.valor)}, ${dia < hoje() ? 'era para' : 'para'} ${diaCurto(dia)}.`, ['Este mês não tem', 'Já paguei']);
    if (resposta === 'Este mês não tem') await repo.dispensarConta(conta.id, [mes]);
    if (resposta === 'Já paguei') await jaPaguei(item);
  }

  async function tocar(item: ContaDoMes) {
    if (ocupado) return;
    setOcupado(true);
    try { await responder(item); } catch (e) { avisar('Não foi possível salvar', mensagemDe(e)); }
    setOcupado(false);
  }

  return (
    <Cartela>
      <Linha titulo="Contas fixas a pagar" linhasDoTitulo={2} detalhe={semResposta > 0 ? `${semResposta} para responder` : undefined} alerta={semResposta > 0} aoTocar={() => setAberta(!aberta)}
        direita={<><Dinheiro valor={total} /><Icone nome={aberta ? 'chevron-up' : 'chevron-down'} /></>} />
      {aberta ? itens.map((item) => (
        <Linha key={`${item.conta.id}/${item.mes}`} icone={item.conta.categoriaIcone ?? 'repeat-outline'} titulo={item.conta.descricao} detalhe={comoEsta(item)}
          alerta={precisaDeResposta(item.situacao)} aoTocar={() => void tocar(item)}
          direita={<Dinheiro valor={item.conta.valor} cor={item.soma ? 'tinta' : 'suave'} />} />
      )) : null}
    </Cartela>
  );
}
