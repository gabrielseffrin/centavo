import type { Centavos } from '../dinheiro';
import { ehDaMaquininha, temFinalDeCartao, type Documento } from './documento';
import { lido, perguntar, type Leitura } from './leitura';
import { naoETotal, sobFormaDePagamento } from './pagamento';
import { tem, type Fileira } from './palavras';
import { cortada, quantias, semVirgula } from './quantias';

const FORMAS = [
  'VALOR PAGO', 'CARTAO', 'CREDITO', 'DEBITO', 'DINHEIRO', 'PIX', 'PAGAMENTO INSTANTANEO', 'VALE', 'CHEQUE', 'OUTROS',
];

const COBRANCA = ['TOTAL', 'VALOR', 'VALOR FINAL', 'FINAL', 'CREDITO', 'DEBITO', 'REFEICAO', 'ALIMENTACAO', 'VOUCHER', 'LIQUIDO'];

/** O nome inteiro aceita uma letra errada; o curto, só colado ("VAL ORAPAGAR"). */
const A_PAGAR = ['A PAGAR', 'VALOR A PAGAR', 'TOTAL A PAGAR'];

const quantiaDe = (f: Fileira) => quantias(f.texto).at(-1);
const centavosDe = (f: Fileira) => quantiaDe(f)?.centavos ?? 0;
const somar = (fs: Fileira[]) => fs.reduce((soma, f) => soma + centavosDe(f), 0);
/** Um valor sozinho na linha: o rótulo dele sumiu, ou o papel curvo o levou para longe. */
const solto = (f: Fileira) => quantiaDe(f) && !/[A-Z]{3}/.test(f.limpa);
/** Nada passa do total, fora o preço do quilo: um valor maior diz que os valores foram parar na linha vizinha. */
const maioresQue = (total: Centavos, fs: Fileira[]) =>
  fs.filter((f) => !naoETotal(f) && !/\bKG\b|QUILO/.test(f.limpa)).map(centavosDe).filter((v) => v > total);
/** Em duas notas lado a lado, uma linha tem dois TOTAL. */
const faltaValor = (f: Fileira) => (f.limpa.match(/TOTAL/g)?.length ?? 1) > quantias(f.texto).length;
const ehValorDeParcela = (f: Fileira) => /PARCELAS?\b|\d\s?X\s?(DE\b|R\$)/.test(f.limpa);

/** O comprovante da maquininha pode vir grampeado na nota: vai da primeira linha dele até a nota recomeçar. */
function trechoDaMaquininha(fs: Fileira[]): Fileira[] {
  const inicio = fs.findIndex(ehDaMaquininha);
  if (inicio < 0) return [];
  const trecho = fs.slice(inicio);
  const fim = trecho.findIndex((f) => tem(f, 'DOCUMENTO AUXILIAR', 'CUPOM FISCAL', 'EXTRATO', 'VALOR A PAGAR'));
  return fim < 0 ? trecho : trecho.slice(0, fim);
}

