import Ionicons from '@expo/vector-icons/Ionicons';
import { HeaderHeightContext, NavigationContext } from 'expo-router/react-navigation';
import { use, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator, BackHandler, FlatList, Keyboard, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
  type HostInstance, type LayoutChangeEvent, type ScrollViewInstance, type StyleProp, type TextInputProps, type TextProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatarReais, type Centavos } from '@/dominio/dinheiro';
import { TAMANHO_MINIMO_DA_SENHA } from '@/dominio/senha';
import { ControleDoTeclado, TecladoDeValor, useCampoDeDinheiro, type CampoAtivo } from './TecladoDeValor';
import { espaco, fontes, raio, useCores, type Cores } from './tema';

export type NomeDeIcone = ComponentProps<typeof Ionicons>['name'];

const TAMANHOS = {
  destaque: { fontSize: 40, lineHeight: 46, fontFamily: fontes.forte, letterSpacing: -1 },
  titulo: { fontSize: 20, lineHeight: 26, fontFamily: fontes.forte },
  corpo: { fontSize: 16, lineHeight: 22, fontFamily: fontes.normal },
  forte: { fontSize: 16, lineHeight: 22, fontFamily: fontes.media },
  nota: { fontSize: 14, lineHeight: 19, fontFamily: fontes.normal },
  /** O nome de um campo ou de um grupo de um formulário. */
  rotulo: { fontSize: 14, lineHeight: 19, fontFamily: fontes.media },
} as const;

type PropsDeTexto = TextProps & { tipo?: keyof typeof TAMANHOS; cor?: keyof Cores };

export function Texto({ tipo = 'corpo', cor = 'tinta', style, ...resto }: PropsDeTexto) {
  const cores = useCores();
  return <Text {...resto} style={[TAMANHOS[tipo], { color: cores[cor] }, style]} />;
}

export function Dinheiro({ valor, style, ...resto }: PropsDeTexto & { valor: Centavos }) {
  return <Texto {...resto} style={[{ fontVariant: ['tabular-nums'] }, style]}>{formatarReais(valor)}</Texto>;
}

export function Icone({ nome, cor = 'suave', tamanho = 22 }: { nome: string; cor?: keyof Cores; tamanho?: number }) {
  const cores = useCores();
  return <Ionicons aria-hidden importantForAccessibility="no" name={nome as NomeDeIcone} size={tamanho} color={cores[cor]} />;
}

/** `topo` só nas telas sem cabeçalho de navegação; nas abas, a barra já cuida da margem de baixo. */
export function Tela({ children, topo = false, rodape }: { children: ReactNode; topo?: boolean; rodape?: ReactNode }) {
  const cores = useCores();
  const margens = useSafeAreaInsets();
  // O teclado é medido a partir do topo da janela, e a tela começa abaixo do cabeçalho.
  const alturaDoCabecalho = use(HeaderHeightContext) ?? 0;

  // As telas cobertas continuam montadas: se também abrissem espaço para o teclado do sistema,
  // reapareceriam com um vão ao voltar. Fora da navegação (senha) só existe uma tela.
  const navegacao = use(NavigationContext);
  const [comTeclado, setComTeclado] = useState(false);
  const [ativo, ativar] = useState<CampoAtivo | null>(null);
  useEffect(() => {
    const escutas = [
      Keyboard.addListener('keyboardDidShow', () => {
        setComTeclado(navegacao?.isFocused() ?? true);
        ativar(null);
      }),
      Keyboard.addListener('keyboardDidHide', () => setComTeclado(false)),
    ];
    return () => escutas.forEach((escuta) => escuta.remove());
  }, [navegacao]);
  // Como no teclado do sistema, o primeiro Voltar só o recolhe.
  useEffect(() => {
    if (!ativo) return;
    const escuta = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!(navegacao?.isFocused() ?? true)) return false;
      ativar(null);
      return true;
    });
    return () => escuta.remove();
  }, [ativo, navegacao]);
  const controle = useMemo(() => ({ ativo, ativar }), [ativo]);

  const rolagem = useRef<ScrollViewInstance>(null);
  const conteudo = useRef<HostInstance>(null);
  /** O teclado de valor encolhe a área de rolagem e pode cobrir o campo que o abriu. */
  function mostrarCampo({ nativeEvent }: LayoutChangeEvent) {
    const visivel = nativeEvent.layout.height;
    if (!ativo || !conteudo.current) return;
    ativo.visao.current?.measureLayout(conteudo.current, (_x, y, _largura, altura) => {
      const fim = y + altura + espaco.m;
      if (fim > visivel) rolagem.current?.scrollTo({ y: fim - visivel, animated: true });
    });
  }

  return (
    <ControleDoTeclado value={controle}>
      <KeyboardAvoidingView behavior="padding" enabled={comTeclado && !ativo} keyboardVerticalOffset={alturaDoCabecalho}
        style={{ flex: 1, backgroundColor: cores.fundo }}>
        <ScrollView ref={rolagem} keyboardShouldPersistTaps="handled" onLayout={mostrarCampo} onScrollBeginDrag={() => ativar(null)}>
          <View ref={conteudo} style={{
            padding: espaco.m,
            paddingTop: espaco.m + (topo ? margens.top : 0),
            paddingBottom: rodape ? espaco.m : espaco.xg + margens.bottom,
            gap: espaco.g,
          }}>
            {children}
          </View>
        </ScrollView>
        {rodape ? (
          <View style={{ padding: espaco.m, paddingBottom: espaco.m + (topo || ativo ? 0 : margens.bottom), gap: espaco.p }}>{rodape}</View>
        ) : null}
        {ativo ? <TecladoDeValor aoTeclar={ativo.aoTeclar} margem={margens.bottom} /> : null}
      </KeyboardAvoidingView>
    </ControleDoTeclado>
  );
}

