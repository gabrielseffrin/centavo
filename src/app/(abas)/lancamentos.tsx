import { router } from 'expo-router';
import { useState } from 'react';
import { prepararNovo } from '@/dados/rascunho';
import { competenciaDoDia, diaPorExtenso, hoje, mesPorExtenso, somarMeses } from '@/dominio/datas';
import { useConsulta } from '@/seguranca/Sessao';
import { Botao, Campo, Cartela, Dinheiro, Linha, Secao, SeletorDeMes, Tela, Texto } from '@/ui/basico';
import { FiltroDeDono, filtroQueServe, passa, type Filtro } from '@/ui/Dono';

const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export default function Lancamentos() {
  const [mes, setMes] = useState(competenciaDoDia(hoje()));
  const [busca, setBusca] = useState('');
  const [escolhido, setEscolhido] = useState<Filtro>(null);
  const todos = useConsulta((r) => r.lancamentosDoMes(mes), [mes]);
  if (!todos) return null;

  const termo = normalizar(busca.trim());
  const filtro = filtroQueServe(escolhido, todos);
  const visiveis = todos.filter((l) => passa(filtro, l)
    && normalizar(`${l.descricao} ${l.categoriaNome ?? ''} ${l.meioNome} ${l.donoNome ?? ''}`).includes(termo));
  const dias = [...new Set(visiveis.map((l) => l.data))];

  return (
    <Tela topo rodape={<Botao titulo="Lançar gasto" aoTocar={() => { prepararNovo(); router.push('/lancamento'); }} />}>
      <SeletorDeMes titulo={mesPorExtenso(mes)} aoVoltar={() => setMes(somarMeses(mes, -1))} aoAvancar={() => setMes(somarMeses(mes, 1))} />
      {todos.length > 0 ? <Campo rotulo="Buscar neste mês" value={busca} onChangeText={setBusca} /> : null}
      <FiltroDeDono itens={todos} filtro={filtro} aoFiltrar={setEscolhido} />
      {visiveis.length === 0 ? (
        <Texto cor="suave" style={{ textAlign: 'center' }}>
          {todos.length === 0 ? 'Nada lançado neste mês.' : termo ? 'Nenhum lançamento com esse texto.' : 'Nenhum lançamento seu neste mês.'}
        </Texto>
      ) : null}
      {dias.map((dia) => (
        <Secao key={dia} titulo={diaPorExtenso(dia)}>
          <Cartela>
            {visiveis.filter((l) => l.data === dia).map((l) => (
              <Linha key={l.id} icone={l.categoriaIcone ?? 'help-outline'} titulo={l.descricao}
                detalhe={[l.meioNome, l.parcelas > 1 && `em ${l.parcelas}x`, l.donoNome].filter(Boolean).join(', ')}
                aoTocar={() => router.push({ pathname: '/lancamento', params: { id: l.id } })}
                direita={<Dinheiro tipo="forte" valor={l.valor} cor={l.tipo === 'receita' ? 'positivo' : 'tinta'} />} />
            ))}
          </Cartela>
        </Secao>
      ))}
    </Tela>
  );
}
