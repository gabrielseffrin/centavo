import { router } from 'expo-router';
import { useState } from 'react';
import { caiNaConta } from '@/dados/panorama';
import type { Convenio, EntradaFixa, EntradaRecebida } from '@/dados/repositorio';
import { diaCurto, hoje } from '@/dominio/datas';
import { lerDiaDoMes } from '@/dominio/diaDoMes';
import { diaDoPagamento, mesDoDesconto } from '@/dominio/periodo';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, Campo, Escolha, Secao, Tela, Texto } from '@/ui/basico';

export default function TelaDoConvenio() {
  const carregado = useConsulta(async (r) => {
    const [ultimo, entradas, recebidas] = await Promise.all([r.convenio(), r.entradasFixas(), r.entradasRecebidas()]);
    return { convenio: ultimo?.convenio ?? null, ligado: ultimo?.ligado ?? false, salarios: entradas.filter(caiNaConta), recebidas };
  });
  return carregado ? <Formulario {...carregado} /> : null;
}

/** O número é a entrada fixa que paga o desconto. `falta` é quando ela foi removida e há outras para escolher. */
type QuemPaga = 'ninguem' | 'meu' | 'outro' | 'falta' | number;

const quemPagaHoje = ({ desconto }: Convenio): QuemPaga => (desconto.doMeuSalario ? desconto.entradaId ?? 'meu' : 'outro');

/** Desligado, o convênio guarda o nome e o dia da folha para quando for ligado de novo. */
function Formulario({ convenio, ligado, salarios, recebidas }: {
  convenio: Convenio | null; ligado: boolean; salarios: EntradaFixa[]; recebidas: EntradaRecebida[];
}) {
  const repo = useRepositorio();
  const [escolhido, setEscolhido] = useState<QuemPaga>(() => {
    const atual = convenio && ligado ? quemPagaHoje(convenio) : 'ninguem';
    return atual === 'meu' && salarios.length > 0 ? 'falta' : atual;
  });
  const [nome, setNome] = useState(convenio?.nome ?? 'Convênio');
  const [fechamento, setFechamento] = useState(String(convenio?.desconto.diaFechamento ?? ''));
  const [ocupado, setOcupado] = useState(false);

  // Quem cadastra o salário no meio do caminho volta para cá com a escolha "Do meu" já feita.
  const quemPaga = escolhido === 'meu' ? salarios[0]?.id ?? 'meu' : escolhido;
  const usa = quemPaga !== 'ninguem' && quemPaga !== 'falta';
  const doMeuSalario = usa && quemPaga !== 'outro';
  const salario = salarios.find((s) => s.id === quemPaga);
  const diaFechamento = lerDiaDoMes(fechamento);
  const pronto = quemPaga === 'ninguem'
    || (usa && nome.trim() !== '' && (!doMeuSalario || fechamento.trim() === '' || diaFechamento !== null));
  const compraDeHoje = salario && pronto
    ? diaDoPagamento(mesDoDesconto(hoje(), salario, diaFechamento, 0, recebidas.filter((r) => r.entradaId === salario.id)), salario)
    : null;

  async function salvar() {
    if (!usa && ligado && !(await confirmar('Desligar o convênio?',
      'As compras já feitas nele continuam no histórico e nos descontos que ainda vão cair.', 'Desligar'))) return;
    setOcupado(true);
    try {
      if (usa) {
        const entradaId = typeof quemPaga === 'number' ? quemPaga : null;
        await repo.salvarConvenio(nome.trim(), { doMeuSalario, entradaId, diaFechamento });
      } else if (ligado) await repo.removerMeio(convenio!.id);
      router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  return (
    <Tela rodape={<Botao titulo="Salvar" aoTocar={salvar} ocupado={ocupado} desativado={!pronto} />}>
      <Texto cor="suave">Convênio é a compra que a empresa desconta em folha, comum em farmácias e mercados.</Texto>
      <Secao titulo="De qual salário sai o desconto?">
        <Escolha valor={quemPaga} aoEscolher={setEscolhido} opcoes={[
          { valor: 'ninguem', rotulo: 'Não uso convênio' },
          ...(salarios.length > 1
            ? salarios.map((s) => ({ valor: s.id, rotulo: s.descricao }))
            : [{ valor: salarios[0]?.id ?? 'meu' as const, rotulo: 'Do meu' }]),
          { valor: 'outro', rotulo: 'De outra pessoa' },
        ]} />
        {quemPaga === 'falta' ? <Texto tipo="nota" cor="alerta">Escolha de qual salário sai. Até lá, as compras ficam só no histórico.</Texto> : null}
        {quemPaga === 'outro' ? <Texto tipo="nota" cor="suave">As compras ficam no histórico e não mexem na sua sobra.</Texto> : null}
        {doMeuSalario ? (
          <Texto tipo="nota" cor="suave">
            A compra diminui a previsão do salário que vai pagar por ela. Por isso, cadastre o salário com o valor de antes desse desconto.
          </Texto>
        ) : null}
      </Secao>
      {doMeuSalario && !salario ? (
        <Secao>
          <Texto>Falta o seu salário. Sem ele, as compras ficam só no histórico.</Texto>
          <Botao titulo="Informar salário" tipo="vazado" aoTocar={() => router.push('/entrada')} />
        </Secao>
      ) : null}
      {doMeuSalario ? (
        <Secao>
          <Campo rotulo="Dia em que a folha fecha (opcional)" value={fechamento} onChangeText={setFechamento}
            keyboardType="number-pad" maxLength={2} placeholder="1 a 31" />
          <Texto tipo="nota" cor="suave">
            Compras a partir desse dia ficam para o salário seguinte. Se não souber, deixe vazio.
            {compraDeHoje ? ` Uma compra de hoje sai do salário de ${diaCurto(compraDeHoje)}.` : ''}
          </Texto>
        </Secao>
      ) : null}
      {usa ? <Campo rotulo="Nome" value={nome} onChangeText={setNome} maxLength={40} placeholder="Convênio" /> : null}
      {ligado && usa ? <Texto tipo="nota" cor="suave">Mudanças valem para as compras que ainda não foram descontadas.</Texto> : null}
    </Tela>
  );
}
