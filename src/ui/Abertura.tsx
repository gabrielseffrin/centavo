import * as SplashScreen from 'expo-splash-screen';
import { createContext, use, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, useAnimatedValue, View, type HostInstance } from 'react-native';
import { MODO_DE_TESTE } from '@/seguranca/modoDeTeste';
import { useSessao } from '@/seguranca/Sessao';
import { useCores } from './tema';

/** A mesma largura da abertura do Android, em app.config.ts: a troca de uma pela outra não aparece. */
const GRANDE = 150;
const PEQUENO = 48;
/** Se algo falhar ao carregar, a abertura sai da frente assim mesmo. */
const DESISTIR_MS = 5000;
/** A abertura do Android ainda fica por cima depois do `hide`, sem avisar quando sai. Até lá, o símbolo espera parado, igual ao dela. */
const SAIDA_DO_ANDROID_MS = 200;

void SplashScreen.preventAutoHideAsync();
// A do Android some de uma vez: esmaecendo, ela deixaria um símbolo parado por cima do que já se move.
if (!MODO_DE_TESTE) SplashScreen.setOptions({ duration: 0 });
setTimeout(SplashScreen.hide, DESISTIR_MS);

const semMovimento = () => AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
const girar = (volta: Animated.Value, graus: number) => ({ transform: [{ rotate: volta.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${graus}deg`] }) }] });

/** As imagens trazem só a forma, e o tema dá a cor. A vírgula é separada para poder se mover sozinha. */
function Desenho({ volta, encaixe, grande = false, aoCarregar }: {
  volta: Animated.Value; encaixe?: Animated.Value; grande?: boolean; aoCarregar?: () => void;
}) {
  const cores = useCores();
  const lado = grande ? GRANDE : PEQUENO;
  const imagem = { position: 'absolute', width: lado, height: lado } as const;
  return (
    <Animated.View style={[{ width: lado, height: lado }, girar(volta, 360)]}>
      <Animated.Image fadeDuration={0} onLoad={aoCarregar} style={[imagem, { tintColor: cores.tinta }]}
        source={grande ? require('../../assets/simbolo/letra.png') : require('../../assets/simbolo/letra-menor.png')} />
      <Animated.Image fadeDuration={0} onLoad={aoCarregar} style={[imagem, { tintColor: cores.acento }, encaixe && girar(encaixe, 5)]}
        source={grande ? require('../../assets/simbolo/virgula.png') : require('../../assets/simbolo/virgula-menor.png')} />
    </Animated.View>
  );
}

/** Parado, é só o símbolo. `girando` mostra que o app está trabalhando, e só começa se a espera for sentida. */
function Simbolo({ girando = false }: { girando?: boolean }) {
  const volta = useAnimatedValue(0);
  useEffect(() => {
    if (!girando) return;
    let voltas: Animated.CompositeAnimation | undefined;
    let acabou = false;
    const espera = setTimeout(async () => {
      if ((await semMovimento()) || acabou) return;
      voltas = Animated.loop(Animated.sequence([
        Animated.timing(volta, { toValue: 1, duration: 800, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.delay(200),
      ]));
      voltas.start();
    }, 250);
    return () => { acabou = true; clearTimeout(espera); voltas?.stop(); volta.setValue(0); };
  }, [girando, volta]);
  return <Desenho volta={volta} />;
}

const Chegada = createContext<{ lugar: RefObject<HostInstance | null>; chegou: boolean } | null>(null);

/** O símbolo da tela da senha: é aqui que o da abertura vem parar. */
export function SimboloDaEntrada({ girando }: { girando?: boolean }) {
  const chegada = use(Chegada);
  return (
    <View ref={chegada?.lugar} collapsable={false} importantForAccessibility="no-hide-descendants" style={{ width: PEQUENO, height: PEQUENO, opacity: chegada?.chegou === false ? 0 : 1 }}>
      <Simbolo girando={girando} />
    </View>
  );
}

/** No lugar de uma tela que ainda não tem o que mostrar. */
export function Abrindo() {
  const presenca = useAnimatedValue(0);
  useEffect(() => {
    const aparecer = Animated.timing(presenca, { toValue: 1, delay: 250, duration: 150, useNativeDriver: true });
    aparecer.start();
    return () => aparecer.stop();
  }, [presenca]);
  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel="Abrindo" style={[estilos.meio, { opacity: presenca }]}>
      <Simbolo girando />
    </Animated.View>
  );
}

/**
 * Continua a abertura do Android: o mesmo símbolo, no mesmo lugar, dá uma volta e vai para a tela da senha.
 * É só uma camada por cima. A tela de baixo já está pronta, recebe os toques e pede a biometria sem esperar por ela.
 */
export function Abertura({ pronta, children }: { pronta: boolean; children: ReactNode }) {
  const cores = useCores();
  const { fase } = useSessao();
  const [chegou, setChegou] = useState(false);
  // Quem entrou antes do fim já quer ver os dados.
  if (fase === 'aberto' && !chegou) setChegou(true);
  const [carregadas, setCarregadas] = useState(0);
  const comecou = useRef(false);
  const raiz = useRef<HostInstance>(null);
  const lugar = useRef<HostInstance>(null);
  const [volta, encaixe, x, y] = [useAnimatedValue(0), useAnimatedValue(0), useAnimatedValue(0), useAnimatedValue(0)];
  const [tamanho, fundo] = [useAnimatedValue(1), useAnimatedValue(1)];

  useEffect(() => {
    const desistir = setTimeout(() => setChegou(true), DESISTIR_MS);
    return () => clearTimeout(desistir);
  }, []);

  useEffect(() => {
    if (!pronta || carregadas < 2 || comecou.current) return;
    comecou.current = true;
    const levar = (valor: Animated.Value, toValue: number) => Animated.timing(valor, { toValue, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true });
    const mover = (ida: Animated.CompositeAnimation[]) => Animated.sequence([Animated.delay(SAIDA_DO_ANDROID_MS), Animated.parallel([
      Animated.timing(volta, { toValue: 1, duration: 480, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.sequence([
        Animated.delay(320),
        Animated.timing(encaixe, { toValue: 1, duration: 110, useNativeDriver: true }),
        Animated.timing(encaixe, { toValue: 0, duration: 130, useNativeDriver: true }),
      ]),
      // A tela aparece por último, para o símbolo não passar por cima do nome.
      Animated.sequence([Animated.delay(440), Animated.parallel(ida)]),
      Animated.sequence([Animated.delay(580), Animated.timing(fundo, { toValue: 0, duration: 160, useNativeDriver: true })]),
    ])]).start(() => setChegou(true));

    void semMovimento().then((parado) => {
      SplashScreen.hide();
      if (parado) return setChegou(true);
      if (!raiz.current || !lugar.current) return mover([]);
      raiz.current.measure((_x, _y, largura, altura) => {
        if (!raiz.current || !lugar.current) return mover([]);
        lugar.current.measureLayout(raiz.current, (esquerda, topo) => mover([
          levar(x, esquerda + PEQUENO / 2 - largura / 2), levar(y, topo + PEQUENO / 2 - altura / 2), levar(tamanho, PEQUENO / GRANDE),
        ]), () => mover([]));
      });
    });
  }, [pronta, carregadas, volta, encaixe, x, y, tamanho, fundo]);

  const chegada = useMemo(() => ({ lugar, chegou }), [chegou]);
  return (
    <Chegada value={chegada}>
      <View ref={raiz} collapsable={false} style={{ flex: 1 }}>
        {children}
        {chegou ? null : (
          <View style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]} importantForAccessibility="no-hide-descendants">
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: cores.fundo, opacity: fundo }]} />
            <View style={estilos.meio}>
              <Animated.View style={{ transform: [{ translateX: x }, { translateY: y }, { scale: tamanho }] }}>
                <Desenho grande volta={volta} encaixe={encaixe} aoCarregar={() => setCarregadas((n) => n + 1)} />
              </Animated.View>
            </View>
          </View>
        )}
      </View>
    </Chegada>
  );
}

const estilos = StyleSheet.create({ meio: { flex: 1, alignItems: 'center', justifyContent: 'center' } });
