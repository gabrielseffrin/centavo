// Barra dados pessoais antes de irem para um commit, para o GitHub ou para a Expo.
//   --commit         confere o que está preparado para o commit (.githooks/pre-commit)
//   --envio <remoto> confere tudo o que o push tornaria público (.githooks/pre-push)
//   <pasta ou arquivo>...  confere o que será publicado, como a pasta dist
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Inventados, usados nos testes e nos exemplos. Qualquer outro número válido pode ser de alguém.
const CPFS_INVENTADOS = ['52998224725', '01234567890'];
// A primeira não é inventada: é o número público do Banco do Brasil, que serve de exemplo por começar com zeros.
const EMPRESAS_DE_EXEMPLO = ['00000000', '11222333', '99AB8777', '99888777', '99888666'];
const PROJETO_NA_EXPO = '38f6010b-407a-4c28-a8d5-3ff5ab1529a6';

const algarismos = (texto) => texto.replace(/\D/g, '');
const repetido = (numero) => /^(\d)\1*$/.test(numero);

/** Módulo 11 de CPF, CNPJ e chave de nota: `pesoMaximo` é onde os pesos voltam a 2. As letras valem no CNPJ novo. */
function digito(texto, pesoMaximo) {
  let soma = 0;
  [...texto].reverse().forEach((letra, i) => { soma += (letra.charCodeAt(0) - 48) * (2 + (i % (pesoMaximo - 1))); });
  const resto = soma % 11;
  return String(resto < 2 ? 0 : 11 - resto);
}
function confere(numero, quantosDigitos, pesoMaximo) {
  let base = numero.slice(0, -quantosDigitos);
  for (let i = 0; i < quantosDigitos; i++) base += digito(base, pesoMaximo);
  return base === numero;
}
function cartao(numero) {
  const soma = [...numero].reverse().reduce((total, letra, i) => {
    const valor = Number(letra) * (i % 2 ? 2 : 1);
    return total + (valor > 9 ? valor - 9 : valor);
  }, 0);
  return soma % 10 === 0;
}

