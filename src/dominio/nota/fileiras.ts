export type Ponto = [x: number, y: number];
/** Um trecho de texto como o leitor devolve. Os cantos começam no alto à esquerda do texto e seguem o relógio. */
export type LinhaLida = { texto: string; cantos: [Ponto, Ponto, Ponto, Ponto] };

/** `pontas`: o meio da borda esquerda e o da direita. */
type Caixa = { texto: string; x: number; meio: number; altura: number; pontas: [Ponto, Ponto] };

const GRAU = Math.PI / 180;
const entre = ([ax, ay]: Ponto, [bx, by]: Ponto): Ponto => [(ax + bx) / 2, (ay + by) / 2];
const mediana = (valores: number[]) => valores.sort((a, b) => a - b)[valores.length >> 1]!;

/**
 * Quanto o texto está girado, em graus. O quarto de volta vem separado para que papel de cabeça
 * para baixo, que oscila entre 179° e -179°, não estrague a mediana.
 */
export function giroDoPapel(linhas: LinhaLida[]): { quarto: 0 | 90 | 180 | 270; resto: number } {
  const angulos = linhas.filter((l) => l.texto.length >= 6)
    .map(({ cantos: [a, b] }) => Math.atan2(b[1] - a[1], b[0] - a[0]) / GRAU);
  if (angulos.length < 3) return { quarto: 0, resto: 0 };
  const quartoDe = (angulo: number) => ((Math.round(angulo / 90) + 4) % 4) * 90;
  const votos = [0, 90, 180, 270].map((quarto) => angulos.filter((a) => quartoDe(a) === quarto).length);
  const quarto = (votos.indexOf(Math.max(...votos)) * 90) as 0 | 90 | 180 | 270;
  const restos = angulos.filter((a) => quartoDe(a) === quarto).map((a) => ((a - quarto + 540) % 360) - 180);
  return { quarto, resto: mediana(restos) };
}

function endireitar(linhas: LinhaLida[]): Caixa[] {
  const { quarto, resto } = giroDoPapel(linhas);
  const cos = Math.cos(-(quarto + resto) * GRAU);
  const sen = Math.sin(-(quarto + resto) * GRAU);
  return linhas.map(({ texto, cantos }) => {
    const [a, b, c, d] = cantos.map(([x, y]) => [x * cos - y * sen, x * sen + y * cos]) as LinhaLida['cantos'];
    const pontas: Caixa['pontas'] = [entre(a, d), entre(b, c)];
    return {
      texto,
      x: Math.min(a[0], b[0], c[0], d[0]),
      meio: entre(...pontas)[1],
      altura: Math.hypot(d[0] - a[0], d[1] - a[1]),
      pontas,
    };
  });
}

/** Uns 7 graus. Já endireitado, um trecho mais inclinado que isso é caixa mal medida ou outro papel na foto. */
const INCLINACAO_MAXIMA = 0.12;
/** Puxa o ajuste para "papel reto" quando há pouco texto comprido para medir. */
const FREIO = 0.05;

/** Leva a menor medida para -1 e a maior para 1. */
function escala(medidas: number[]): (medida: number) => number {
  const menor = Math.min(...medidas);
  const maior = Math.max(...medidas);
  return (medida) => (2 * medida - menor - maior) / (maior - menor || 1);
}

/** Resolve um sistema de equações por eliminação. A última coluna é o outro lado do igual. */
function resolver(equacoes: number[][]): number[] {
  for (const i of equacoes.keys()) {
    for (const j of equacoes.keys()) {
      const vezes = equacoes[j]![i]! / equacoes[i]![i]!;
      if (j !== i) equacoes[j] = equacoes[j]!.map((v, k) => v - vezes * equacoes[i]![k]!);
    }
  }
  return equacoes.map((equacao, i) => equacao.at(-1)! / equacao[i]!);
}

/**
 * Papel curvo ou fotografado de lado leva o valor, longe do nome, para a altura da linha vizinha. As duas
 * pontas de um trecho estão na mesma linha do papel: o degrau entre elas mede a inclinação (x), a curva
 * (x²) e quanto as duas mudam de cima a baixo (xy, x²y). Descontado isso, as linhas voltam a ser retas.
 */
