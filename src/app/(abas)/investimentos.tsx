import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { carteira, type Banco, type Cadastrado, type DoBanco } from '@/dados/panorama';
import { diaCurto, diasEntre, hoje, type Dia } from '@/dominio/datas';
import { formatarReais } from '@/dominio/dinheiro';
import { descreverVencimento } from '@/dominio/investimento';
import { juntarIguais } from '@/dominio/posicoes';
import { avisosDosInvestimentos, buscarCompras } from '@/pluggy/busca';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, mensagemDe } from '@/ui/avisos';
import { Botao, Cartela, Dinheiro, Icone, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { PAUSA_MS } from '@/ui/Dono';
import {
  detalheDaPosicao, fraseDaCarteira, frasesDeRendimento, iconeDaPosicao, ICONE_DO_INVESTIMENTO, porQueEstaFora, tituloNoGrupo,
} from '@/ui/investimentos';
import { espaco } from '@/ui/tema';

const DIAS_ATE_PEDIR_ATUALIZACAO = 30;
/** Quantas aplicações iguais aparecem de cada vez. */
const IGUAIS_POR_VEZ = 30;

const abrirPosicao = ({ id }: DoBanco) => router.navigate({ pathname: '/investimento/posicao', params: { id } });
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
    <Tela topo rodape={<Botao titulo="Novo investimento" aoTocar={() => router.push('/investimento/editar')} />}>
      <Texto tipo="titulo">Investimentos</Texto>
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
        <Texto tipo="nota" cor="suave">
          O que vem do banco só é mostrado aqui. Para uma aplicação sair da sobra do salário, cadastre em Novo investimento.
        </Texto>
      ) : null}
      {cadastrados.length > 0 ? <Secao titulo={doBanco ? 'Cadastrados por você' : undefined}><Cadastrados itens={cadastrados} /></Secao> : null}
      {fora.length > 0 ? <ForaDoTotal posicoes={fora} /> : null}
      {resgatados.length > 0 ? <Secao titulo="Já resgatados"><Cadastrados itens={resgatados} /></Secao> : null}
    </Tela>
  );
}

