import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { caiNaConta } from '@/dados/panorama';
import { ehConta, ehConvenio, type EntradaFixa, type Meio } from '@/dados/repositorio';
import { diaCurto, hoje } from '@/dominio/datas';
import { erroNoDia, lerDiaDoMes } from '@/dominio/diaDoMes';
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
    const daConta = entradas.find(caiNaConta);
    const primeira = !daConta;
    const defineCiclo = !vale && (existente ? daConta?.id === existente.id : primeira);
    const desconto = meios.find(ehConvenio)?.desconto;
    const temConvenio = !vale && desconto?.doMeuSalario === true && desconto.entradaId === (existente?.id ?? null);
    return { existente, vale, contas: meios.filter(ehConta), primeira, defineCiclo, temConvenio };
  }, [id, parametros.vale]);
  return (
    <>
      <Stack.Screen options={{ title: carregado?.vale ? 'Recarga do vale' : id ? carregado?.existente?.descricao ?? '' : carregado?.primeira === false ? 'Nova receita fixa' : 'Seu salário' }} />
      {carregado ? <Formulario {...carregado} /> : null}
    </>
  );
}

function Formulario({ existente, vale, contas, primeira, defineCiclo, temConvenio }: {
  existente: EntradaFixa | null; vale: Meio | null; contas: Meio[]; primeira: boolean; temConvenio: boolean;
  /** Só a receita que define o ciclo do Resumo diz até quando ela tem de durar. */
  defineCiclo: boolean;
}) {
  const repo = useRepositorio();
  const [descricao, setDescricao] = useState(existente?.descricao ?? vale?.nome ?? (primeira ? 'Salário' : ''));
  const [valor, setValor] = useState(existente?.valor ?? 0);
  const [textoDoDia, setTextoDoDia] = useState(existente ? String(existente.dia) : '');
  const [fimDeSemana, setFimDeSemana] = useState<FimDeSemana>(existente?.fimDeSemana ?? 'antecipa');
  const [meioId, setMeioId] = useState(vale?.id ?? existente?.meioId ?? contas[0]?.id ?? null);
  const [novaConta, setNovaConta] = useState('');
  const [ocupado, setOcupado] = useState(false);

  // O salário pode estar em uma conta que já saiu da lista: aí a escolha aparece mesmo com uma só, para dar para corrigir.
  // Decidido ao abrir, senão a escolha sumiria no toque que a corrige.
  const [soEsta] = useState(contas.length === 1 && contas[0]!.tipo === 'conta' && contas[0]!.id === meioId);
  const dia = lerDiaDoMes(textoDoDia);
  const falta = valor === 0 ? 'Falta o valor' : descricao.trim() === '' ? 'Falta o nome' : dia === null ? 'Falta o dia em que cai'
    : meioId === null && novaConta.trim() === '' ? 'Falta a conta' : null;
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

  const tirar = vale ? 'Tirar a recarga mensal' : `Tirar ${existente?.descricao}`;
  async function remover() {
    const espera = temConvenio ? ' As compras do convênio esperam até você dizer de qual salário saem.' : '';
    if (!(await confirmar(`${tirar}?`, `O que já foi confirmado continua nos lançamentos. As previsões somem.${espera}`, 'Tirar'))) return;
    await repo.removerEntradaFixa(existente!.id);
    router.back();
  }

  return (
    <Tela rodape={
      <>
        {proximo ? (
          <Texto tipo="nota" cor="suave" style={{ textAlign: 'center' }}>
            {`${vale ? 'Próxima' : 'Próximo'} em ${diaCurto(proximo.inicio)}${!defineCiclo ? '' : `, para o que vence até ${diaCurto(somarDias(proximo.fim, -1))}`}. Feriado não muda o dia.`}
          </Texto>
        ) : null}
        <Botao titulo={falta ?? 'Salvar'} aoTocar={salvar} ocupado={ocupado} desativado={falta !== null} />
      </>
    }>
      <CampoDeValor valor={valor} aoMudar={setValor} jaAberto={!existente} />
      {temConvenio ? <Texto tipo="nota" cor="suave">Ponha o valor de antes do convênio: o app desconta as compras dele.</Texto> : null}
      <Campo rotulo="Nome" value={descricao} onChangeText={setDescricao} maxLength={40} placeholder="Salário, adiantamento, aluguel…" />
      <Campo rotulo="Dia em que cai" value={textoDoDia} onChangeText={setTextoDoDia} erro={erroNoDia(textoDoDia)} keyboardType="number-pad" maxLength={2} placeholder="1 a 31" />
      <Secao rotulo="Se cair em fim de semana">
        <Escolha valor={fimDeSemana} aoEscolher={setFimDeSemana} opcoes={[
          { valor: 'antecipa', rotulo: 'Sexta' },
          { valor: 'adia', rotulo: 'Segunda' },
          { valor: 'mantem', rotulo: 'Não muda' },
        ]} />
      </Secao>
      {vale || soEsta ? null : contas.length > 0 ? (
        <Secao rotulo="Cai em qual conta">
          <Escolha valor={meioId} aoEscolher={setMeioId} opcoes={contas.map((c) => ({ valor: c.id, rotulo: c.nome }))} />
        </Secao>
      ) : <Campo rotulo="Conta em que cai" value={novaConta} onChangeText={setNovaConta} maxLength={40} placeholder="Conta Itaú" />}
      {existente ? <Botao titulo={tirar} tipo="perigo" aoTocar={remover} /> : null}
    </Tela>
  );
}
