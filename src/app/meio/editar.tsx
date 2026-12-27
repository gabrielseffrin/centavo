import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ehCartao, ehConvenio, type EntradaFixa, type Meio, type TipoDeMeio } from '@/dados/repositorio';
import { faturasDeAgora } from '@/dados/panorama';
import { diaCurto, hoje } from '@/dominio/datas';
import { erroNoDia, lerDiaDoMes } from '@/dominio/diaDoMes';
import { formatarReais } from '@/dominio/dinheiro';
import { datasDaFatura, faturaDaCompra } from '@/dominio/fatura';
import { proximoPagamento } from '@/dominio/periodo';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, Campo, CampoDeReais, Cartela, Escolha, Icone, Linha, Tela, Texto } from '@/ui/basico';
import { espaco } from '@/ui/tema';

type TipoEscolhido = Exclude<TipoDeMeio, 'convenio'>;
const chamado = ({ tipo }: Meio) => (tipo === 'credito' ? 'cartão' : tipo);

const EXEMPLOS = { credito: 'Itaú, Mercado Pago…', conta: 'Conta do banco', vale: 'Vale-alimentação', dinheiro: 'Carteira' } as const;

/** `tipo` e `nome` chegam prontos quando o cadastro começa em uma conta que o banco mostrou. */
type Comeco = { tipo?: TipoEscolhido; nome?: string };

export default function EditarMeio() {
  const { id, tipo, nome } = useLocalSearchParams<{ id?: string } & Comeco>();
  const carregado = useConsulta(async (r) => {
    const [meio, entradas, pessoas, finais, ligadas, faturas] = await Promise.all([
      id ? r.meio(Number(id)) : null, r.entradasFixas(), r.pessoas(), id ? r.finaisDoCartao(Number(id)) : [], r.contasLigadas(), id ? faturasDeAgora(r, hoje(), null) : []]);
    return {
      meio, ligado: ligadas.some((l) => l.meioId === meio?.id),
      temFatura: faturas.some((f) => f.cartao.id === meio?.id && f.situacao !== 'paga' && f.total > 0),
      usam: pessoas.filter((p) => finais.some((f) => f.donoId === p.id)).map((p) => p.nome),
      recarga: entradas.find((e) => e.meioTipo === 'vale' && e.meioId === meio?.id) ?? null,
    };
  }, [id]);
  return (
    <>
      <Stack.Screen options={{ title: !id ? 'Novo cartão, conta ou vale' : carregado?.meio ? `Editar ${chamado(carregado.meio)}` : '' }} />
      {carregado ? <Formulario {...carregado} comeco={{ tipo, nome }} /> : null}
    </>
  );
}

function Formulario({ meio, usam, recarga, ligado, temFatura, comeco }: {
  meio: Meio | null; usam: string[]; recarga: EntradaFixa | null; ligado: boolean; temFatura: boolean; comeco: Comeco;
}) {
  const repo = useRepositorio();
  const [tipo, setTipo] = useState<TipoEscolhido>(meio && !ehConvenio(meio) ? meio.tipo : comeco.tipo ?? 'credito');
  const [nome, setNome] = useState(meio?.nome ?? comeco.nome ?? '');
  const [fechamento, setFechamento] = useState(meio && ehCartao(meio) ? String(meio.ciclo.diaFechamento) : '');
  const [vencimento, setVencimento] = useState(meio && ehCartao(meio) ? String(meio.ciclo.diaVencimento) : '');
  const [saldo, setSaldo] = useState(0);
  const [ocupado, setOcupado] = useState(false);

  const diaFechamento = lerDiaDoMes(fechamento);
  const diaVencimento = lerDiaDoMes(vencimento);
  const credito = tipo === 'credito';
  const ciclo = credito && diaFechamento !== null && diaVencimento !== null ? { diaFechamento, diaVencimento } : null;
  const falta = nome.trim() === '' ? 'Falta o nome' : !credito ? null
    : diaFechamento === null ? 'Falta o dia do fechamento' : diaVencimento === null ? 'Falta o dia do vencimento' : null;

  async function salvar() {
    setOcupado(true);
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
    const consequencias = [
      'O histórico fica.',
      temFatura && 'A fatura sai de A pagar, mas as suas compras e as parcelas que faltam continuam contando no Resumo.',
      recarga && 'A recarga mensal sai junto.',
      ligado && (credito ? 'O que falta conferir deste cartão sai, e o banco para de trazer as compras dele.' : 'O que falta conferir desta conta sai, e o banco para de trazer o que sai e entra nela.'),
    ];
    if (!(await confirmar(`Tirar ${meio!.nome}?`, consequencias.filter(Boolean).join(' '), 'Tirar'))) return;
    await repo.removerMeio(meio!.id);
    router.dismissTo('/carteira');
  }

  const dia = { keyboardType: 'number-pad', maxLength: 2, placeholder: '1 a 31' } as const;
  return (
    <Tela rodape={<Botao titulo={falta ?? 'Salvar'} aoTocar={salvar} ocupado={ocupado} desativado={falta !== null} />}>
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
          <View style={{ flexDirection: 'row', gap: espaco.m }}>
            <View style={{ flex: 1 }}><Campo rotulo="Fecha no dia" value={fechamento} onChangeText={setFechamento} erro={erroNoDia(fechamento)} {...dia} /></View>
            <View style={{ flex: 1 }}><Campo rotulo="Vence no dia" value={vencimento} onChangeText={setVencimento} erro={erroNoDia(vencimento)} {...dia} /></View>
          </View>
          <Texto tipo="nota" cor="suave">
            {meio ? 'Dias novos só valem para as próximas compras.'
              : `${ciclo ? `Compra de hoje vence em ${diaCurto(datasDaFatura(faturaDaCompra(hoje(), ciclo), ciclo).vencimento)}.` : 'Os dois dias estão na fatura.'} Compra no dia do fechamento entra na próxima.`}
          </Texto>
          {meio ? (
            <Cartela>
              <Linha icone="people-outline" titulo="Quem usa este cartão" direita={<Icone nome="chevron-forward" />}
                detalhe={usam.length > 0 ? `Você e ${usam.join(', ')}` : 'Separar compras de outra pessoa'}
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
                detalhe={recarga ? `${formatarReais(recarga.valor)}, próxima em ${diaCurto(proximoPagamento(hoje(), recarga))}` : 'Toque para dizer o valor e o dia'}
                aoTocar={() => router.push({ pathname: '/entrada', params: recarga ? { id: recarga.id } : { vale: meio.id } })} />
            </Cartela>
          ) : <CampoDeReais rotulo="Quanto tem nele hoje" valor={saldo} aoMudar={setSaldo} />}
          <Texto tipo="nota" cor="suave">Gasto com vale não diminui a sobra do salário.</Texto>
        </View>
      ) : null}
      {meio ? <Botao titulo={meio.tipo === 'dinheiro' ? 'Tirar da lista' : `Tirar ${chamado(meio)}`} tipo="perigo" aoTocar={remover} /> : null}
    </Tela>
  );
}
