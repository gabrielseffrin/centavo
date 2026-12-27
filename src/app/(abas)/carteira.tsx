import { router } from 'expo-router';
import { lerContas } from '@/dados/contas';
import { caiNaConta, entradasAConfirmar } from '@/dados/panorama';
import { ehCartao, ehConvenio, type Meio } from '@/dados/repositorio';
import { proximoVencimento } from '@/dominio/contasFixas';
import { diaCurto, hoje } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { proximoPagamento } from '@/dominio/periodo';
import { useConsulta } from '@/seguranca/Sessao';
import { Cartela, Dinheiro, Icone, Linha, LinhaDeAdicionar, Secao, Tela, Texto } from '@/ui/basico';
import { descreverConvenio } from '@/ui/descreverConvenio';

const ICONE_DO_MEIO = {
  credito: 'card-outline', conta: 'business-outline', vale: 'ticket-outline', convenio: 'briefcase-outline', dinheiro: 'cash-outline',
} as const;

function abrir(meio: Meio) {
  if (ehConvenio(meio)) return router.push('/convenio');
  const params = { id: meio.id };
  router.push(ehCartao(meio) ? { pathname: '/meio/[id]', params } : { pathname: '/meio/editar', params });
}

export default function Carteira() {
  const agora = hoje();
  const lida = useConsulta(async (r) => {
    const [meios, entradas, saldos, esperam, { todas, respondida }] = await Promise.all([
      r.meios(), r.entradasFixas(), r.saldosDosVales(), entradasAConfirmar(r, agora), lerContas(r)]);
    return {
      meios, entradas, saldos, esperam: esperam.filter((e) => e.dia <= agora),
      contas: todas.filter((c) => !c.encerradaEm).map((c) => ({ ...c, proxima: proximoVencimento(c, respondida, agora) })),
    };
  }, [agora]);
  if (!lida) return null;

  const { meios, contas } = lida;
  const receitas = lida.entradas.filter(caiNaConta);
  const seta = <Icone nome="chevron-forward" />;

  function linhaDoVale(vale: Meio) {
    const recarga = lida!.entradas.find((e) => !caiNaConta(e) && e.meioId === vale.id);
    const saldo = lida!.saldos.find((s) => s.meioId === vale.id)?.saldo ?? 0;
    // Com recarga por confirmar, o saldo ainda não é o verdadeiro, e vermelho assustaria à toa.
    const faltam = recarga ? lida!.esperam.filter((e) => e.entrada.id === recarga.id).length : 0;
    return {
      detalhe: faltam > 0 ? `Confirme ${faltam === 1 ? 'a recarga' : `${faltam} recargas`} no Resumo`
        : recarga ? `Recarga de ${formatarReais(recarga.valor)} em ${diaCurto(proximoPagamento(agora, recarga))}` : 'Sem recarga mensal',
      direita: <><Dinheiro tipo="forte" valor={saldo} cor={saldo < 0 && faltam === 0 ? 'alerta' : 'tinta'} />{seta}</>,
    };
  }
  const descrever = (meio: Meio) => {
    if (meio.tipo === 'vale') return linhaDoVale(meio);
    return {
      detalhe: ehCartao(meio) ? `Fecha dia ${meio.ciclo.diaFechamento}, vence dia ${meio.ciclo.diaVencimento}` : ehConvenio(meio) ? descreverConvenio(meio) : undefined,
      direita: seta,
    };
  };
  return (
    <Tela topo>
      <Secao titulo="Cartões e contas">
        <Cartela>
          {meios.map((m) => <Linha key={m.id} icone={ICONE_DO_MEIO[m.tipo]} titulo={m.nome} {...descrever(m)} aoTocar={() => abrir(m)} />)}
          <LinhaDeAdicionar titulo="Adicionar cartão, conta ou vale" aoTocar={() => router.push('/meio/editar')} />
        </Cartela>
      </Secao>
      <Secao titulo="Salário e receitas fixas">
        <Cartela>
          {receitas.map((e, i) => (
            <Linha key={e.id} icone="calendar-outline" titulo={e.descricao}
              detalhe={`${formatarReais(e.valor)}, próximo em ${diaCurto(proximoPagamento(agora, e))}${i === 0 && receitas.length > 1 ? '. Define o ciclo do Resumo' : ''}`}
              direita={seta} aoTocar={() => router.push({ pathname: '/entrada', params: { id: e.id } })} />
          ))}
          <LinhaDeAdicionar titulo={receitas.length === 0 ? 'Adicionar salário' : 'Adicionar receita fixa'} aoTocar={() => router.push('/entrada')} />
        </Cartela>
      </Secao>
      <Secao titulo="Contas fixas">
        <Cartela>
          {contas.map((c) => (
            <Linha key={c.id} icone={c.categoriaIcone ?? 'repeat-outline'} titulo={c.descricao}
              detalhe={`${formatarReais(c.valor)}, próxima em ${diaCurto(c.proxima)}, ${c.meioNome}`}
              direita={seta} aoTocar={() => router.push({ pathname: '/conta-fixa', params: { id: c.id } })} />
          ))}
          <LinhaDeAdicionar titulo="Adicionar conta fixa" aoTocar={() => router.push('/conta-fixa')} />
        </Cartela>
        {contas.length === 0 ? <Texto tipo="nota" cor="suave">Aluguel, internet, assinaturas. Saem da sobra antes de vencer.</Texto> : null}
      </Secao>
    </Tela>
  );
}