export function lerTotal(fs: Fileira[], documento: Documento): Leitura<Centavos> {
  const comValor = fs.filter(quantiaDe);
  const aPagar = fs.filter((f) => tem(f, ...A_PAGAR) && !naoETotal(f));
  const totais = fs.filter((f) =>
    tem(f, 'TOTAL') && !ehValorDeParcela(f) && !tem(f, ...A_PAGAR, 'FORMA') && !naoETotal(f) && !/VL\W/i.test(f.texto));
  const descontos = comValor.filter((f) => tem(f, 'DESCONTO') && !tem(f, 'ITEM'));
  const acrescimos = comValor.filter((f) =>
    (tem(f, 'ACRESCIMO', 'ACRESCIMOS', 'FRETE', 'SEGURO', 'ADICIONAIS', 'TAXA', 'GORJETA') || /SERVICO.*%/.test(f.limpa)) &&
    !tem(f, 'ITEM', 'TOTAL', 'COM'));
  const trocos = comValor.filter((f) => tem(f, 'TROCO'));

  // A "via do cliente" às vezes é a última linha do comprovante.
  const daMaquininha = documento === 'maquininha' ? fs : trechoDaMaquininha(fs);
  const deCobranca = daMaquininha.filter((f) => !ehValorDeParcela(f) && !naoETotal(f) &&
    (solto(f) || tem(f, ...COBRANCA) || /PIX|COMPRA|^\W*R\$/.test(f.limpa)));
  const cobrancas = deCobranca.flatMap((f) => quantias(f.texto));
  // "CREDITO A VISTA 198 00": sem a vírgula não vale como valor, mas basta para duvidar de outro.
  // Só conta longe do nome ou com R$: "VISA CREDITO 4821" e "CREDITO A VISTA AUT 123456" são cartão e código.
  const semLeitura = deCobranca.filter((f) => !quantiaDe(f) && (tem(f, 'TOTAL', 'VALOR') || /(^|\s{3}|\bR.? ?)[\dOIl|]{1,5} ?\d\d\s*$/.test(f.texto)))
    .map((f) => semVirgula(f.texto)).filter((v) => v !== null);
  const cobrado = new Set(cobrancas.map((q) => q.centavos)).size === 1 ? cobrancas[0]! : null;
  const sobForma = sobFormaDePagamento(fs);
  const daNota = comValor.filter((f) => !daMaquininha.includes(f) && !naoETotal(f) && !tem(f, 'TOTAL'));
  const comNome = daNota.filter((f) => (documento === 'aplicativo' ? temFinalDeCartao(f) : tem(f, ...FORMAS)));
  // Só na falta de um nome conhecido: parcelas e impostos também aparecem ali.
  const pagamentos = (comNome.length ? comNome : daNota.filter((f) => sobForma.includes(f)))
    .flatMap((f) => quantias(f.texto).map((q) => q.centavos)).filter((v) => v > 0);

  if (documento === 'maquininha' || documento === 'desconhecido') {
    const duvida = somar(descontos) > 0 || semLeitura.some((v) => v !== cobrado?.centavos);
    const maiores = cobrado?.centavos ? maioresQue(cobrado.centavos, daMaquininha) : [];
    if (cobrado && maiores.length) return perguntar('há um valor maior que o do comprovante', [cobrado.centavos, ...maiores]);
    if (cobrado?.exata && cobrado.centavos > 0 && !duvida) return lido(cobrado.centavos, cobrancas.length > 1, 'valor do comprovante');
    if (documento === 'maquininha') {
      const valores = [...new Set(cobrancas.map((q) => q.centavos))].filter((v) => v > 0);
      return perguntar(valores.length > 1 ? 'o comprovante mostra valores diferentes' : 'não consegui ler bem o valor do comprovante', valores);
    }
  }

  const linha = aPagar[0] ?? totais[0];
  // Todas as quantias da linha: ao lado pode estar o valor em dólar, ou o total de outra nota.
  const lidos = (aPagar.length ? aPagar : totais).flatMap((f) => quantias(f.texto)).filter((q) => q.centavos > 0);
  if (new Set(lidos.map((q) => q.centavos)).size > 1) {
    return perguntar('há mais de um total diferente', lidos.map((q) => q.centavos));
  }
  let total = lidos[0];

  // Um total sem valor e um valor solto ao lado: a junção das linhas falhou, e nem o valor pago serve de prova.
  const semValor = (aPagar.length ? aPagar : totais).filter(faltaValor).map((f) => fs.indexOf(f));
  const escapados = fs.filter((f, i) => solto(f) && semValor.some((j) => Math.abs(i - j) === 1))
    .map(centavosDe).filter((v) => v > 0 && v !== total?.centavos);
  if (total && escapados.length) return perguntar('há outro total com o valor fora da linha', [total.centavos, ...escapados]);

  // Nota e pré-nota às vezes repetem o mesmo pagamento.
  const repetido = pagamentos.length > 1 && pagamentos.every((v) => v === total?.centavos);
  if (pagamentos.length > 1 && !repetido) {
    return perguntar('foi paga de mais de um jeito: escolha o valor deste lançamento',
      [...(total ? [total.centavos] : []), ...pagamentos]);
  }
  const pago = repetido ? total!.centavos : pagamentos[0] ? pagamentos[0] - somar(trocos) : null;
  const outros = [pago, cobrado?.centavos].filter((v) => v !== null && v !== undefined && v > 0) as Centavos[];

  // Sem o total, os valores soltos e os que dizem "valor" ou "R$" ainda poupam a pessoa de digitar.
  const indicios = outros.length ? outros : comValor.filter((f) => !naoETotal(f) && (solto(f) || tem(f, 'VALOR') || /R\$/.test(f.texto)))
    .map(centavosDe).filter((v) => v > 0).sort((a, b) => b - a).slice(0, 3);
  // Papel curvo leva o valor para a linha de cima. Se outro total do papel é igual ao pago, é ele.
  // Em dinheiro não vale: sem o troco, o "total pago" é a nota que a pessoa entregou.
  if (!total && pago && (!daMaquininha.length || cobrado?.centavos === pago) && !fs.some((f) => tem(f, 'DINHEIRO', 'TROCO')) &&
    totais.some((f) => centavosDe(f) === pago)) return lido(pago, false, 'igual ao pago');
  if (!total && linha) {
    // Só recupera a vírgula perdida se outro número do papel disser a mesma coisa.
    const talvez = cortada(linha.texto) ? null : semVirgula(linha.texto);
    if (talvez === null || !outros.includes(talvez)) {
      return perguntar(cortada(linha.texto) ? 'o total está cortado na foto' : 'o total está ilegível',
        talvez ? [...outros, talvez] : cortada(linha.texto) ? outros : indicios);
    }
    total = { centavos: talvez, exata: false };
  }
  if (!total) return perguntar('não achei a linha do total', indicios);

  // "Valor Total" é antes do desconto; quem vale é "Valor a Pagar".
  const ajuste = somar(acrescimos) - somar(descontos);
  const semAjuste = total.centavos - ajuste;
  // O subtotal vem antes: embaixo do total, o mesmo valor é o que foi pago.
  const jaInclui = ajuste !== 0 && fs.slice(0, fs.indexOf(linha!)).some((f) => quantiaDe(f) && centavosDe(f) === semAjuste);
  if (!aPagar.length && ajuste !== 0 && !jaInclui && !outros.includes(total.centavos)) {
    const liquido = total.centavos + ajuste;
    if (pago === liquido) return lido(liquido, true, 'total com o desconto, igual ao pago');
    return perguntar('há desconto ou taxa, e não sei se já está no total', [liquido, total.centavos].filter((v) => v > 0));
  }

  const { centavos } = total;
  // Serviço e juros mudam reais; diferença só de centavos em valor sem vírgula é erro de leitura.
  const outraCobranca = (cobrado ? [cobrado.centavos] : semLeitura.filter((v) => Math.abs(v - centavos) >= 100)).find((v) => v !== centavos);
  if (outraCobranca !== undefined) {
    return perguntar('a nota e o comprovante do cartão têm valores diferentes', [outraCobranca, centavos].filter((v) => v > 0));
  }
  if (pago !== null && pago !== centavos) return perguntar('o total não bate com o valor pago', [centavos, pago].filter((v) => v > 0));

  const provas: string[] = [];
  if (pago !== null) provas.push('igual ao pago');
  if (cobrado) provas.push('igual ao comprovante do cartão');
  const valorCheio = (f: Fileira) => centavosDe(f) || (semVirgula(f.texto) ?? 0);
  const linhaCheia = totais.find((f) => valorCheio(f) > 0);
  const cheio = linhaCheia ? valorCheio(linhaCheia) : 0;
  // Entre "Valor total" e "Valor a pagar" só vêm desconto e taxa, mesmo com o nome ilegível. A conta precisa usar todos:
  // um deles sozinho não prova nada, nem um número ilegível, nem um sinal já pago.
  const entre = linhaCheia && aPagar[0] ? fs.slice(fs.indexOf(linhaCheia) + 1, fs.indexOf(aPagar[0])) : [];
  const contaLegivel = entre.every((f) => (quantiaDe(f) || !/\d/.test(f.texto)) && !/\b(S[I1]NAL|ENTRADA|ADIANTAMENTO|PAGO)\b/.test(f.limpa));
  if (jaInclui) provas.push('bate com o subtotal');
  else if (aPagar.length && cheio) {
    if (cheio === centavos && !ajuste) provas.push('igual ao valor total');
    else if (contaLegivel && [ajuste, somar(entre), -somar(entre)].some((v) => v && Math.abs(cheio + v - centavos) <= 1)) provas.push('bate com o total menos o desconto');
  }
  if (!provas.length && !total.exata) return perguntar('o total foi lido com dúvida', [centavos]);
  if (!provas.length && !aPagar.length && fs.some((f) => tem(f, 'DESCONTO') && !tem(f, 'ITEM') && !quantiaDe(f) && /R\$|\d{3}/.test(f.limpa))) {
    return perguntar('há um desconto que não consegui ler', [centavos]);
  }
  // Sem prova, basta outro total diferente ou ilegível, um valor longe do nome ou um maior para o escolhido ser suspeito.
  const suspeitos = [...totais.map(valorCheio), ...fs.filter(solto).map(centavosDe), ...maioresQue(centavos, fs)]
    .filter((v) => v > 0 && v !== centavos);
  if (!provas.length && suspeitos.length) return perguntar('outros valores do papel também podem ser o total', [centavos, ...suspeitos]);
  // Um valor mal lido não vira certeza só porque o conserto deu certo.
  return lido(centavos, total.exata && provas.length > 0, provas.join(' e ') || 'aparece uma vez só no papel, confira');
}
