type Faixa = number | [de: number, ate: number];

/** O ramo da loja (código MCC, igual no mundo todo) vem em cada compra no cartão. Os nomes são os das categorias que o app cria. */
const CATEGORIAS: [nome: string, ramos: Faixa[]][] = [
  ['Mercado', [5411, 5422, 5441, 5451, 5462, 5499]],
  ['Restaurante', [[5811, 5814]]],
  ['Transporte', [4111, 4112, 4121, 4131, 4784, 4789, 5532, 5533, 5541, 5542, 5552, 7523, [7531, 7549]]],
  ['Casa', [4900, 5200, 5211, 5231, 5251, 5261, [5712, 5722]]],
  ['Saúde', [4119, 5047, 5122, 5912, 5975, 5976, [8011, 8099]]],
  ['Lazer', [7832, 7841, [7911, 7999]]],
  ['Assinaturas', [4899, [5815, 5818], 5968]],
  ['Educação', [5942, [8211, 8299]]],
  ['Viagem', [[3000, 3999], 4411, 4511, 4722, 7011, 7012, 7512]],
  ['Compras', [5300, [5309, 5399], [5611, 5699], 5732, 5734, [5931, 5999]]],
];

/** Vale a primeira que servir: livraria e farmácia também estão na faixa das lojas em geral. */
export function categoriaDoRamo(ramo: string | null): string | null {
  const codigo = Number(ramo);
  return CATEGORIAS.find(([, ramos]) => ramos.some((r) => (Array.isArray(r) ? codigo >= r[0] && codigo <= r[1] : codigo === r)))?.[0] ?? null;
}
