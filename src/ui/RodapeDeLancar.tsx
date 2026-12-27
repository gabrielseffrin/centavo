import { router } from 'expo-router';
import { View } from 'react-native';
import { paraRetomar, prepararNovo, rascunho, type RascunhoDeLancamento } from '@/dados/rascunho';
import { formatarReais } from '@/dominio/dinheiro';
import { confirmar } from './avisos';
import { Botao, BotaoDeIcone } from './basico';
import { espaco } from './tema';

export const descreverRascunho = ({ dados: { descricao, valor } }: RascunhoDeLancamento): string =>
  [descricao, valor > 0 ? formatarReais(valor) : ''].filter(Boolean).join(', ') || 'Lido de uma foto';

export const querDescartar = (atual: RascunhoDeLancamento) =>
  confirmar('Descartar o lançamento em andamento?', `${descreverRascunho(atual)} ainda não foi salvo.`, 'Descartar');

export function lancarGasto() {
  prepararNovo();
  router.push('/lancamento');
}

async function fotografar() {
  // O que foi lido basta fotografar de novo; o que foi digitado se perderia.
  prepararNovo();
  const atual = paraRetomar();
  if (atual && !(await querDescartar(atual))) return;
  rascunho.descartar();
  router.navigate('/nota');
}

export function RodapeDeLancar() {
  return (
    <View style={{ flexDirection: 'row', gap: espaco.p }}>
      <BotaoDeIcone cheio nome="camera-outline" rotulo="Fotografar a nota" aoTocar={() => void fotografar()} />
      <View style={{ flex: 1 }}><Botao titulo="Lançar gasto" aoTocar={lancarGasto} /></View>
    </View>
  );
}