/** `junto` é a continuação do bloco de cima. `colado` é outro pedaço da mesma cartela. */
export type Bloco = { chave: string; junto?: boolean | 'colado'; montar: () => ReactNode };

/**
 * A Tela para o que pode ter centenas de linhas: monta só os blocos perto da vista, e o app continua respondendo aos toques.
 * Não serve para campos: o bloco que sai de perto da vista perde o que guardava.
 */
export function TelaDeBlocos({ antes, blocos, depois, rodape }: { antes: ReactNode; blocos: Bloco[]; depois: ReactNode; rodape?: ReactNode }) {
  const cores = useCores();
  const margens = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, backgroundColor: cores.fundo }}>
      <FlatList data={blocos} keyExtractor={(b) => b.chave} initialNumToRender={6} maxToRenderPerBatch={4} windowSize={7}
        contentContainerStyle={{ padding: espaco.m, paddingBottom: rodape ? espaco.m : espaco.xg + margens.bottom }}
        ListHeaderComponent={<View style={{ gap: espaco.g }}>{antes}</View>}
        renderItem={({ item }) => <View style={{ paddingTop: item.junto === 'colado' ? 0 : item.junto ? espaco.p : espaco.g }}>{item.montar()}</View>}
        ListFooterComponent={<View style={{ gap: espaco.g, paddingTop: espaco.g }}>{depois}</View>} />
      {rodape ? <View style={{ padding: espaco.m, paddingBottom: espaco.m + margens.bottom }}>{rodape}</View> : null}
    </View>
  );
}

