import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { carteira, type Banco, type Cadastrado, type DoBanco } from '@/dados/panorama';
import { diaCurto, diasEntre, hoje, type Dia } from '@/dominio/datas';
import { juntarDetalhes } from '@/dominio/detalhes';
import { formatarReais, type Centavos } from '@/dominio/dinheiro';
import { descreverVencimento } from '@/dominio/investimento';
import { juntarIguais } from '@/dominio/posicoes';
import { avisosDosInvestimentos, buscarCompras } from '@/pluggy/busca';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, mensagemDe } from '@/ui/avisos';
import { Botao, Cartela, Dinheiro, Icone, Linha, LinhaDeAdicionar, Secao, Tela, Texto } from '@/ui/basico';
import { PAUSA_MS } from '@/ui/Dono';
import {
  detalheDaPosicao, dizerRendimento, fraseDaCarteira, ICONE_DO_INVESTIMENTO, porQueEstaFora, tituloNoGrupo,
} from '@/ui/investimentos';
import { espaco } from '@/ui/tema';

const DIAS_ATE_PEDIR_ATUALIZACAO = 30;
/** Quantas aplicações iguais aparecem de cada vez. */
const IGUAIS_POR_VEZ = 30;

const abrirPosicao = ({ id }: DoBanco) => router.navigate({ pathname: '/investimento/posicao', params: { id } });
const adicionar = () => router.navigate('/investimento/editar');
const somar = (posicoes: DoBanco[]) => posicoes.reduce((soma, p) => soma + p.valor, 0);

export default function Investimentos() {
  const repo = useRepositorio();
  const lido = useConsulta(async (r) => {
    const [tudo, avisos, conexoes, chaves] = await Promise.all([carteira(r), avisosDosInvestimentos(r), r.conexoes(), r.chavesDaPluggy()]);
    return { ...tudo, avisos, temChaves: chaves !== null, temBanco: conexoes.length > 0, bancoLido: conexoes.some((c) => c.investimentosLidosEm) };
  });
  const [buscando, setBuscando] = useState(true);
  const [falha, setFalha] = useState<string | null>(null);
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let montado = true;
    buscarCompras(repo, vez > 0).then(() => null, mensagemDe).then((erro) => {
      if (!montado) return;
      setFalha(erro);
      setBuscando(false);
    });
    return () => { montado = false; };
  }, [repo, vez]);
  if (!lido) return null;

  const { bancos, fora, perguntas, cadastrados, resgatados, avisos, temChaves, temBanco, bancoLido } = lido;
  const doBanco = bancos.length + fora.length > 0;
  const vazio = !doBanco && perguntas.length + cadastrados.length + resgatados.length === 0;
  const tentar = () => {
    setBuscando(true);
    setFalha(null);
    setVez(vez + 1);
  };
  return (
    <Tela topo>
      {vazio ? (
        <Vazio temBanco={temBanco} bancoLido={bancoLido} buscando={buscando} falha={avisos.length > 0 ? null : falha} temAviso={avisos.length > 0}
          aoTentar={tentar} />
      ) : (
        <View style={{ alignItems: 'center' }}>
          <Dinheiro tipo="destaque" valor={lido.total} adjustsFontSizeToFit numberOfLines={1} />
          <Texto tipo="nota" cor="suave" style={{ textAlign: 'center' }}>{fraseDaCarteira(lido)}</Texto>
        </View>
      )}
      {avisos.map((aviso) => (
        <Pressable key={aviso} accessibilityRole="button" onPress={() => router.navigate('/pluggy')}>
          <Cartela style={{ paddingVertical: espaco.m }}><Texto tipo="nota" cor="alerta">{aviso}</Texto></Cartela>
        </Pressable>
      ))}
      {temChaves && (avisos.length > 0 || (temBanco && !bancoLido && !buscando && !falha)) ? (
        <Botao titulo="Buscar de novo" tipo="vazado" ocupado={buscando} aoTocar={tentar} />
      ) : null}
      {falha && vez > 0 && avisos.length > 0 ? <Texto tipo="nota" cor="suave">{falha}</Texto> : null}
      {perguntas.length > 0 ? <Perguntas perguntas={perguntas} /> : null}
      {bancos.map((banco) => <DoMesmoBanco key={banco.conexaoId} banco={banco} />)}
      {doBanco ? (
        <Texto tipo="nota" cor="suave">O que vem do banco não mexe na sobra do salário. Se saiu do salário, registre à mão.</Texto>
      ) : null}
      {vazio ? null : (
        <Secao titulo={doBanco ? 'Cadastrados por você' : undefined}>
          <Cartela>
            {cadastrados.map((c) => <LinhaDoCadastrado key={c.investimento.id} item={c} />)}
            <LinhaDeAdicionar titulo="Adicionar investimento" aoTocar={adicionar} />
          </Cartela>
        </Secao>
      )}
      {fora.length > 0 ? <ForaDoTotal posicoes={fora} /> : null}
      {resgatados.length > 0 ? (
        <Secao titulo="Já resgatados"><Cartela>{resgatados.map((c) => <LinhaDoCadastrado key={c.investimento.id} item={c} />)}</Cartela></Secao>
      ) : null}
    </Tela>
  );
}

