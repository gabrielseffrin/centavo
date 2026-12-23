import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { caiNaConta } from '@/dados/panorama';
import { ehConta, ehConvenio, type EntradaFixa, type Meio } from '@/dados/repositorio';
import { diaCurto, hoje } from '@/dominio/datas';
import { lerDiaDoMes } from '@/dominio/diaDoMes';
import { periodoDoDia, somarDias, type FimDeSemana } from '@/dominio/periodo';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, Campo, CampoDeValor, Escolha, Secao, Tela, Texto } from '@/ui/basico';

export default function TelaDeEntradaFixa() {
  /** Com `vale`, a entrada é a recarga mensal dele, e não um salário. */
  const parametros = useLocalSearchParams<{ id?: string; vale?: string }>();
  const { id } = parametros;
  const carregado = useConsulta(async (r) => {
    const [existente, meios, entradas] = await Promise.all([id ? r.entradaFixa(Number(id)) : null, r.meios(), r.entradasFixas()]);
    const vale = meios.find((m) => m.tipo === 'vale' && m.id === (existente?.meioId ?? Number(parametros.vale))) ?? null;
    const primeira = !entradas.some(caiNaConta);
    const desconto = meios.find(ehConvenio)?.desconto;
    const temConvenio = !vale && desconto?.doMeuSalario === true && desconto.entradaId === (existente?.id ?? null);
    return { existente, vale, contas: meios.filter(ehConta), primeira, temConvenio };
  }, [id, parametros.vale]);
  return (
    <>
      <Stack.Screen options={{ title: carregado?.vale ? 'Recarga do vale' : id ? 'Editar entrada fixa' : carregado?.primeira === false ? 'Nova entrada fixa' : 'Seu salário' }} />
      {carregado ? <Formulario {...carregado} /> : null}
    </>
  );
}

function Formulario({ existente, vale, contas, primeira, temConvenio }: {
  existente: EntradaFixa | null; vale: Meio | null; contas: Meio[]; primeira: boolean; temConvenio: boolean;
}) {
  const repo = useRepositorio();
  const [descricao, setDescricao] = useState(existente?.descricao ?? vale?.nome ?? (primeira ? 'Salário' : ''));
  const [valor, setValor] = useState(existente?.valor ?? 0);
  const [textoDoDia, setTextoDoDia] = useState(existente ? String(existente.dia) : '');
  const [fimDeSemana, setFimDeSemana] = useState<FimDeSemana>(existente?.fimDeSemana ?? 'antecipa');
  const [meioId, setMeioId] = useState(vale?.id ?? existente?.meioId ?? contas[0]?.id ?? null);
  const [novaConta, setNovaConta] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const dia = lerDiaDoMes(textoDoDia);
  const pronto = descricao.trim() !== '' && valor > 0 && dia !== null && (meioId !== null || novaConta.trim() !== '');
  const proximo = dia === null ? null : periodoDoDia(periodoDoDia(hoje(), { dia, fimDeSemana }).fim, { dia, fimDeSemana });

  async function salvar() {
    setOcupado(true);
    try {
      // O campo da conta nova só aparece quando não há nenhuma, mesmo que o salário caísse em uma já removida.
      const conta = novaConta.trim() ? await repo.criarMeio(novaConta.trim(), 'conta', null) : meioId!;
      const dados = { descricao: descricao.trim(), valor, dia: dia!, fimDeSemana, meioId: conta };
      if (existente) await repo.editarEntradaFixa(existente.id, dados);
      else await repo.criarEntradaFixa(dados);
      router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  async function remover() {
    const espera = temConvenio ? ' As compras do convênio esperam até você dizer de qual salário saem.' : '';
    if (!(await confirmar(vale ? 'Remover a recarga mensal?' : `Remover ${existente!.descricao}?`,
      `O que já foi confirmado continua nos lançamentos. As previsões somem.${espera}`, 'Remover'))) return;
    await repo.removerEntradaFixa(existente!.id);
    router.back();
  }

  return (
    <Tela rodape={<Botao titulo="Salvar" aoTocar={salvar} ocupado={ocupado} desativado={!pronto} />}>
      <CampoDeValor valor={valor} aoMudar={setValor} jaAberto={!existente} />
      {temConvenio ? <Texto tipo="nota" cor="suave">Informe o valor de antes do desconto do convênio. O Centavo desconta as compras que você lançar.</Texto> : null}
      <Campo rotulo="Nome" value={descricao} onChangeText={setDescricao} maxLength={40} placeholder="Salário, adiantamento, aluguel…" />
      <Campo rotulo="Dia em que cai" value={textoDoDia} onChangeText={setTextoDoDia} keyboardType="number-pad" maxLength={2} placeholder="1 a 31" />
      <Secao titulo="Se cair em fim de semana">
        <Escolha valor={fimDeSemana} aoEscolher={setFimDeSemana} opcoes={[
          { valor: 'antecipa', rotulo: 'Cai na sexta' },
          { valor: 'adia', rotulo: 'Cai na segunda' },
          { valor: 'mantem', rotulo: 'Não muda' },
        ]} />
      </Secao>
      {vale ? null : contas.length > 0 ? (
        <Secao titulo="Conta">
          <Escolha valor={meioId} aoEscolher={setMeioId} opcoes={contas.map((c) => ({ valor: c.id, rotulo: c.nome }))} />
        </Secao>
      ) : <Campo rotulo="Conta em que cai" value={novaConta} onChangeText={setNovaConta} maxLength={40} placeholder="Conta Itaú" />}
      {proximo ? (
        <Texto cor="suave">
          {`O próximo cai em ${diaCurto(proximo.inicio)}${vale ? '' : ` e cobre o que vence até ${diaCurto(somarDias(proximo.fim, -1))}`}. Feriados não são considerados.`}
        </Texto>
      ) : null}
      {existente ? <Botao titulo="Remover" tipo="perigo" aoTocar={remover} /> : null}
    </Tela>
  );
}