/** `titulo` separa os blocos de uma lista. Em um formulário, `rotulo` tem o tamanho do nome dos campos. */
export function Secao({ titulo, rotulo, acao, children }: { titulo?: string; rotulo?: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: espaco.p }}>
      {rotulo ? <Texto tipo="rotulo" cor="suave">{rotulo}</Texto> : null}
      {titulo ? (
        <View style={estilos.linhaEntre}>
          <Texto tipo="forte" cor="suave" style={{ flexShrink: 1 }}>{titulo}</Texto>
          {acao}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** `emenda`: a cartela é só um pedaço de outra, e continua para cima ou para baixo. */
export function Cartela({ children, style, emenda }: { children: ReactNode; style?: StyleProp<ViewStyle>; emenda?: { acima: boolean; abaixo: boolean } }) {
  const cores = useCores();
  return <View style={[estilos.cartela, { backgroundColor: cores.superficie }, emenda?.acima && estilos.emendaAcima, emenda?.abaixo && estilos.emendaAbaixo, style]}>{children}</View>;
}

type PropsDeBotao = {
  titulo: string; aoTocar: () => void;
  /** `claro`: uma ação à vista, ao lado de outra mais usada. */
  tipo?: 'cheio' | 'claro' | 'vazado' | 'perigo';
  ocupado?: boolean; desativado?: boolean;
  /** Ao lado de uma linha, sem deixá-la mais alta. */
  justo?: boolean;
  /** Sem a cor de destaque, para não disputar com as respostas. */
  discreto?: boolean;
};

export function Botao({ titulo, aoTocar, tipo = 'cheio', ocupado = false, desativado = false, justo = false, discreto = false }: PropsDeBotao) {
  const cores = useCores();
  const cor = discreto || (tipo === 'cheio' && desativado) ? cores.suave : tipo === 'cheio' ? cores.sobreAcento : tipo === 'perigo' ? cores.alerta : cores.acento;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: desativado || ocupado, busy: ocupado }}
      disabled={desativado || ocupado}
      onPress={aoTocar}
      style={({ pressed }) => [
        estilos.botao, justo && estilos.botaoJusto,
        // Desativado, o cheio continua legível: é nele que se lê o que falta preencher.
        tipo === 'cheio' && { backgroundColor: desativado ? cores.linha : cores.acento },
        tipo === 'claro' && { backgroundColor: cores.acentoFraco },
        { opacity: desativado && tipo !== 'cheio' ? 0.45 : pressed ? 0.75 : 1 },
      ]}>
      {ocupado ? <ActivityIndicator color={cor} /> : <Text numberOfLines={2} style={[TAMANHOS.forte, { color: cor, textAlign: 'center' }]}>{titulo}</Text>}
    </Pressable>
  );
}

/** `cheio`: do tamanho de um `Botao`, para ficar ao lado dele. */
export function BotaoDeIcone({ nome, rotulo, aoTocar, desativado = false, cheio = false }: {
  nome: string; rotulo: string; aoTocar: () => void; desativado?: boolean; cheio?: boolean;
}) {
  const cores = useCores();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={rotulo} accessibilityState={{ disabled: desativado }}
      hitSlop={4} onPress={aoTocar} disabled={desativado}
      style={({ pressed }) => [
        estilos.botaoDeIcone, cheio && { ...estilos.iconeCheio, backgroundColor: cores.acentoFraco }, { opacity: desativado ? 0.3 : pressed ? 0.5 : 1 },
      ]}>
      <Icone nome={nome} cor={cheio ? 'acento' : 'tinta'} />
    </Pressable>
  );
}

/** `semRotulo`: o texto dentro do campo já basta, e o leitor de tela continua dizendo o nome. */
export function Campo({ rotulo, erro, semRotulo = false, direita, ...resto }: TextInputProps & {
  rotulo: string; erro?: string | null; semRotulo?: boolean;
  /** Um botão dentro do campo, no fim dele. */
  direita?: ReactNode;
}) {
  const cores = useCores();
  return (
    <View style={{ gap: 6 }}>
      {semRotulo ? null : <Texto tipo="rotulo" cor="suave">{rotulo}</Texto>}
      <View style={{ justifyContent: 'center' }}>
        <TextInput
          accessibilityLabel={rotulo}
          placeholderTextColor={cores.suave}
          {...resto}
          style={[
            TAMANHOS.corpo, estilos.campo, direita ? { paddingRight: 50 } : null,
            { color: cores.tinta, backgroundColor: cores.superficie, borderColor: erro ? cores.alerta : cores.borda },
          ]}
        />
        {direita ? <View style={{ position: 'absolute', right: 3 }}>{direita}</View> : null}
      </View>
      {erro ? <Texto tipo="nota" cor="alerta" accessibilityLiveRegion="polite">{erro}</Texto> : null}
    </View>
  );
}

type PropsDeDinheiro = { valor: Centavos; aoMudar: (valor: Centavos) => void };