/** Enquanto não há nada para somar. Dá para adicionar à mão em qualquer caso, mesmo com o banco fora do ar. */
function Vazio({ temBanco, bancoLido, buscando, falha, temAviso, aoTentar }: {
  temBanco: boolean; bancoLido: boolean; buscando: boolean; falha: string | null; temAviso: boolean; aoTentar: () => void;
}) {
  const aMao = <Botao titulo="Adicionar à mão" tipo="vazado" aoTocar={adicionar} />;
  if (temBanco && buscando) return <><Texto cor="suave" accessibilityLiveRegion="polite">Buscando no banco…</Texto>{aMao}</>;
  if (temBanco && falha) {
    return (
      <Cartela style={{ paddingVertical: espaco.m }}>
        <Texto>{falha}</Texto>
        <Botao titulo="Tentar de novo" tipo="vazado" aoTocar={aoTentar} />
        {aMao}
      </Cartela>
    );
  }
  // O aviso já diz o que fazer.
  if (temBanco && temAviso) return aMao;
  // A busca pode ter sido feita por outra tela, logo depois de adicionar o banco.
  if (temBanco && !bancoLido) return <><Texto cor="suave">O banco ainda não mandou os investimentos. Pode levar alguns minutos.</Texto>{aMao}</>;
  return (
    <Cartela style={{ paddingVertical: espaco.m }}>
      <Texto>
        {temBanco ? 'O banco não mandou nenhum investimento. Um novo pode levar alguns dias. O que faltar, adicione à mão.'
          : 'Veja aqui quanto você tem guardado e quanto já rendeu.'}
      </Texto>
      {temBanco ? null : <Botao titulo="Trazer do banco" tipo="vazado" aoTocar={() => router.navigate('/pluggy')} />}
      {aMao}
    </Cartela>
  );
}

/** Sem a resposta, o mesmo dinheiro poderia entrar duas vezes no total. */
function Perguntas({ perguntas }: { perguntas: Cadastrado[] }) {
  const repo = useRepositorio();
  const [ocupado, setOcupado] = useState(false);
  async function responder(id: number, noBanco: boolean) {
    setOcupado(true);
    try { await repo.dizerSeEstaNoBanco(id, noBanco); } catch (e) { avisar('Não foi possível salvar', mensagemDe(e)); }
    setTimeout(() => setOcupado(false), PAUSA_MS);
  }
  return (
    <Secao titulo="Para responder">
      <Texto tipo="nota" cor="suave">
        Pode ser o mesmo dinheiro que o banco mostra abaixo. Até você responder, fica fora do total. Aplicou nesse banco há poucos dias? É o mesmo: ele demora a mostrar.
      </Texto>
      {perguntas.map(({ investimento: { id, nome, tipo }, posicao }) => (
        <Cartela key={id}>
          <Linha icone={ICONE_DO_INVESTIMENTO[tipo]} titulo={nome} detalhe="É o que o banco mostra?"
            direita={<Dinheiro tipo="forte" valor={posicao.valor} />} aoTocar={() => abrirCadastrado(id)} />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
            <Botao titulo="É outro" tipo="vazado" desativado={ocupado} aoTocar={() => void responder(id, false)} />
            <Botao titulo="É o mesmo" tipo="vazado" desativado={ocupado} aoTocar={() => void responder(id, true)} />
          </View>
        </Cartela>
      ))}
    </Secao>
  );
}

/** O valor e, embaixo, quanto rendeu. `rendeu` null é quando não dá para saber, e o alto da tela diz em quantos. */
function ValorERendimento({ valor, rendeu }: { valor: Centavos; rendeu: Centavos | null }) {
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Dinheiro tipo="forte" valor={valor} />
      {rendeu ? (
        <Texto tipo="nota" cor={rendeu > 0 ? 'positivo' : 'suave'} accessibilityLabel={dizerRendimento(rendeu)} style={{ fontVariant: ['tabular-nums'] }}>
          {`${rendeu > 0 ? '+' : ''}${formatarReais(rendeu)}`}
        </Texto>
      ) : null}
    </View>
  );
}