function aplainar(caixas: Caixa[]): Caixa[] {
  const guias = caixas.filter(({ pontas: [a, b] }) => Math.abs(b[1] - a[1]) < INCLINACAO_MAXIMA * (b[0] - a[0]));
  if (guias.length < 3) return caixas;
  const naLargura = escala(guias.flatMap(({ pontas: [a, b] }) => [a[0], b[0]]));
  const naAltura = escala(guias.map(({ meio }) => meio));
  const termos = ([largura, altura]: Ponto) => {
    const [x, y] = [naLargura(largura), naAltura(altura)];
    return [x, x * x, x * y, x * x * y];
  };
  const letra = mediana(guias.map(({ altura }) => altura));
  const degraus = guias.map(({ pontas: [a, b] }) => {
    const antes = termos(a);
    return [...termos(b).map((termo, i) => termo - antes[i]!), b[1] - a[1]];
  });
  let pesos = [0, 0, 0, 0];
  const desvio = (valores: number[]) => pesos.reduce((soma, peso, i) => soma + peso * valores[i]!, 0);
  for (const volta of [1, 2, 3]) {
    const equacoes = pesos.map((_, i) => degraus[0]!.map((_, j) => (i === j ? FREIO : 0)));
    for (const degrau of degraus) {
      // Da segunda volta em diante, a caixa torta, que não acompanha as outras, conta menos.
      const sobra = volta === 1 ? 0 : (degrau[4]! - desvio(degrau)) / (0.1 * letra);
      equacoes.forEach((equacao, i) => equacao.forEach((_, j) => { equacao[j]! += degrau[i]! * degrau[j]! / (1 + sobra * sobra); }));
    }
    pesos = resolver(equacoes);
  }
  return caixas.map((caixa) => ({ ...caixa, meio: caixa.meio - desvio(termos(entre(...caixa.pontas))) }));
}

/** Numa linha do papel, um trecho fica ao lado do outro, nunca em cima. */
const umSobreOutro = ({ pontas: [a, b] }: Caixa, { pontas: [c, d] }: Caixa) =>
  Math.min(b[0], d[0]) - Math.max(a[0], c[0]) > 0.5 * Math.min(b[0] - a[0], d[0] - c[0]);

/** A diferença de altura entre duas fileiras, em letras, medida nas caixas mais próximas: o que sobra da curva cresce aos poucos. */
function desnivel(uma: Caixa[], outra: Caixa[]): number {
  let [vao, letras] = [Infinity, Infinity];
  for (const a of uma) {
    for (const b of outra) {
      if (umSobreOutro(a, b)) return Infinity;
      if (Math.abs(a.x - b.x) >= vao) continue;
      vao = Math.abs(a.x - b.x);
      letras = Math.abs(a.meio - b.meio) / (Math.min(a.altura, b.altura) || 1);
    }
  }
  return letras;
}

/**
 * O leitor separa "Valor a Pagar R$" de "140,60" em trechos distantes, e a posição junta de
 * volta. Dois graus de inclinação já levam o valor à fileira vizinha: por isso endireita antes.
 */
export function emFileiras(linhas: LinhaLida[]): string[] {
  const fileiras = aplainar(endireitar(linhas)).sort((a, b) => a.meio - b.meio).map((caixa) => [caixa]);
  const ateAcima = (i: number) => (fileiras[i - 1] && fileiras[i] ? desnivel(fileiras[i - 1]!, fileiras[i]!) : Infinity);
  const desniveis = fileiras.map((_, i) => ateAcima(i));
  // Junta primeiro as mais niveladas: um nome a meia altura entre duas linhas não divide a de baixo.
  for (let menor = Math.min(...desniveis); menor < 0.5; menor = Math.min(...desniveis)) {
    const i = desniveis.indexOf(menor);
    fileiras.splice(i - 1, 2, [...fileiras[i - 1]!, ...fileiras[i]!]);
    desniveis.splice(i - 1, 3, ateAcima(i - 1), ateAcima(i));
  }
  return fileiras.map((f) => f.sort((a, b) => a.x - b.x).map((c) => c.texto.trim()).join('   ')).filter((f) => f.trim() !== '');
}
