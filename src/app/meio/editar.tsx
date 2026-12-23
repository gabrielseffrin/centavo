import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ehCartao, type Meio, type TipoDeMeio } from '@/dados/repositorio';
import { lerDiaDoMes } from '@/dominio/diaDoMes';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, Campo, Escolha, Tela, Texto } from '@/ui/basico';
import { espaco } from '@/ui/tema';

export default function EditarMeio() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const carregado = useConsulta(async (r) => ({ meio: id ? await r.meio(Number(id)) : null }), [id]);
  return (
    <>
      <Stack.Screen options={{ title: id ? 'Editar' : 'Novo cartão ou conta' }} />
      {carregado ? <Formulario meio={carregado.meio} /> : null}
    </>
  );
}

function Formulario({ meio }: { meio: Meio | null }) {
  const repo = useRepositorio();
  const [tipo, setTipo] = useState<TipoDeMeio>(meio?.tipo ?? 'credito');
  const [nome, setNome] = useState(meio?.nome ?? '');
  const [fechamento, setFechamento] = useState(meio && ehCartao(meio) ? String(meio.ciclo.diaFechamento) : '');
  const [vencimento, setVencimento] = useState(meio && ehCartao(meio) ? String(meio.ciclo.diaVencimento) : '');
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
      else await repo.criarMeio(nome.trim(), tipo, ciclo);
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
          { valor: 'dinheiro', rotulo: 'Dinheiro', icone: 'cash-outline' },
        ]} />
      )}
      <Campo rotulo="Nome" value={nome} onChangeText={setNome} maxLength={40}
        placeholder={credito ? 'Itaú, Mercado Pago…' : tipo === 'conta' ? 'Conta do banco' : 'Carteira'} />
      {credito ? (
        <View style={{ gap: espaco.m }}>
          <Campo rotulo="Dia em que a fatura fecha" value={fechamento} onChangeText={setFechamento} {...dia} />
          <Campo rotulo="Dia em que a fatura vence" value={vencimento} onChangeText={setVencimento} {...dia} />
          <Texto tipo="nota" cor="suave">
            {meio ? 'Dias novos valem para as próximas compras. As já lançadas ficam na fatura em que estão.'
              : 'Os dois dias aparecem na fatura e no app do banco. Compras feitas no dia do fechamento entram na próxima fatura.'}
          </Texto>
        </View>
      ) : null}
      {meio ? <Botao titulo="Remover" tipo="perigo" aoTocar={remover} /> : null}
    </Tela>
  );
}