function DoMesmoBanco({ banco: { nome, total, de, posicoes } }: { banco: Banco }) {
  const agora = hoje();
  return (
    <Secao titulo={`${nome}, em ${diaCurto(de)}`} acao={<Dinheiro tipo="nota" cor="suave" valor={total} />}>
      <Cartela>
        {juntarIguais(posicoes).map((iguais) => {
          const [p] = iguais as [DoBanco];
          return iguais.length > 1 ? <Iguais key={p.id} iguais={iguais} diaDoBanco={de} agora={agora} /> : (
            <Linha key={p.id} titulo={p.nome} detalhe={detalheDaPosicao(p, { diaDoBanco: de, hoje: agora })}
              direita={<ValorDoBanco posicao={p} />} aoTocar={() => abrirPosicao(p)} />
          );
        })}
      </Cartela>
    </Secao>
  );
}

/** Sem valor em reais, zero pareceria uma aplicação que acabou. */
const ValorDoBanco = ({ posicao: { valor, rendeu } }: { posicao: DoBanco }) =>
  (valor > 0 ? <ValorERendimento valor={valor} rendeu={rendeu} /> : <Icone nome="chevron-forward" />);

function Iguais({ iguais, diaDoBanco, agora }: { iguais: DoBanco[]; diaDoBanco: Dia; agora: Dia }) {
  const [ate, setAte] = useState(0);
  const [p] = iguais as [DoBanco];
  // Faltando o de uma, a soma diria menos do que rendeu.
  const rendeu = iguais.some((igual) => igual.rendeu === null) ? null : iguais.reduce((soma, igual) => soma + igual.rendeu!, 0);
  return (
    <>
      <Linha titulo={p.nome} detalhe={`${iguais.length} aplicações`} aoTocar={() => setAte(ate > 0 ? 0 : IGUAIS_POR_VEZ)}
        aberta={ate > 0} direita={<ValorERendimento valor={somar(iguais)} rendeu={rendeu} />} />
      {iguais.slice(0, ate).map((igual) => (
        <Linha key={igual.id} titulo={tituloNoGrupo(igual, agora)} detalhe={detalheDaPosicao(igual, { diaDoBanco, hoje: agora, noGrupo: true })}
          direita={<ValorERendimento valor={igual.valor} rendeu={igual.rendeu} />} aoTocar={() => abrirPosicao(igual)} />
      ))}
      {ate > 0 && ate < iguais.length ? <Botao titulo="Mostrar mais" tipo="vazado" aoTocar={() => setAte(ate + IGUAIS_POR_VEZ)} /> : null}
    </>
  );
}

function ForaDoTotal({ posicoes }: { posicoes: DoBanco[] }) {
  const [aberto, setAberto] = useState(false);
  return (
    <Cartela>
      <Linha icone="remove-circle-outline" titulo={`Fora do total: ${posicoes.length}`} detalhe={`${posicoes.length === 1 ? 'Somaria' : 'Somariam'} ${formatarReais(somar(posicoes))}`}
        aoTocar={() => setAberto(!aberto)} aberta={aberto} />
      {aberto ? posicoes.map((p) => (
        <Linha key={p.id} titulo={p.nome} detalhe={`${porQueEstaFora(p)?.curto}. ${p.banco}`} direita={<ValorDoBanco posicao={{ ...p, rendeu: null }} />} aoTocar={() => abrirPosicao(p)} />
      )) : null}
    </Cartela>
  );
}

const abrirCadastrado = (id: number) => router.push({ pathname: '/investimento/[id]', params: { id } });

function LinhaDoCadastrado({ item }: { item: Cadastrado }) {
  const { investimento: { id, nome, noBanco }, posicao } = item;
  const vemDoBanco = noBanco && !posicao.passos.at(-1)?.total;
  return (
    <Linha titulo={nome} detalhe={vemDoBanco ? 'Valor no banco. Aqui, aplicações e resgates' : detalheDoCadastrado(item)}
      direita={vemDoBanco ? <Icone nome="chevron-forward" /> : <ValorERendimento valor={posicao.valor} rendeu={posicao.rendimento} />}
      aoTocar={() => abrirCadastrado(id)} />
  );
}

/** Com vencimento, onde está fica para dentro do investimento. */
function detalheDoCadastrado({ investimento: { instituicao, vencimento }, posicao: { valor, passos, informadoEm } }: Cadastrado): string | undefined {
  if (passos.length === 0) return 'Nada aplicado ainda';
  if (valor === 0) return instituicao || undefined;
  const conhecidoEm = informadoEm ?? passos[0]!.data;
  const velho = diasEntre(conhecidoEm, hoje()) > DIAS_ATE_PEDIR_ATUALIZACAO ? `valor de ${diaCurto(conhecidoEm)}` : null;
  // O nome do banco fica como foi digitado; só a frase do app começa com maiúscula.
  if (!vencimento && instituicao) return velho ? `${instituicao}, ${velho}` : instituicao;
  return juntarDetalhes([vencimento && descreverVencimento(vencimento, hoje()), velho]);
}