/** O valor em destaque da tela. `jaAberto` mostra o teclado junto com a tela. */
export function CampoDeValor({ valor, aoMudar, jaAberto }: PropsDeDinheiro & { jaAberto?: boolean }) {
  const { visao, ativo, abrir } = useCampoDeDinheiro(valor, aoMudar, jaAberto);
  return (
    <Pressable ref={visao} {...acessoAoValor('Valor', valor, ativo)} onPress={abrir} style={estilos.campoDeValor}>
      <Texto adjustsFontSizeToFit numberOfLines={1} cor={valor === 0 ? 'suave' : 'tinta'} style={estilos.valorGrande}>{formatarReais(valor)}</Texto>
      <Cursor visivel={ativo} altura={42} />
    </Pressable>
  );
}

/** Valor em um campo comum, para quando ele não é o assunto principal da tela. */
export function CampoDeReais({ rotulo, valor, aoMudar }: PropsDeDinheiro & { rotulo: string }) {
  const cores = useCores();
  const { visao, ativo, abrir } = useCampoDeDinheiro(valor, aoMudar);
  return (
    <View style={{ gap: 6 }}>
      <Texto tipo="rotulo" cor="suave">{rotulo}</Texto>
      <Pressable ref={visao} {...acessoAoValor(rotulo, valor, ativo)} onPress={abrir}
        style={[estilos.campo, estilos.campoDeReais, { backgroundColor: cores.superficie, borderColor: ativo ? cores.acento : cores.borda }]}>
        <Texto cor={valor === 0 ? 'suave' : 'tinta'}>{formatarReais(valor)}</Texto>
        <Cursor visivel={ativo} altura={20} />
      </Pressable>
    </View>
  );
}

const acessoAoValor = (rotulo: string, valor: Centavos, ativo: boolean) => ({
  accessibilityRole: 'button', accessibilityLabel: rotulo, accessibilityValue: { text: formatarReais(valor) },
  accessibilityHint: 'Abre o teclado de números', accessibilityState: { expanded: ativo },
} as const);

const Cursor = ({ visivel, altura }: { visivel: boolean; altura: number }) => (
  <View style={{ width: 2, height: altura, marginLeft: 3, borderRadius: 1, backgroundColor: useCores().acento, opacity: visivel ? 1 : 0 }} />
);

export const CampoDeSenha = (props: ComponentProps<typeof Campo>) => (
  <Campo secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="off" importantForAutofill="no" {...props} />
);

/** Onde se cria uma senha: diz a regra antes do erro, e deixa ver o que foi digitado. Para entrar, não: o app se abre na rua. */
export function CampoDeSenhaNova(props: ComponentProps<typeof Campo>) {
  const [aVista, setAVista] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <CampoDeSenha placeholder={`${TAMANHO_MINIMO_DA_SENHA} caracteres ou mais`} {...props}
        direita={<BotaoDeIcone nome={aVista ? 'eye-off-outline' : 'eye-outline'} rotulo={aVista ? 'Esconder a senha' : 'Mostrar a senha'} aoTocar={() => setAVista(!aVista)} />} />
      {/* Embaixo, e não no campo: sem a marca de senha, o teclado poderia aprender o que se digita e sugerir depois em outro app. */}
      {aVista && props.value ? <Texto accessibilityLabel={`Senha digitada: ${props.value}`}>{props.value}</Texto> : null}
    </View>
  );
}

type Opcao<T> = { valor: T; rotulo: string; icone?: string };

const PAUSA_AO_ABRIR_MS = 400;

