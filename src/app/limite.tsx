import { router, Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { useState } from 'react';
import { lerGastos, verGrafico } from '@/dados/gastos';
import type { Categoria } from '@/dados/repositorio';
import { competenciaDoDia, hoje, nomeDoMes } from '@/dominio/datas';
import type { Centavos } from '@/dominio/dinheiro';
import type { TotalDoMes } from '@/dominio/gastos';
import { comMaiuscula } from '@/dominio/texto';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, mensagemDe } from '@/ui/avisos';
import { Botao, CampoDeValor, Cartela, Secao, Tela, Texto, Total } from '@/ui/basico';

/** Quanto a pessoa quer gastar por mês em uma categoria. */
export default function Limite() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const agora = competenciaDoDia(hoje());
  const lidos = useConsulta(lerGastos);
  if (!lidos) return null;
  const categoria = lidos.categorias.find((c) => c.id === Number(id) && c.tipo === 'gasto');
  if (!categoria) return <Tela><Texto>Você tirou esta categoria.</Texto></Tela>;
  return <Formulario categoria={categoria} antes={verGrafico(lidos, agora, agora, categoria.id).filter((m) => m.mes < agora).slice(-3)} />;
}

function Formulario({ categoria: { id, nome, limite }, antes }: { categoria: Categoria; antes: TotalDoMes[] }) {
  const repo = useRepositorio();
  const navegacao = useNavigation();
  const [valor, setValor] = useState(limite ?? 0);
  const [ocupado, setOcupado] = useState(false);

  async function guardar(novo: Centavos | null) {
    setOcupado(true);
    try {
      await repo.definirLimite(id, novo);
      if (navegacao.isFocused()) router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  return (
    <Tela rodape={<Botao titulo={valor === 0 ? 'Falta o valor' : 'Salvar'} ocupado={ocupado} desativado={valor === 0} aoTocar={() => void guardar(valor)} />}>
      <Stack.Screen options={{ title: `Limite de ${nome}` }} />
      <CampoDeValor valor={valor} aoMudar={setValor} jaAberto={limite === null} />
      {antes.length > 0 ? (
        <Secao rotulo="Últimos meses">
          <Cartela>
            {[...antes].reverse().map((m) => <Total key={m.mes} rotulo={comMaiuscula(nomeDoMes(m.mes))} valor={m.total} />)}
          </Cartela>
        </Secao>
      ) : null}
      <Texto tipo="nota" cor="suave">Vale para todos os meses. Conta pelo dia da compra, e da parcelada, só a parcela do mês.</Texto>
      {limite === null ? null : <Botao titulo="Tirar limite" tipo="perigo" desativado={ocupado} aoTocar={() => void guardar(null)} />}
    </Tela>
  );
}
