/** Dinheiro que entra raramente tem categoria, e o ponto de interrogação parecia uma pendência. No crédito, receita é estorno. */
export const iconeSemCategoria = (tipo: 'gasto' | 'receita', entrou: boolean): string =>
  (tipo === 'gasto' ? 'help-outline' : entrou ? 'cash-outline' : 'arrow-undo-outline');