const REGRAS = [
  ['e-mail', /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, (achado) =>
    !/^(?:git@github\.com|no-?reply@.*|.*@users\.noreply\.github\.com|.*@(?:example|exemplo)\..*|.*\.(?:png|jpe?g|webp|svg|gif))$/i.test(achado)],
  ['CPF', /(?<![\w.,-])\d{3}[. ]?\d{3}[. ]?\d{3}[- ]?\d{2}(?![\w-])/g, (achado) => {
    const numero = algarismos(achado);
    return !CPFS_INVENTADOS.includes(numero) && !repetido(numero) && confere(numero, 2, 11);
  }],
  ['CNPJ', /(?<![\w.,-])(?:[A-Z\d]{2}\.?[A-Z\d]{3}\.?[A-Z\d]{3}\/[A-Z\d]{4}-?\d{2}|\d{14})(?![\w-])/g, (achado) => {
    const numero = achado.replace(/[^A-Z\d]/g, '');
    return !EMPRESAS_DE_EXEMPLO.includes(numero.slice(0, 8)) && !repetido(numero) && confere(numero, 2, 9);
  }],
  ['chave de nota', /(?<!\d)\d{4}(?:[ .]?\d{4}){10}(?!\d)/g, (achado) => {
    const numero = algarismos(achado);
    return !EMPRESAS_DE_EXEMPLO.includes(numero.slice(6, 14)) && !repetido(numero) && confere(numero, 1, 9);
  }],
  ['número de cartão', /(?<!\d[ .]?)\d{4}([ -]?)\d{4}\1\d{4}\1\d{4}(?!\.?\d| \d{4})/g, (achado) => {
    const numero = algarismos(achado);
    return !repetido(numero) && cartao(numero);
  }],
  ['telefone', /(?<![\w.,-])(?:(?:\+?55 ?)?(?:\([1-9]\d\) ?|[1-9]\d )9?\d{4}[- ]\d{4}|(?:\+|wa\.me\/)55 ?[1-9]\d ?9?\d{4}[- ]?\d{4})(?![\w-])/g,
    (achado) => !/(\d)\1{3}[- ]?\1{4}$/.test(achado)],
  ['chave secreta', /-----BEGIN [A-Z ]*PRIVATE KEY|pluggy_sk_\w{6,}|gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-ant-\w{6,}|AKIA[A-Z\d]{16}|AIza[\w-]{30,}|eyJ[\w-]{10,}\.eyJ[\w-]{10,}/g],
  ['senha ou chave no código', /(?:client_?(?:secret|id)|api_?key|access_?token|expo_token|password|senha)["']?\s*[:=]\s*["'`][^"'`\s]{16,}["'`]/gi],
  ['senha ou chave no código', /^\s*(?:export )?\w*(?:SECRET|TOKEN|API_?KEY|PASSWORD|SENHA)\w*=[^\s"'`$<]{16,}$/gm],
  // Client ID e conexões da Pluggy têm este formato. As imagens do README no GitHub e quatro constantes da biblioteca uuid também.
  ['identificador', /(?<![\w-]|user-attachments\/assets\/)[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}(?![\w-])/gi, (achado) =>
    achado.toLowerCase() !== PROJETO_NA_EXPO && !/^6ba7b81\d-9dad-11d1-80b4-00c04fd430c8$/i.test(achado)],
  ['pasta deste computador', /(?:\/home\/|\/Users\/|[A-Z]:\\{1,2}Users\\{1,2})(?!expo\b)[\w.-]+/g],
];

/** O pacote compilado cola um texto no outro: ali, o que vem ao lado do número não diz nada. */
const semVizinhos = (regra) => new RegExp(regra.source.replace(/\(\?<?!(?!expo)[^)]*\)/g, ''), regra.flags);

/**
 * O que não deve sair daqui no texto. `termos` são os seus, guardados fora do repositório.
 * Em arquivo compilado, algarismos soltos são ruído: só conta número escrito com pontuação.
 */
export function achados(texto, termos = [], compilado = false) {
  const linhaDe = (posicao) => texto.slice(0, posicao).split('\n').length;
  const lista = REGRAS.flatMap(([motivo, regra, vale = () => true]) =>
    [...texto.matchAll(compilado ? semVizinhos(regra) : regra)].filter(([achado]) => vale(achado) && !(compilado && /^\d+$/.test(achado))).map((m) => ({ motivo, linha: linhaDe(m.index) })));
  const minusculo = texto.toLowerCase();
  for (const termo of termos) {
    const posicao = minusculo.indexOf(termo.toLowerCase());
    if (posicao >= 0) lista.push({ motivo: 'termo pessoal', linha: linhaDe(posicao) });
  }
  return lista;
}

const NUNCA = /(?:^|\/)\.env(?!\.example$)[^/]*$|\.(?:jks|keystore|p8|p12|pfx|pem|key|mobileprovision|db|sqlite3?|centavo|apk|aab|hbc|map|pdf|heic|ofx|csv|xlsx?)$/i;
const IMAGEM = /\.(?:png|jpe?g|webp|gif|bmp|tiff?)$/i;

export function arquivoProibido(nome) {
  if (NUNCA.test(nome)) return 'este tipo de arquivo não vai para o repositório';
  if (IMAGEM.test(nome) && !nome.startsWith('assets/')) return 'imagem fora de assets, pode ser foto de nota ou de tela';
  return null;
}

/** Arquivo compilado guarda textos em um byte ou em dois por letra. */
export function achadosNoArquivo(conteudo, termos) {
  if (!conteudo.includes(0)) return achados(conteudo.toString('utf8'), termos);
  return [conteudo.toString('latin1'), conteudo.toString('utf16le'), conteudo.subarray(1).toString('utf16le')]
    .flatMap((texto) => achados(texto, termos, true));
}

const git = (...args) => execFileSync('git', args, { maxBuffer: 1 << 30 });
const linhas = (saida, separador = '\n') => saida.toString('utf8').split(separador).filter(Boolean);

function termosPessoais() {
  try {
    return linhas(readFileSync(join(git('rev-parse', '--git-common-dir').toString().trim(), 'termos-pessoais')))
      .map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  } catch {
    console.warn('Sem lista de termos pessoais: crie .git/termos-pessoais, com um por linha (ver README).');
    return [];
  }
}

function principal(args) {
  const termos = termosPessoais();
  const problemas = [];
  const conferir = (nome, conteudo) => {
    for (const { motivo, linha } of achadosNoArquivo(conteudo, termos)) problemas.push(`${nome}:${linha}: ${motivo}`);
  };
  const conferirNoGit = (nome, objeto, onde = '') => {
    const conteudo = git('cat-file', 'blob', objeto);
    // Vídeo de tela e arquivo compactado: as regras de texto não enxergam o que há dentro.
    const proibido = arquivoProibido(nome) ?? (conteudo.includes(0) && !nome.startsWith('assets/') ? 'arquivo que não é texto, fora de assets' : null);
    if (proibido) problemas.push(`${onde}${nome}: ${proibido}`);
    conferir(onde + nome, Buffer.from(nome));
    conferir(onde + nome, conteudo);
  };
  const conferirEmail = (email, onde) => {
    if (!/@users\.noreply\.github\.com$|^noreply@github\.com$/.test(email)) problemas.push(`${onde}: o e-mail do autor ficaria público. Use o endereço noreply do GitHub em git config user.email`);
  };

  if (args[0] === '--commit') {
    for (const quem of ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT']) conferirEmail(/<(.*)>/.exec(git('var', quem).toString())[1], 'commit');
    for (const nome of linhas(git('diff', '--cached', '--name-only', '--diff-filter=d', '-z'), '\0')) conferirNoGit(nome, `:${nome}`);
  } else if (args[0] === '--envio') {
    const pontas = linhas(readFileSync(0)).map((l) => l.split(' ')[1]).filter((ponta) => !/^0+$/.test(ponta));
    // Só não confere o que já está neste remoto: o que veio de outro computador ainda não é público.
    const commits = pontas.length ? linhas(git('rev-list', ...pontas, '--not', `--remotes=${args[1]}`)) : [];
    for (const ponta of pontas) if (git('cat-file', '-t', ponta).toString().trim() === 'tag') conferir('etiqueta', git('cat-file', 'tag', ponta));
    for (const commit of commits) {
      const onde = `${commit.slice(0, 7)} `;
      const [autor, quemGravou, ...mensagem] = git('show', '-s', '--format=%ae%n%ce%n%an%n%cn%n%B', commit).toString('utf8').split('\n');
      conferirEmail(autor, onde.trim());
      conferirEmail(quemGravou, onde.trim());
      conferir(`${onde}mensagem`, Buffer.from(mensagem.join('\n')));
      for (const mudanca of linhas(git('diff-tree', '-r', '-m', '--root', '--no-commit-id', '--no-renames', '--diff-filter=d', '--name-only', '-z', commit), '\0')) {
        conferirNoGit(mudanca, `${commit}:${mudanca}`, onde);
      }
    }
    console.log(`Conferidos ${commits.length} commits.`);
  } else {
    const percorrer = (caminho) => {
      if (statSync(caminho).isDirectory()) for (const nome of readdirSync(caminho)) percorrer(join(caminho, nome));
      // O mapa do código fica neste computador: só subiria com --upload-source-maps.
      else if (!caminho.endsWith('.map')) conferir(caminho, readFileSync(caminho));
    };
    args.forEach(percorrer);
  }

  if (problemas.length === 0) return;
  console.error(['Pode haver dado pessoal aqui. Nada foi enviado.', ...new Set(problemas)].join('\n  '));
  process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) principal(process.argv.slice(2));