/** Escolha única em pílulas que quebram de linha. `aoAbrir` põe no fim a que mostra as outras. */
export function Escolha<T extends string | number>({ opcoes, valor, aoEscolher, aoAbrir }: {
  opcoes: Opcao<T>[]; valor: T | null; aoEscolher: (valor: T) => void; aoAbrir?: () => void;
}) {
  const cores = useCores();
  // Ao abrir, outra opção cai no lugar da que foi tocada, e um toque duplo a escolheria.
  const abriuEm = useRef(0);
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: espaco.p }}>
      {opcoes.map((o) => {
        const ativa = o.valor === valor;
        return (
          <Pressable key={o.valor} accessibilityRole="radio" accessibilityState={{ checked: ativa }} hitSlop={{ top: 4, bottom: 4 }}
            onPress={() => { if (Date.now() - abriuEm.current > PAUSA_AO_ABRIR_MS) aoEscolher(o.valor); }}
            style={[estilos.pilula, {
              backgroundColor: ativa ? cores.acentoFraco : cores.superficie,
              borderColor: ativa ? cores.acento : cores.linha,
            }]}>
            {o.icone ? <Icone nome={o.icone} cor={ativa ? 'acento' : 'suave'} tamanho={18} /> : null}
            <Texto tipo="nota" cor={ativa ? 'acento' : 'tinta'}>{o.rotulo}</Texto>
          </Pressable>
        );
      })}
      {aoAbrir ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Mais opções" onPress={() => { abriuEm.current = Date.now(); aoAbrir(); }}
          style={({ pressed }) => [estilos.pilula, { backgroundColor: cores.superficie, borderColor: cores.linha, opacity: pressed ? 0.6 : 1 }]}>
          <Texto tipo="nota">Mais</Texto>
          <Icone nome="chevron-down" tamanho={18} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** `aberta`, na linha que mostra ou esconde o resto ali mesmo: põe a seta e conta o estado ao leitor de tela. */
export function Linha({ icone, titulo, linhasDoTitulo = 2, detalhe, alerta = false, direita, aberta, aoTocar }: {
  icone?: string; titulo: string; linhasDoTitulo?: number; detalhe?: ReactNode; alerta?: boolean; direita?: ReactNode; aberta?: boolean; aoTocar?: () => void;
}) {
  const conteudo = (
    <>
      {icone ? <Icone nome={icone} /> : null}
      <View style={{ flex: 1 }}>
        <Texto tipo="forte" numberOfLines={linhasDoTitulo}>{titulo}</Texto>
        {detalhe ? <Texto tipo="nota" cor={alerta ? 'alerta' : 'suave'}>{detalhe}</Texto> : null}
      </View>
      {direita}
      {aberta === undefined ? null : <Icone nome={aberta ? 'chevron-up' : 'chevron-down'} />}
    </>
  );
  // Um Pressable, mesmo desativado, esconderia do leitor de tela os botões que estão em `direita`.
  if (!aoTocar) return <View style={estilos.linha}>{conteudo}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberta }} onPress={aoTocar}
      style={({ pressed }) => [estilos.linha, { opacity: pressed ? 0.6 : 1 }]}>
      {conteudo}
    </Pressable>
  );
}

/** Um total que se abre ali mesmo. Com letra grande, o valor desce em vez de partir o título no meio da palavra. */
export function LinhaQueAbre({ titulo, valor, detalhe, alerta = false, aberta, aoTocar }: {
  titulo: string; valor: Centavos; detalhe?: string; alerta?: boolean; aberta: boolean; aoTocar?: () => void;
}) {
  const conteudo = (
    <View style={{ flex: 1 }}>
      <View style={estilos.tituloEValor}>
        <Texto tipo="forte">{titulo}</Texto>
        <Dinheiro tipo="forte" valor={valor} />
      </View>
      {detalhe ? <Texto tipo="nota" cor={alerta ? 'alerta' : 'suave'}>{detalhe}</Texto> : null}
    </View>
  );
  if (!aoTocar) return <View style={estilos.linha}>{conteudo}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: aberta }} onPress={aoTocar}
      style={({ pressed }) => [estilos.linha, { opacity: pressed ? 0.6 : 1 }]}>
      {conteudo}
      <Icone nome={aberta ? 'chevron-up' : 'chevron-down'} />
    </Pressable>
  );
}

export function Interruptor({ rotulo, ligado, aoMudar }: { rotulo: string; ligado: boolean; aoMudar: (ligado: boolean) => void }) {
  const cores = useCores();
  return (
    <Switch accessibilityLabel={rotulo} value={ligado} onValueChange={aoMudar}
      trackColor={{ true: cores.acento, false: cores.linha }} thumbColor={ligado ? cores.sobreAcento : cores.suave} />
  );
}

/** A última linha de uma cartela, para pôr mais um na lista. */
export function LinhaDeAdicionar({ titulo, aoTocar }: { titulo: string; aoTocar: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={aoTocar} style={({ pressed }) => [estilos.linha, { opacity: pressed ? 0.6 : 1 }]}>
      <Icone nome="add" cor="acento" />
      <Texto tipo="forte" cor="acento" style={{ flex: 1 }}>{titulo}</Texto>
    </Pressable>
  );
}

