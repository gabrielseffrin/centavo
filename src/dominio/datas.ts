/** Dia civil, "AAAA-MM-DD". Sem fuso: compra feita às 23h não pode mudar de dia. */
export type Dia = string;
/** Mês, "AAAA-MM". */
export type Competencia = string;

const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

const dois = (n: number) => n.toString().padStart(2, '0');

export function diaDeDate(data: Date): Dia {
  return `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`;
}

export function dateDeDia(dia: Dia): Date {
  const [ano, mes, d] = partesDoDia(dia);
  return new Date(ano, mes - 1, d, 12);
}

export const hoje = (): Dia => diaDeDate(new Date());

export function partesDoDia(dia: Dia): [ano: number, mes: number, dia: number] {
  const [ano, mes, d] = dia.split('-').map(Number);
  return [ano!, mes!, d!];
}

export const competenciaDoDia = (dia: Dia): Competencia => dia.slice(0, 7);

export function somarMeses(competencia: Competencia, quantidade: number): Competencia {
  const [ano, mes] = competencia.split('-').map(Number);
  const indice = ano! * 12 + (mes! - 1) + quantidade;
  return `${Math.floor(indice / 12)}-${dois((indice % 12) + 1)}`;
}

export function ultimoDiaDoMes(competencia: Competencia): number {
  const [ano, mes] = competencia.split('-').map(Number);
  return new Date(ano!, mes!, 0).getDate();
}

/** Dia 31 em fevereiro vira 28 ou 29. */
export function diaNoMes(competencia: Competencia, dia: number): Dia {
  return `${competencia}-${dois(Math.min(dia, ultimoDiaDoMes(competencia)))}`;
}

export function diasEntre(inicio: Dia, fim: Dia): number {
  const [a1, m1, d1] = partesDoDia(inicio);
  const [a2, m2, d2] = partesDoDia(fim);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
}

export function nomeDoMes(competencia: Competencia): string {
  return MESES[Number(competencia.slice(5, 7)) - 1]!;
}

/** Para títulos: "Dezembro de 2026". */
export function mesPorExtenso(competencia: Competencia): string {
  const nome = nomeDoMes(competencia);
  return `${nome[0]!.toUpperCase()}${nome.slice(1)} de ${competencia.slice(0, 4)}`;
}

export function diaCurto(dia: Dia): string {
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}

/** Para datas que podem estar a anos de distância: "10/02/2028". */
export const diaCompleto = (dia: Dia): string => `${diaCurto(dia)}/${dia.slice(0, 4)}`;

/** Para o começo de uma linha: "Hoje", "Ontem" ou 16/12. */
export function diaBreve(dia: Dia, referencia: Dia = hoje()): string {
  const distancia = diasEntre(dia, referencia);
  return distancia === 0 ? 'Hoje' : distancia === 1 ? 'Ontem' : diaCurto(dia);
}

export function diaPorExtenso(dia: Dia, referencia: Dia = hoje()): string {
  const distancia = diasEntre(dia, referencia);
  if (distancia === 0) return 'Hoje';
  if (distancia === 1) return 'Ontem';
  const base = `${Number(dia.slice(8, 10))} de ${nomeDoMes(competenciaDoDia(dia))}`;
  return dia.slice(0, 4) === referencia.slice(0, 4) ? base : `${base} de ${dia.slice(0, 4)}`;
}
