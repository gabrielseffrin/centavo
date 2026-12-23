import { router } from 'expo-router';
import { caiNaConta } from '@/dados/panorama';
import { ehCartao, ehConvenio, type Meio } from '@/dados/repositorio';
import { diaCurto, hoje } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { proximoPagamento } from '@/dominio/periodo';
import { useConsulta } from '@/seguranca/Sessao';
import { Botao, Cartela, Icone, Linha, Secao, Tela, Texto } from '@/ui/basico';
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
  const meios = useConsulta((r) => r.meios());
  const entradas = useConsulta((r) => r.entradasFixas());
  const saldos = useConsulta((r) => r.saldosDosVales());
  if (!meios || !entradas || !saldos) return null;

  const salarios = entradas.filter(caiNaConta);
  const descrever = (meio: Meio) => {
    if (ehCartao(meio)) return `Fecha dia ${meio.ciclo.diaFechamento}, vence dia ${meio.ciclo.diaVencimento}`;
    if (ehConvenio(meio)) return descreverConvenio(meio);
    if (meio.tipo === 'vale') return `Saldo de ${formatarReais(saldos.find((s) => s.meioId === meio.id)?.saldo ?? 0)}`;
    return meio.tipo === 'conta' ? 'Pix, débito e transferências' : 'Dinheiro vivo';
  };
  return (
    <Tela topo>
      <Texto tipo="titulo">Carteira</Texto>
      <Secao titulo="Cartões e contas">
        <Cartela>
          {meios.map((m) => (
            <Linha key={m.id} icone={ICONE_DO_MEIO[m.tipo]} titulo={m.nome} detalhe={descrever(m)}
              direita={<Icone nome="chevron-forward" />} aoTocar={() => abrir(m)} />
          ))}
          <Botao titulo="Adicionar cartão, conta ou vale" tipo="vazado" aoTocar={() => router.push('/meio/editar')} />
        </Cartela>
      </Secao>
      <Secao titulo="Salário e entradas fixas">
        <Cartela>
          {entradas.map((e) => (
            <Linha key={e.id} icone="calendar-outline" titulo={e.descricao}
              detalhe={`${formatarReais(e.valor)}, próximo em ${diaCurto(proximoPagamento(agora, e))}${e === salarios[0] && entradas.length > 1 ? '. Define o ciclo do Resumo' : ''}`}
              direita={<Icone nome="chevron-forward" />}
              aoTocar={() => router.push({ pathname: '/entrada', params: { id: e.id } })} />
          ))}
          <Botao titulo={salarios.length === 0 ? 'Informar salário' : 'Adicionar entrada fixa'} tipo="vazado" aoTocar={() => router.push('/entrada')} />
        </Cartela>
      </Secao>
    </Tela>
  );
}