/** Tocar em qualquer ponto da linha liga e desliga. A chave só mostra como está. */
export function LinhaDeLigar({ icone, titulo, detalhe, ligado, aoMudar }: {
  icone?: string; titulo: string; detalhe?: string; ligado: boolean; aoMudar: (ligado: boolean) => void;
}) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: ligado }} onPress={() => aoMudar(!ligado)}
      style={({ pressed }) => [estilos.linha, { opacity: pressed ? 0.6 : 1 }]}>
      {icone ? <Icone nome={icone} /> : null}
      <View style={{ flex: 1 }}>
        <Texto tipo="forte">{titulo}</Texto>
        {detalhe ? <Texto tipo="nota" cor="suave">{detalhe}</Texto> : null}
      </View>
      {/* Sem isto, o leitor de tela anunciaria a mesma escolha duas vezes. */}
      <View aria-hidden importantForAccessibility="no-hide-descendants" style={{ pointerEvents: 'none' }}>
        <Interruptor rotulo={titulo} ligado={ligado} aoMudar={aoMudar} />
      </View>
    </Pressable>
  );
}

/** Uma linha de uma cartela de valores. */
export function Total({ rotulo, valor, cor = 'tinta' }: { rotulo: string; valor: Centavos; cor?: 'tinta' | 'positivo' }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: espaco.m, paddingVertical: 10 }}>
      <Texto style={{ flex: 1 }}>{rotulo}</Texto>
      <Dinheiro valor={valor} cor={cor} />
    </View>
  );
}

export function SeletorDeMes({ titulo, detalhe, aoVoltar, aoAvancar }: {
  titulo: string; detalhe?: string; aoVoltar: () => void; aoAvancar: () => void;
}) {
  return (
    <View style={estilos.linhaEntre}>
      <BotaoDeIcone nome="chevron-back" rotulo="Mês anterior" aoTocar={aoVoltar} />
      {/* Encolhe: com a letra no máximo, o título empurraria a seta para fora da tela. */}
      <View accessibilityLiveRegion="polite" style={{ flex: 1, alignItems: 'center' }}>
        <Texto tipo="titulo" style={{ textAlign: 'center' }}>{titulo}</Texto>
        {detalhe ? <Texto tipo="nota" cor="suave" style={{ textAlign: 'center' }}>{detalhe}</Texto> : null}
      </View>
      <BotaoDeIcone nome="chevron-forward" rotulo="Próximo mês" aoTocar={aoAvancar} />
    </View>
  );
}

/** A cor de destaque é a do que se toca: a barra só mostra, e fica neutra. */
export function Barra({ fracao, cor = 'suave' }: { fracao: number; cor?: keyof Cores }) {
  const cores = useCores();
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: cores.linha, overflow: 'hidden' }}>
      <View style={{ height: 6, borderRadius: 3, width: `${Math.max(0, Math.min(1, fracao)) * 100}%`, backgroundColor: cores[cor] }} />
    </View>
  );
}

const estilos = StyleSheet.create({
  linhaEntre: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cartela: { borderRadius: raio, paddingHorizontal: espaco.m, paddingVertical: espaco.p },
  emendaAcima: { borderTopLeftRadius: 0, borderTopRightRadius: 0, paddingTop: 0 },
  emendaAbaixo: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0, paddingBottom: 0 },
  botao: { minHeight: 52, borderRadius: raio, alignItems: 'center', justifyContent: 'center', paddingHorizontal: espaco.m },
  botaoJusto: { minHeight: 48, minWidth: 48, paddingHorizontal: espaco.p, marginRight: -espaco.p },
  botaoDeIcone: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  iconeCheio: { width: 60, height: 52, borderRadius: raio },
  campo: { minHeight: 50, borderRadius: raio, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  campoDeReais: { flexDirection: 'row', alignItems: 'center' },
  campoDeValor: { minHeight: 68, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  valorGrande: { flexShrink: 1, fontSize: 44, lineHeight: 52, letterSpacing: -1, fontFamily: fontes.forte, fontVariant: ['tabular-nums'] },
  pilula: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1 },
  tituloEValor: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 12 },
  linha: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: espaco.p },
});