function Vazio({ temBanco, bancoLido, buscando, falha, temAviso, aoTentar }: {
  temBanco: boolean; bancoLido: boolean; buscando: boolean; falha: string | null; temAviso: boolean; aoTentar: () => void;
}) {
  if (temBanco && buscando) return <Texto cor="suave" accessibilityLiveRegion="polite">Buscando no banco…</Texto>;
  if (temBanco && falha) {
    return (
      <Cartela style={{ paddingVertical: espaco.m }}>
        <Texto>{falha}</Texto>
        <Botao titulo="Tentar de novo" tipo="vazado" aoTocar={aoTentar} />
      </Cartela>
    );
  }
  // O aviso já diz o que fazer.
  if (temBanco && temAviso) return null;
  // A busca pode ter sido feita por outra tela, logo depois de adicionar o banco.
  if (temBanco && !bancoLido) return <Texto cor="suave">O banco ainda não mandou os investimentos. Pode levar alguns minutos.</Texto>;
  return (
    <Cartela style={{ paddingVertical: espaco.m }}>
      <Texto>
        {temBanco
          ? 'O banco não mandou nenhum investimento. O dinheiro que a conta aplica sozinha não aparece aqui, e uma aplicação nova pode levar alguns dias. O que faltar, cadastre à mão.'
          : 'Cadastre seus cofrinhos e CDBs para ver quanto você tem guardado e quanto já rendeu. O que você aplica sai da sobra do salário, sem contar como gasto.'}
      </Texto>
      {temBanco ? null : <Botao titulo="Trazer do banco" tipo="vazado" aoTocar={() => router.navigate('/pluggy')} />}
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
    <Secao titulo="Confira antes">
      <Texto tipo="nota" cor="suave">
        O que você cadastrou à mão pode ser o mesmo dinheiro que o banco mostra abaixo, e fica fora do total até você responder. Se você
        acabou de aplicar lá, é o mesmo: uma aplicação nova leva alguns dias para aparecer. O que você registrou continua valendo na sobra do salário.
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

function DoMesmoBanco({ banco: { nome, total, de, posicoes } }: { banco: Banco }) {
  const agora = hoje();
  return (
    <Secao titulo={nome} acao={<Texto tipo="nota" cor="suave">{`${formatarReais(total)} em ${diaCurto(de)}`}</Texto>}>
      <Cartela>
        {juntarIguais(posicoes).map((iguais) => {
          const [p] = iguais as [DoBanco];
          return iguais.length > 1 ? <Iguais key={p.id} iguais={iguais} diaDoBanco={de} agora={agora} /> : (
            <Linha key={p.id} icone={iconeDaPosicao(p)} titulo={p.nome} detalhe={detalheDaPosicao(p, { diaDoBanco: de, hoje: agora })}
              direita={<Valor posicao={p} />} aoTocar={() => abrirPosicao(p)} />
          );
        })}
      </Cartela>
    </Secao>
  );
}

/** Sem valor em reais, zero pareceria uma aplicação que acabou. */
const Valor = ({ posicao: { valor } }: { posicao: DoBanco }) => (valor > 0 ? <Dinheiro tipo="forte" valor={valor} /> : <Icone nome="chevron-forward" />);

function Iguais({ iguais, diaDoBanco, agora }: { iguais: DoBanco[]; diaDoBanco: Dia; agora: Dia }) {
  const [ate, setAte] = useState(0);
  const [p] = iguais as [DoBanco];
  return (
    <>
      <Linha icone={iconeDaPosicao(p)} titulo={p.nome} detalhe={`${iguais.length} aplicações`} aoTocar={() => setAte(ate > 0 ? 0 : IGUAIS_POR_VEZ)}
        direita={<><Dinheiro tipo="forte" valor={somar(iguais)} /><Icone nome={ate > 0 ? 'chevron-up' : 'chevron-down'} /></>} />
      {iguais.slice(0, ate).map((igual) => (
        <Linha key={igual.id} titulo={tituloNoGrupo(igual, agora)} detalhe={detalheDaPosicao(igual, { diaDoBanco, hoje: agora, noGrupo: true })}
          direita={<Dinheiro valor={igual.valor} />} aoTocar={() => abrirPosicao(igual)} />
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
        aoTocar={() => setAberto(!aberto)} direita={<Icone nome={aberto ? 'chevron-up' : 'chevron-down'} />} />
      {aberto ? posicoes.map((p) => (
        <Linha key={p.id} titulo={p.nome} detalhe={`${porQueEstaFora(p)?.curto}. ${p.banco}`} direita={<Valor posicao={p} />} aoTocar={() => abrirPosicao(p)} />
      )) : null}
    </Cartela>
  );
}

const abrirCadastrado = (id: number) => router.push({ pathname: '/investimento/[id]', params: { id } });

function Cadastrados({ itens }: { itens: Cadastrado[] }) {
  return (
    <Cartela>
      {itens.map((item) => {
        const { investimento: { id, tipo, nome, noBanco }, posicao } = item;
        const vemDoBanco = noBanco && !posicao.passos.at(-1)?.total;
        return (
          <Linha key={id} icone={ICONE_DO_INVESTIMENTO[tipo]} titulo={nome}
            detalhe={vemDoBanco ? 'O valor vem do banco. Aqui ficam suas aplicações e resgates' : detalheDoCadastrado(item)}
            direita={vemDoBanco ? <Icone nome="chevron-forward" /> : <Dinheiro tipo="forte" valor={posicao.valor} />}
            aoTocar={() => abrirCadastrado(id)} />
        );
      })}
    </Cartela>
  );
}

function detalheDoCadastrado({ investimento: { instituicao, vencimento }, posicao: { valor, passos, rendimento, informadoEm } }: Cadastrado): string {
  if (passos.length === 0) return 'Nada aplicado ainda';
  const partes = [instituicao, frasesDeRendimento(rendimento).curta];
  if (valor > 0) {
    const conhecidoEm = informadoEm ?? passos[0]!.data;
    if (diasEntre(conhecidoEm, hoje()) > DIAS_ATE_PEDIR_ATUALIZACAO) partes.push(`valor de ${diaCurto(conhecidoEm)}`);
    // Por último, porque é o que pode ser cortado: o Resumo avisa quando estiver perto.
    if (vencimento) partes.push(descreverVencimento(vencimento, hoje()).toLowerCase());
  }
  return partes.filter(Boolean).join(', ');
}
