import { router, Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { partes, type Parte } from '@/dados/panorama';
import type { Repositorio } from '@/dados/repositorio';
import { hoje, mesPorExtenso } from '@/dominio/datas';
import { formatarReais, type Centavos } from '@/dominio/dinheiro';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, CampoDeReais, Cartela, Dinheiro, Linha, Tela, Texto } from '@/ui/basico';

/** Se o app vê o dinheiro que entra em alguma conta. */
async function temContaLigada(repo: Repositorio): Promise<boolean> {
  const [contas, meios] = await Promise.all([repo.contasLigadas(), repo.meios()]);
  return contas.some((c) => meios.some((m) => m.id === c.meioId && m.tipo === 'conta'));
}

/** Quanto alguém já mandou da sua parte de uma fatura. */
export default function Acerto() {
  const parametros = useLocalSearchParams<{ pessoa: string; meio: string; fatura: string }>();
  const lida = useConsulta(async (r) => ({
    parte: (await partes(r, hoje())).find((p) =>
      p.pessoaId === Number(parametros.pessoa) && p.cartao.id === Number(parametros.meio) && p.competencia === parametros.fatura),
  }), [parametros.pessoa, parametros.meio, parametros.fatura]);
  if (!lida) return null;
  if (!lida.parte || lida.parte.falta === null) return <Tela><Texto>Não há o que acertar nesta fatura.</Texto></Tela>;
  return <Formulario parte={lida.parte} falta={lida.parte.falta} />;
}

function Formulario({ parte, falta }: { parte: Parte; falta: Centavos }) {
  const repo = useRepositorio();
  const navegacao = useNavigation();
  const { pessoaId, nome, cartao, competencia, recebido, fechada } = parte;
  const doBanco = useConsulta(async (r) => ({
    temConta: await temContaLigada(r),
    veioDoBanco: (await r.partesRecebidas()).some((p) => p.pessoaId === pessoaId && p.meioId === cartao.id && p.competencia === competencia),
  }), [pessoaId, cartao.id, competencia]);
  const devolver = falta < 0;
  const [valor, setValor] = useState(Math.abs(falta));
  const [ocupado, setOcupado] = useState(false);

  async function fazer(tarefa: () => Promise<void>) {
    setOcupado(true);
    try {
      await tarefa();
      // Com a busca gravando, salvar demora, e a pessoa pode já ter voltado.
      if (navegacao.isFocused()) router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  async function registrar() {
    // O recebido e o devolvido são uma soma só: apagar depois não traz de volta o que ela mandou.
    if (devolver && recebido > 0 && !(await confirmar(`Devolveu ${formatarReais(valor)} para ${nome}?`,
      `Isto sai dos ${formatarReais(recebido)} que ${nome} já mandou nesta fatura, e não dá para desfazer.`, 'Devolvi'))) return;
    await fazer(() => repo.registrarAcerto(pessoaId, cartao.id, competencia, devolver ? -valor : valor));
  }

  // Só fica negativo quando quem usa o app devolveu dinheiro, por um estorno maior que as compras.
  const devolveu = recebido < 0;
  const apagar = `Apagar o que foi ${devolveu ? 'devolvido' : 'recebido'}`;
  async function desfazer() {
    if (!(await confirmar(`${apagar}?`, `${formatarReais(Math.abs(recebido))} ${devolveu ? 'para' : 'de'} ${nome} nesta fatura voltam a faltar.${
      doBanco?.veioDoBanco ? ' O que veio do banco volta a aparecer em Para conferir, e sai também das outras faturas que pagou.' : ''}`, 'Apagar'))) return;
    await fazer(() => repo.desfazerAcerto(pessoaId, cartao.id, competencia));
  }

  return (
    <Tela rodape={falta === 0 ? undefined : (
      <Botao titulo={valor === 0 ? 'Falta o valor' : devolver ? 'Devolvi' : 'Recebi'} ocupado={ocupado} desativado={valor === 0}
        aoTocar={() => void registrar()} />
    )}>
      <Stack.Screen options={{ title: `Parte de ${nome}` }} />
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Dinheiro tipo="destaque" valor={Math.abs(falta)} adjustsFontSizeToFit numberOfLines={1} />
        <Texto tipo="nota" cor="suave">{falta === 0 ? 'Nada falta nesta fatura' : devolver ? 'a devolver' : 'a receber'}</Texto>
        <Texto tipo="nota" cor="suave">{`${cartao.nome}, ${mesPorExtenso(competencia).toLowerCase()}`}</Texto>
      </View>
      {recebido === 0 ? null : (
        <Cartela>
          <Linha titulo={parte.valor < 0 ? 'Estornos' : 'Comprou'} direita={<Dinheiro tipo="forte" valor={Math.abs(parte.valor)} />} />
          <Linha titulo={devolveu ? 'Você devolveu' : 'Já mandou'} direita={<Dinheiro tipo="forte" valor={Math.abs(recebido)} />} />
        </Cartela>
      )}
      {falta === 0 ? null : (
        <>
          <CampoDeReais rotulo={devolver ? 'Quanto você devolveu' : 'Quanto recebeu'} valor={valor} aoMudar={setValor} />
          {fechada ? null : <Texto tipo="nota" cor="suave">Fatura aberta: este valor ainda pode mudar.</Texto>}
          {devolver ? null : (
            <Texto tipo="nota" cor="suave">
              {doBanco?.temConta ? `Se vier por Pix, não marque aqui: ele aparece em Para conferir. Se o app não perguntar, abra o Pix e diga que é a parte de ${nome}.`
                : 'Não lance este dinheiro como receita: contaria duas vezes. Se já lançou, apague a receita.'}
            </Texto>
          )}
        </>
      )}
      {recebido !== 0 ? <Botao titulo={apagar} tipo="perigo" aoTocar={() => void desfazer()} desativado={ocupado} /> : null}
    </Tela>
  );
}
