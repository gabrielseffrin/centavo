import { router } from 'expo-router';
import { useState } from 'react';
import { prepararNovo } from '@/dados/rascunho';
import type { ParcelaDoMes } from '@/dados/repositorio';
import { competenciaDoDia, diaCompleto, diaCurto, diaPorExtenso, hoje, mesPorExtenso, somarMeses } from '@/dominio/datas';
import { useConsulta } from '@/seguranca/Sessao';
import { Botao, Campo, Cartela, Dinheiro, Icone, Linha, Secao, SeletorDeMes, Tela, Texto } from '@/ui/basico';
import { FiltroDeDono, filtroQueServe, passa, type Filtro } from '@/ui/Dono';

const normalizar = (texto: string) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export default function Lancamentos() {
  const [mes, setMes] = useState(competenciaDoDia(hoje()));
  const [busca, setBusca] = useState('');
  const [escolhido, setEscolhido] = useState<Filtro>(null);
  const lidos = useConsulta((r) => Promise.all([r.lancamentosDoMes(mes), r.parcelasDoMes(mes)]), [mes]);
  if (!lidos) return null;

  const [doMes, deAntes] = lidos;
  const todos = [...doMes, ...deAntes];
  const termo = normalizar(busca.trim());
  const filtro = filtroQueServe(escolhido, todos);
  const serve = (l: (typeof todos)[number]) => passa(filtro, l)
    && normalizar(`${l.descricao} ${l.categoriaNome ?? ''} ${l.meioNome} ${l.donoNome ?? ''}`).includes(termo);
  const visiveis = doMes.filter(serve);
  const parcelas = deAntes.filter(serve);
  const dias = [...new Set(visiveis.map((l) => l.data))];

  return (
    <Tela topo rodape={<Botao titulo="Lançar gasto" aoTocar={() => { prepararNovo(); router.push('/lancamento'); }} />}>
      <SeletorDeMes titulo={mesPorExtenso(mes)} aoVoltar={() => setMes(somarMeses(mes, -1))} aoAvancar={() => setMes(somarMeses(mes, 1))} />
      {todos.length > 0 ? <Campo rotulo="Buscar neste mês" value={busca} onChangeText={setBusca} /> : null}
      <FiltroDeDono itens={todos} filtro={filtro} aoFiltrar={setEscolhido} />
      <Parcelas parcelas={parcelas} sempreAbertas={termo !== '' || visiveis.length === 0} />
      {visiveis.length + parcelas.length === 0 ? (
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

/** Numa linha só, para não empurrar para baixo o que foi comprado neste mês. */
function Parcelas({ parcelas, sempreAbertas }: { parcelas: ParcelaDoMes[]; sempreAbertas: boolean }) {
  const [tocada, setTocada] = useState(false);
  if (parcelas.length === 0) return null;
  const aberta = sempreAbertas || tocada;
  return (
    <Cartela>
      <Linha icone="repeat-outline" titulo={`Parcelas: ${parcelas.length}`} detalhe="De compras anteriores"
        aoTocar={sempreAbertas ? undefined : () => setTocada(!tocada)}
        direita={(
          <>
            <Dinheiro tipo="forte" valor={parcelas.reduce((soma, p) => soma + p.valor, 0)} />
            {sempreAbertas ? null : <Icone nome={aberta ? 'chevron-up' : 'chevron-down'} />}
          </>
        )} />
      {aberta ? parcelas.map((p) => (
        <Linha key={p.lancamentoId} titulo={p.descricao}
          detalhe={[`${p.numero} de ${p.parcelas}`, p.meioNome, `comprado em ${p.numero > 12 ? diaCompleto(p.data) : diaCurto(p.data)}`, p.donoNome].filter(Boolean).join(', ')}
          aoTocar={() => router.push({ pathname: '/lancamento', params: { id: p.lancamentoId } })}
          direita={<Dinheiro valor={p.valor} cor={p.valor < 0 ? 'positivo' : 'tinta'} />} />
      )) : null}
    </Cartela>
  );
}
