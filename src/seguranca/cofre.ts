import { getRandomBytesAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { Banco } from '@/dados/banco';
import { migrar } from '@/dados/esquema';
import { SEM_FALHAS, emDia, esperaRestante, type Tentativas } from '@/dominio/tentativas';
import { limpar, marcar } from '@/lembretes/agenda';
import { abrirArquivo, apagarBanco, arquivoDoBanco } from './arquivos';
import { apagarPlanilhas } from './planilha';
import { chaveCrua, textoSQL, trocarChave, usarChave } from './sqlcipher';

/*
 * centavo.db  dados, cifrados com uma chave aleatória de 256 bits.
 * cofre.db    guarda só essa chave, cifrado com a senha do usuário + pimenta.
 *
 * A pimenta é um segredo aleatório protegido pelo Android Keystore: quem copiar os arquivos
 * do aparelho não consegue testar senhas em outro computador sem ela.
 * A biometria guarda uma segunda cópia da chave no Keystore, que o Android invalida quando
 * alguém cadastra uma digital nova.
 */
const DADOS = 'centavo.db';
const COFRE = 'cofre.db';
const COFRE_NOVO = 'cofre-novo.db';
const ITERACOES = 600_000;

const PIMENTA = 'centavo.pimenta';
const TENTATIVAS = 'centavo.tentativas';
/** Nunca é gravada. */
const SONDA = 'centavo.sonda';
const BIOMETRIA = 'centavo.biometria';
const BIOMETRIA_ATIVA = 'centavo.biometria-ativa';

export type EstadoDoCofre = 'novo' | 'trancado' | 'chaves-perdidas';

export class SenhaIncorreta extends Error {
  constructor() {
    super('Senha incorreta.');
  }
}
export class MuitasTentativas extends Error {
  constructor(readonly esperaMs: number) {
    super('Muitas tentativas. Aguarde para tentar de novo.');
  }
}
export class SemEspaco extends Error {
  constructor() {
    super('O celular está sem espaço. Libere um pouco e tente de novo.');
  }
}
export class BiometriaInvalidada extends Error {
  constructor() {
    super('As digitais ou o rosto deste aparelho mudaram. Entre com a senha e ligue a biometria de novo em Ajustes.');
  }
}
/** O Android não entregou a leitura. */
export class BiometriaNaoLida extends Error {
  /** A pessoa, ou o próprio Android ao apagar a tela, fechou o pedido. */
  readonly cancelada: boolean;
  constructor(motivo: string, eAgora?: string) {
    super(/lockout/i.test(motivo)
      ? `O Android bloqueou a biometria por excesso de tentativas. ${eAgora ?? 'Entre com a senha.'}`
      : `A biometria não respondeu. ${eAgora ?? 'Entre com a senha, ou feche o app por completo e abra de novo.'}`);
    // 5 é o ERROR_CANCELED do Android, que o expo-secure-store não traduz.
    this.cancelada = /user canceled|\(code: 5\)/i.test(motivo);
  }
}

export async function chaveAleatoria(): Promise<string> {
  const bytes = await getRandomBytesAsync(32);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function estadoDoCofre(): Promise<EstadoDoCofre> {
  if (!arquivoDoBanco(COFRE).exists) return 'novo';
  return (await SecureStore.getItemAsync(PIMENTA)) ? 'trancado' : 'chaves-perdidas';
}

const segredo = (pimenta: string, senha: string) => textoSQL(`${pimenta}:${senha.normalize('NFKC')}`);

export async function abrirDados(chave: string): Promise<Banco> {
  const banco = await abrirArquivo(DADOS);
  try {
    if (!(await usarChave(banco, chaveCrua(chave)))) throw new Error('Os dados não abrem com a chave deste cofre.');
    await banco.execAsync('PRAGMA foreign_keys = ON;');
    await migrar(banco);
    return banco;
  } catch (erro) {
    await banco.closeAsync();
    throw erro;
  }
}

/**
 * Cria o cofre do zero. `prepararDados` recebe a chave nova e deixa o centavo.db pronto
 * (vazio, ou vindo de um backup). O cofre só ganha o nome definitivo no fim: se algo falhar
 * no meio, o app volta a se comportar como recém-instalado.
 */
export async function criarCofre(
  senha: string,
  prepararDados: (chave: string, nomeDoArquivo: string) => Promise<void> = async () => {},
): Promise<Banco> {
  if ((await estadoDoCofre()) === 'trancado') throw new Error('Já existe um cofre neste aparelho.');
  await apagarTudo();

  const [pimenta, chave] = await Promise.all([chaveAleatoria(), chaveAleatoria()]);
  await SecureStore.setItemAsync(PIMENTA, pimenta);
  await prepararDados(chave, DADOS);
  const banco = await abrirDados(chave);
  try {
    const cofre = await abrirArquivo(COFRE_NOVO);
    try {
      await usarChave(cofre, segredo(pimenta, senha), ITERACOES);
      await cofre.execAsync(
        `BEGIN; CREATE TABLE cofre (chave TEXT NOT NULL); INSERT INTO cofre VALUES (${textoSQL(chave)}); COMMIT;`);
    } finally {
      await cofre.closeAsync();
    }
    arquivoDoBanco(COFRE_NOVO).rename(COFRE);
    return banco;
  } catch (erro) {
    await banco.closeAsync();
    throw erro;
  }
}

/**
 * Tempo desde que o aparelho foi ligado. A hora do Android não serve para a espera: adiantá-la nas configurações
 * liberaria mais tentativas. Este relógio pode parar enquanto o celular dorme, o que só alonga a espera.
 */
const relogio = () => performance.now();

async function lerTentativas(): Promise<Tentativas> {
  const texto = await SecureStore.getItemAsync(TENTATIVAS);
  if (!texto) return SEM_FALHAS;
  const guardadas = JSON.parse(texto) as Tentativas;
  const tentativas = emDia(guardadas, relogio());
  if (tentativas !== guardadas) await SecureStore.setItemAsync(TENTATIVAS, JSON.stringify(tentativas));
  return tentativas;
}

export async function esperaParaTentar(): Promise<number> {
  return esperaRestante(await lerTentativas(), relogio());
}

let vez: Promise<unknown> = Promise.resolve();

/** Confere a senha e executa a tarefa com o cofre aberto. Uma por vez: juntas, várias senhas contariam como uma falha só. */
function comCofreAberto<T>(senha: string, tarefa: (cofre: Banco, pimenta: string) => Promise<T>): Promise<T> {
  const esta = vez.then(() => conferirEExecutar(senha, tarefa));
  vez = esta.catch(() => {});
  return esta;
}

async function conferirEExecutar<T>(senha: string, tarefa: (cofre: Banco, pimenta: string) => Promise<T>): Promise<T> {
  const tentativas = await lerTentativas();
  const espera = esperaRestante(tentativas, relogio());
  if (espera > 0) throw new MuitasTentativas(espera);

  const pimenta = await SecureStore.getItemAsync(PIMENTA);
  if (!pimenta) throw new Error('As chaves deste aparelho se perderam. Restaure um backup.');

  // A falha é anotada antes de testar: matar o app no meio não devolve a tentativa.
  await SecureStore.setItemAsync(
    TENTATIVAS, JSON.stringify({ falhas: tentativas.falhas + 1, quando: relogio() }));
  // Com o armazenamento cheio, o expo-secure-store não diz que a gravação falhou, e fechar o app devolveria a tentativa.
  // Apagar confere: se o que veio antes não chegou ao disco, ele tenta de novo e, se não der, recusa.
  await SecureStore.deleteItemAsync(SONDA).catch(() => { throw new SemEspaco(); });
  const cofre = await abrirArquivo(COFRE);
  try {
    if (!(await usarChave(cofre, segredo(pimenta, senha), ITERACOES))) throw new SenhaIncorreta();
    // Não apagar a contagem só alonga a próxima espera. Não é motivo para barrar quem acertou.
    await SecureStore.deleteItemAsync(TENTATIVAS).catch(() => {});
    return await tarefa(cofre, pimenta);
  } finally {
    await cofre.closeAsync();
  }
}

const lerChave = (senha: string) =>
  comCofreAberto(senha, async (cofre) => {
    const linha = await cofre.getFirstAsync<{ chave: string }>('SELECT chave FROM cofre', []);
    if (!linha) throw new Error('O cofre está vazio. Restaure um backup.');
    return linha.chave;
  });

export async function abrirComSenha(senha: string): Promise<Banco> {
  return abrirDados(await lerChave(senha));
}

export const conferirSenha = (senha: string): Promise<void> => comCofreAberto(senha, async () => {});

export const trocarSenha = (atual: string, nova: string): Promise<void> =>
  comCofreAberto(atual, (cofre, pimenta) => trocarChave(cofre, segredo(pimenta, nova)));

// Biometria

const OPCOES_BIOMETRIA: SecureStore.SecureStoreOptions = {
  requireAuthentication: true,
  authenticationPrompt: 'Abrir o Centavo',
  keychainService: 'centavo.biometria',
};

export const aparelhoTemBiometria = (): boolean => SecureStore.canUseBiometricAuthentication();

export async function biometriaAtiva(): Promise<boolean> {
  return (await SecureStore.getItemAsync(BIOMETRIA_ATIVA)) === '1' && aparelhoTemBiometria();
}

/** `naFrente` diz se o app está na tela. Fora dela o pedido nunca termina, como em `abrirComBiometria`. */
export async function ativarBiometria(senha: string, naFrente: () => boolean): Promise<void> {
  const chave = await lerChave(senha);
  if (!naFrente()) throw new Error('A biometria só pode ser ativada com o app na tela.');
  // Gravar também pede a digital, e a pessoa pode cancelar.
  await SecureStore.setItemAsync(BIOMETRIA, chave, OPCOES_BIOMETRIA).catch((erro: unknown) => {
    throw new BiometriaNaoLida(String(erro), 'Espere um pouco e tente de novo.');
  });
  await SecureStore.setItemAsync(BIOMETRIA_ATIVA, '1');
}

export async function desativarBiometria(): Promise<void> {
  await SecureStore.deleteItemAsync(BIOMETRIA_ATIVA);
  await SecureStore.deleteItemAsync(BIOMETRIA, OPCOES_BIOMETRIA);
}

/**
 * Só com o app em primeiro plano. Fora dele o Android ignora o pedido sem avisar, a leitura nunca termina, e o
 * expo-secure-store recusa todas as seguintes até o app ser fechado.
 * `aoLer` avisa que a biometria foi aceita, antes de abrir os dados.
 */
export async function abrirComBiometria(aoLer?: () => void): Promise<Banco> {
  const chave = await SecureStore.getItemAsync(BIOMETRIA, OPCOES_BIOMETRIA).catch((erro: unknown) => {
    throw new BiometriaNaoLida(String(erro));
  });
  if (!chave) {
    await desativarBiometria();
    throw new BiometriaInvalidada();
  }
  aoLer?.();
  return abrirDados(chave);
}

export async function apagarTudo(): Promise<void> {
  await desativarBiometria();
  await SecureStore.deleteItemAsync(TENTATIVAS);
  // O cofre vai primeiro: sem ele os dados já são ilegíveis, mesmo se o resto falhar.
  for (const nome of [COFRE, COFRE_NOVO, DADOS]) apagarBanco(nome);
  await SecureStore.deleteItemAsync(PIMENTA);
  apagarPlanilhas();
  await marcar([]);
  await limpar();
}
