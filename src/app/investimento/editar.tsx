import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { carteira } from '@/dados/panorama';
import { rascunhoDeInvestimento, type CadastroDeInvestimento } from '@/dados/rascunho';
import type { Investimento } from '@/dados/repositorio';
import { diaCompleto, hoje } from '@/dominio/datas';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, Campo, CampoDeReais, Cartela, Escolha, Interruptor, Linha, Secao, Tela, Texto } from '@/ui/basico';
import { escolherDia } from '@/ui/escolherDia';
import { ICONE_DO_INVESTIMENTO } from '@/ui/investimentos';

const EM_BRANCO: CadastroDeInvestimento = { tipo: 'cofrinho', nome: '', instituicao: '', vencimento: null, temHoje: 0, aplicou: 0 };

export default function EditarInvestimento() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const carregado = useConsulta(async (r) => {
    const [existente, { bancos }] = await Promise.all([id ? r.investimento(Number(id)) : null, carteira(r)]);
    return { existente, bancoMostraAlgo: bancos.some((b) => b.total > 0) };
  }, [id]);
  return (
    <>
      <Stack.Screen options={{ title: id ? 'Editar investimento' : 'Novo investimento' }} />
      {carregado ? <Formulario {...carregado} /> : null}
    </>
  );
}

function Formulario({ existente, bancoMostraAlgo }: { existente: Investimento | null; bancoMostraAlgo: boolean }) {
  const repo = useRepositorio();
  const [retomado, setRetomado] = useState(() => !existente && rascunhoDeInvestimento.ler() !== null);
  const [cadastro, setCadastro] = useState<CadastroDeInvestimento>(() =>
    existente ? { ...EM_BRANCO, ...existente } : rascunhoDeInvestimento.ler() ?? EM_BRANCO);
  const [noBanco, setNoBanco] = useState(existente?.noBanco ?? false);
  const [ocupado, setOcupado] = useState(false);
  const novo = existente === null;
  useEffect(() => { if (novo) rascunhoDeInvestimento.guardar(cadastro); }, [novo, cadastro]);

  const mudar = (parte: Partial<CadastroDeInvestimento>) => setCadastro((c) => ({ ...c, ...parte }));
  const { tipo, nome, instituicao, vencimento, temHoje, aplicou } = cadastro;

  async function salvar() {
    setOcupado(true);
    try {
      const dados = { nome: nome.trim(), instituicao: instituicao.trim(), tipo, vencimento: tipo === 'cdb' ? vencimento : null };
      if (existente) {
        await repo.editarInvestimento(existente.id, dados);
        // Sem mexer no interruptor, a pergunta da aba continua sem resposta.
        if (noBanco !== (existente.noBanco ?? false)) await repo.dizerSeEstaNoBanco(existente.id, noBanco);
        router.back();
      } else {
        const id = await repo.criarInvestimento(dados, temHoje > 0 ? { valor: temHoje, aplicado: aplicou || null } : null);
        rascunhoDeInvestimento.descartar();
        router.replace({ pathname: '/investimento/[id]', params: { id } });
      }
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  async function remover() {
    const aviso = 'O histórico some, e o Resumo deixa de contar o que você aplicou e resgatou aqui. Se você só resgatou o dinheiro, registre o resgate em vez de apagar.';
    if (!(await confirmar(`Apagar ${existente!.nome}?`, aviso, 'Apagar'))) return;
    await repo.removerInvestimento(existente!.id);
    router.dismissTo('/investimentos');
  }

  return (
    <Tela rodape={<Botao titulo="Salvar" aoTocar={salvar} ocupado={ocupado} desativado={nome.trim() === ''} />}>
      {retomado ? (
        <Cartela>
          <Linha icone="create-outline" titulo="Continuando de onde você parou" />
          <Botao titulo="Começar de novo" tipo="vazado" aoTocar={() => { setCadastro(EM_BRANCO); setRetomado(false); }} />
        </Cartela>
      ) : null}
      <Escolha valor={tipo} aoEscolher={(t) => mudar({ tipo: t })} opcoes={[
        { valor: 'cofrinho', rotulo: 'Cofrinho', icone: ICONE_DO_INVESTIMENTO.cofrinho },
        { valor: 'cdb', rotulo: 'CDB', icone: ICONE_DO_INVESTIMENTO.cdb },
      ]} />
      <Campo rotulo="Nome" value={nome} onChangeText={(n) => mudar({ nome: n })} maxLength={40}
        placeholder={tipo === 'cofrinho' ? 'Reserva, viagem…' : 'CDB 110% do CDI'} />
      <Campo rotulo="Onde está" value={instituicao} onChangeText={(i) => mudar({ instituicao: i })} maxLength={40}
        placeholder={tipo === 'cofrinho' ? 'Mercado Pago' : 'Itaú'} />
      {tipo === 'cdb' ? (
        <Cartela>
          <Linha icone="calendar-outline" titulo={vencimento ? `Vence em ${diaCompleto(vencimento)}` : 'Data de vencimento'}
            detalhe={vencimento ? 'O Resumo avisa uma semana antes' : 'Toque para escolher, se tiver'}
            aoTocar={() => escolherDia(vencimento ?? hoje(), (dia) => mudar({ vencimento: dia }))} />
          {vencimento ? <Botao titulo="Tirar vencimento" tipo="vazado" aoTocar={() => mudar({ vencimento: null })} /> : null}
        </Cartela>
      ) : null}
      {existente && (bancoMostraAlgo || existente.noBanco) ? (
        <Cartela>
          <Linha titulo="O banco já mostra este dinheiro" detalhe="Só o valor do banco entra no total"
            direita={<Interruptor rotulo="O banco já mostra este dinheiro" ligado={noBanco} aoMudar={setNoBanco} />} />
        </Cartela>
      ) : null}
      {existente ? <Botao titulo="Apagar investimento" tipo="perigo" aoTocar={remover} /> : (
        <Secao titulo="Já tem dinheiro lá?">
          <CampoDeReais rotulo="Quanto tem hoje" valor={temHoje} aoMudar={(v) => mudar({ temHoje: v })} />
          {temHoje > 0 ? <CampoDeReais rotulo="Quanto disso saiu do seu bolso, se souber" valor={aplicou} aoMudar={(v) => mudar({ aplicou: v })} /> : null}
          <Texto tipo="nota" cor="suave">
            O que já estava lá não mexe no Resumo. Se uma parte saiu do salário deste mês, não some essa parte aqui: salve e registre em Aplicar, com a data de hoje.
          </Texto>
          {tipo === 'cdb' ? <Texto tipo="nota" cor="suave">Se o banco mostrar bruto e líquido, use o líquido.</Texto> : null}
        </Secao>
      )}
    </Tela>
  );
}
