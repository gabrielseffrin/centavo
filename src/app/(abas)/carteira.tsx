import { router } from 'expo-router';
import { ehCartao } from '@/dados/repositorio';
import { diaCurto, hoje } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { proximoPagamento } from '@/dominio/periodo';
import { useConsulta } from '@/seguranca/Sessao';
import { Botao, Cartela, Icone, Linha, Secao, Tela, Texto } from '@/ui/basico';

const ICONE_DO_MEIO = { credito: 'card-outline', conta: 'business-outline', dinheiro: 'cash-outline' } as const;

export default function Carteira() {
  const agora = hoje();
  const meios = useConsulta((r) => r.meios());
  const entradas = useConsulta((r) => r.entradasFixas());
  if (!meios || !entradas) return null;
  return (
    <Tela topo>
      <Texto tipo="titulo">Carteira</Texto>
      <Secao titulo="Cartões e contas">
        <Cartela>
          {meios.map((m) => (
            <Linha key={m.id} icone={ICONE_DO_MEIO[m.tipo]} titulo={m.nome}
              detalhe={ehCartao(m) ? `Fecha dia ${m.ciclo.diaFechamento}, vence dia ${m.ciclo.diaVencimento}`
                : m.tipo === 'conta' ? 'Pix, débito e transferências' : 'Dinheiro vivo'}
              direita={<Icone nome="chevron-forward" />}
              aoTocar={() => router.push(ehCartao(m)
                ? { pathname: '/meio/[id]', params: { id: m.id } }
                : { pathname: '/meio/editar', params: { id: m.id } })} />
          ))}
          <Botao titulo="Adicionar cartão ou conta" tipo="vazado" aoTocar={() => router.push('/meio/editar')} />
        </Cartela>
      </Secao>
      <Secao titulo="Salário e entradas fixas">
        <Cartela>
          {entradas.map((e, i) => (
            <Linha key={e.id} icone="calendar-outline" titulo={e.descricao}
              detalhe={`${formatarReais(e.valor)}, próximo em ${diaCurto(proximoPagamento(agora, e))}${i === 0 && entradas.length > 1 ? '. Define o ciclo do Resumo' : ''}`}
              direita={<Icone nome="chevron-forward" />}
              aoTocar={() => router.push({ pathname: '/entrada', params: { id: e.id } })} />
          ))}
          <Botao titulo={entradas.length === 0 ? 'Informar salário' : 'Adicionar entrada fixa'} tipo="vazado" aoTocar={() => router.push('/entrada')} />
        </Cartela>
      </Secao>
    </Tela>
  );
}
