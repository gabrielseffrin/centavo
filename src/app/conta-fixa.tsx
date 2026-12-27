import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { jaLancadosQuePagam, lerContas, nomeDaOcorrencia, type JaLancado } from '@/dados/contas';
import { ehCartao, ehConta, type Categoria, type ContaGravada, type Meio, type Ocorrencia } from '@/dados/repositorio';
import { identidade, proximoVencimento, saiEm } from '@/dominio/contasFixas';
import { competenciaDoDia, diaCurto, hoje } from '@/dominio/datas';
import { erroNoDia, lerDiaDoMes } from '@/dominio/diaDoMes';
import { formatarReais } from '@/dominio/dinheiro';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { avisar, confirmar, mensagemDe } from '@/ui/avisos';
import { Botao, Campo, CampoDeValor, Cartela, Escolha, Linha, Secao, Tela, Texto } from '@/ui/basico';

export default function TelaDeContaFixa() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const carregado = useConsulta(async (r) => {
    const [{ todas, respondida }, ativos, categorias] = await Promise.all([lerContas(r), r.meios(), r.categorias()]);
    const existente = todas.find((c) => c.id === Number(id)) ?? null;
    // O cartão pode ter saído da lista depois do cadastro.
    const arquivado = existente && !ativos.some((m) => m.id === existente.meioId) ? await r.meio(existente.meioId) : null;
    return { existente, respondida, meios: [...ativos, ...(arquivado ? [arquivado] : [])].filter((m) => ehCartao(m) || ehConta(m)), categorias: categorias.filter((c) => c.tipo === 'gasto') };
  }, [id]);
  return (
    <>
      <Stack.Screen options={{ title: id ? carregado?.existente?.descricao ?? '' : 'Nova conta fixa' }} />
      {carregado ? <Formulario {...carregado} /> : null}
    </>
  );
}

function Formulario({ existente, respondida, meios, categorias }: {
  existente: ContaGravada | null; respondida: (o: Ocorrencia) => boolean; meios: Meio[]; categorias: Categoria[];
}) {
  const repo = useRepositorio();
  const agora = hoje();
  const [descricao, setDescricao] = useState(existente?.descricao ?? '');
  const [valor, setValor] = useState(existente?.valor ?? 0);
  const [textoDoDia, setTextoDoDia] = useState(existente ? String(existente.dia) : '');
  const [meioId, setMeioId] = useState(existente?.meioId ?? meios[0]?.id ?? 0);
  const [categoriaId, setCategoriaId] = useState(existente?.categoriaId ?? null);
  const [ocupado, setOcupado] = useState(false);

  const nome = descricao.trim();
  const dia = lerDiaDoMes(textoDoDia);
  const meio = meios.find((m) => m.id === meioId);
  const ciclo = meio && ehCartao(meio) ? meio.ciclo : null;
  const conta = nome !== '' && valor > 0 && dia !== null && meio
    ? { id: existente?.id ?? 0, descricao: nome, valor, dia, ciclo, criadaEm: existente?.criadaEm ?? agora, encerradaEm: null, ...identidade(nome, []) } : null;
  const falta = valor === 0 ? 'Falta o valor' : nome === '' ? 'Falta o nome' : dia === null ? `Falta o dia em que ${ciclo ? 'é cobrada' : 'vence'}` : meio ? 'Salvar' : 'Falta dizer como paga';
  const vence = conta && proximoVencimento(conta, respondida, agora);
  const pedido = [nome, valor, dia, meioId].join('|');
  const jaLancados = useConsulta(async (r) => (conta && !existente ? { pedido, achados: await jaLancadosQuePagam(r, conta, agora) } : null), [pedido, agora]);
  // Enquanto a consulta não termina, a resposta ainda é dos campos anteriores.
  const achados = jaLancados?.pedido === pedido ? jaLancados.achados.slice(0, 3) : [];

  async function salvar(pagamento: JaLancado | null = null) {
    setOcupado(true);
    try {
      const dados = { descricao: nome, valor, dia: dia!, meioId, categoriaId };
      if (existente) await repo.editarContaFixa(existente.id, dados);
      else await repo.criarContaFixa(dados, pagamento && { lancamentoId: pagamento.gasto.id, mes: pagamento.mes });
      router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  async function encerrar() {
    if (!(await confirmar(`Não paga mais ${existente!.descricao}?`, 'A previsão some. O que já foi pago continua nos lançamentos.', 'Não pago mais'))) return;
    setOcupado(true);
    try {
      await repo.encerrarContaFixa(existente!.id);
      router.back();
    } catch (e) {
      avisar('Não foi possível salvar', mensagemDe(e));
      setOcupado(false);
    }
  }

  if (meios.length === 0) {
    return (
      <Tela>
        <Texto>Adicione antes o cartão ou a conta com que você paga.</Texto>
        <Botao titulo="Adicionar" aoTocar={() => router.replace('/meio/editar')} />
      </Tela>
    );
  }

  return (
    <Tela rodape={
      <>
        {conta && vence ? (
          <Texto tipo="nota" cor="suave" style={{ textAlign: 'center' }}>
            {`Próxima em ${diaCurto(vence)}${ciclo ? `, na fatura que vence em ${diaCurto(saiEm({ conta, mes: competenciaDoDia(vence), dia: vence }, agora))}` : ''}`}
          </Texto>
        ) : null}
        <Botao titulo={falta} aoTocar={() => void salvar()} ocupado={ocupado} desativado={!conta} />
      </>
    }>
      <CampoDeValor valor={valor} aoMudar={setValor} jaAberto={!existente} />
      <Texto tipo="nota" cor="suave">{existente ? 'Vale até o próximo pagamento. Depois, o app usa o último pago.' : 'Muda todo mês? Ponha o último valor.'}</Texto>
      <Campo rotulo="Nome" value={descricao} onChangeText={setDescricao} maxLength={40} placeholder="Aluguel, internet, assinatura…" />
      <Campo rotulo={ciclo ? 'Dia em que é cobrada' : 'Dia em que vence'} value={textoDoDia} onChangeText={setTextoDoDia} erro={erroNoDia(textoDoDia)} keyboardType="number-pad" maxLength={2} placeholder="1 a 31" />
      <Secao rotulo="Pago com">
        <Escolha valor={meioId} aoEscolher={setMeioId} opcoes={meios.map((m) => ({ valor: m.id, rotulo: m.nome }))} />
      </Secao>
      {achados.length > 0 ? (
        <Secao rotulo="Já lançou o pagamento?">
          <Cartela>
            {achados.map((a) => (
              <Linha key={a.gasto.id} icone="receipt-outline" titulo={a.gasto.nome} detalhe={`${formatarReais(a.gasto.valor)} em ${diaCurto(a.gasto.dia)}. Seria ${nomeDaOcorrencia(nome, a.mes)}`}
                direita={<Botao titulo="É este" tipo="vazado" aoTocar={() => void salvar(a)} desativado={ocupado} />} />
            ))}
          </Cartela>
          <Texto tipo="nota" cor="suave">“É este” já salva a conta.</Texto>
        </Secao>
      ) : null}
      <Secao rotulo="Categoria (opcional)">
        <Escolha valor={categoriaId} aoEscolher={(c) => setCategoriaId(c === categoriaId ? null : c)} opcoes={categorias.map((c) => ({ valor: c.id, rotulo: c.nome, icone: c.icone }))} />
      </Secao>
      {existente && !existente.encerradaEm ? <Botao titulo="Não pago mais" tipo="perigo" aoTocar={() => void encerrar()} desativado={ocupado} /> : null}
    </Tela>
  );
}
