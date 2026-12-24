import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ehCartao, ehConvenio, type EntradaFixa, type Meio, type TipoDeMeio } from '@/dados/repositorio';
import { diaCurto, hoje } from '@/dominio/datas';
import { lerDiaDoMes } from '@/dominio/diaDoMes';
import { formatarReais } from '@/dominio/dinheiro';
import { proximoPagamento } from '@/dominio/periodo';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, Campo, CampoDeReais, Cartela, Escolha, Icone, Linha, Tela, Texto } from '@/ui/basico';
import { espaco } from '@/ui/tema';

const EXEMPLOS = { credito: 'Itaú, Mercado Pago…', conta: 'Conta do banco', vale: 'Vale-alimentação', dinheiro: 'Carteira' } as const;

export default function EditarMeio() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const carregado = useConsulta(async (r) => {
    const [meio, entradas, pessoas, finais] = await Promise.all([
      id ? r.meio(Number(id)) : null, r.entradasFixas(), r.pessoas(), id ? r.finaisDoCartao(Number(id)) : []]);
    return { meio, usam: pessoas.filter((p) => finais.some((f) => f.donoId === p.id)).map((p) => p.nome), recarga: entradas.find((e) => e.meioTipo === 'vale' && e.meioId === meio?.id) ?? null };
  }, [id]);
  return (
    <>
      <Stack.Screen options={{ title: id ? 'Editar' : 'Novo cartão, conta ou vale' }} />
      {carregado ? <Formulario {...carregado} /> : null}
    </>
  );
}

function Formulario({ meio, usam, recarga }: { meio: Meio | null; usam: string[]; recarga: EntradaFixa | null }) {
  const repo = useRepositorio();
  const [tipo, setTipo] = useState<Exclude<TipoDeMeio, 'convenio'>>(meio && !ehConvenio(meio) ? meio.tipo : 'credito');
  const [nome, setNome] = useState(meio?.nome ?? '');
  const [fechamento, setFechamento] = useState(meio && ehCartao(meio) ? String(meio.ciclo.diaFechamento) : '');
  const [vencimento, setVencimento] = useState(meio && ehCartao(meio) ? String(meio.ciclo.diaVencimento) : '');
  const [saldo, setSaldo] = useState(0);
  const [ocupado, setOcupado] = useState(false);

  const diaFechamento = lerDiaDoMes(fechamento);
  const diaVencimento = lerDiaDoMes(vencimento);
  const credito = tipo === 'credito';
  const pronto = nome.trim() !== '' && (!credito || (diaFechamento !== null && diaVencimento !== null));

  async function salvar() {
    setOcupado(true);
    const ciclo = credito ? { diaFechamento: diaFechamento!, diaVencimento: diaVencimento! } : null;
    try {
      if (meio) await repo.editarMeio(meio.id, nome.trim(), ciclo);
      else await repo.criarMeio(nome.trim(), tipo, ciclo, saldo);
      router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  async function remover() {
    if (!(await confirmar(`Remover ${meio!.nome}?`, 'Os lançamentos já feitos continuam no histórico.', 'Remover'))) return;
    await repo.removerMeio(meio!.id);
    router.dismissTo('/carteira');
  }

  const dia = { keyboardType: 'number-pad', maxLength: 2, placeholder: '1 a 31' } as const;
  return (
    <Tela rodape={<Botao titulo="Salvar" aoTocar={salvar} ocupado={ocupado} desativado={!pronto} />}>
      {meio ? null : (
        <Escolha valor={tipo} aoEscolher={setTipo} opcoes={[
          { valor: 'credito', rotulo: 'Cartão de crédito', icone: 'card-outline' },
          { valor: 'conta', rotulo: 'Conta', icone: 'business-outline' },
          { valor: 'vale', rotulo: 'Vale', icone: 'ticket-outline' },
          { valor: 'dinheiro', rotulo: 'Dinheiro', icone: 'cash-outline' },
        ]} />
      )}
      <Campo rotulo="Nome" value={nome} onChangeText={setNome} maxLength={40}
        placeholder={EXEMPLOS[tipo]} />
      {credito ? (
        <View style={{ gap: espaco.m }}>
          <Campo rotulo="Dia em que a fatura fecha" value={fechamento} onChangeText={setFechamento} {...dia} />
          <Campo rotulo="Dia em que a fatura vence" value={vencimento} onChangeText={setVencimento} {...dia} />
          <Texto tipo="nota" cor="suave">
            {meio ? 'Dias novos valem para as próximas compras. As já lançadas ficam na fatura em que estão.'
              : 'Os dois dias aparecem na fatura e no app do banco. Compras feitas no dia do fechamento entram na próxima fatura.'}
          </Texto>
          {meio ? (
            <Cartela>
              <Linha icone="people-outline" titulo="Quem usa este cartão" direita={<Icone nome="chevron-forward" />}
                detalhe={usam.length > 0 ? `Você e ${usam.join(', ')}` : 'Separe as compras de quem tem um adicional'}
                aoTocar={() => router.push({ pathname: '/meio/pessoas', params: { id: meio.id } })} />
            </Cartela>
          ) : null}
        </View>
      ) : null}
      {tipo === 'vale' ? (
        <View style={{ gap: espaco.m }}>
          {meio ? (
            <Cartela>
              <Linha icone="calendar-outline" titulo="Recarga mensal" direita={<Icone nome="chevron-forward" />}
                detalhe={recarga ? `${formatarReais(recarga.valor)}, próxima em ${diaCurto(proximoPagamento(hoje(), recarga))}` : 'Informar o valor e o dia'}
                aoTocar={() => router.push({ pathname: '/entrada', params: recarga ? { id: recarga.id } : { vale: meio.id } })} />
            </Cartela>
          ) : <CampoDeReais rotulo="Quanto tem nele hoje" valor={saldo} aoMudar={setSaldo} />}
          <Texto tipo="nota" cor="suave">O vale tem saldo próprio. Os gastos aparecem por categoria e não diminuem a sobra do salário.</Texto>
        </View>
      ) : null}
      {meio ? <Botao titulo="Remover" tipo="perigo" aoTocar={remover} /> : null}
    </Tela>
  );
}
