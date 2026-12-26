import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { TipoDeLancamento } from '@/dados/repositorio';
import { formatarReais } from '@/dominio/dinheiro';
import { useConsulta, useRepositorio } from '@/seguranca/Sessao';
import { confirmar } from '@/ui/avisos';
import { Botao, BotaoDeIcone, Campo, Cartela, Escolha, Linha, Tela } from '@/ui/basico';

export default function Categorias() {
  const repo = useRepositorio();
  const [tipo, setTipo] = useState<TipoDeLancamento>('gasto');
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const categorias = useConsulta((r) => r.categorias());
  if (!categorias) return null;

  async function criar() {
    const novo = nome.trim();
    if (categorias!.some((c) => c.nome.toLowerCase() === novo.toLowerCase())) return setErro('Já existe uma categoria com esse nome.');
    await repo.criarCategoria(novo, tipo);
    setNome('');
    setErro(null);
  }

  return (
    <Tela>
      <Escolha valor={tipo} aoEscolher={setTipo} opcoes={[{ valor: 'gasto', rotulo: 'Gastos' }, { valor: 'receita', rotulo: 'Receitas' }]} />
      <Campo rotulo="Nova categoria" value={nome} onChangeText={setNome} erro={erro} maxLength={30} />
      <Botao titulo="Adicionar" aoTocar={criar} desativado={nome.trim() === ''} />
      <Cartela>
        {categorias.filter((c) => c.tipo === tipo).map((c) => (
          // A lixeira fica fora da linha: dentro de uma que se toca, o leitor de tela não a encontraria.
          <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              {c.tipo === 'gasto' ? (
                <Linha icone={c.icone} titulo={c.nome} detalhe={c.limite === null ? 'Sem limite' : `Limite: ${formatarReais(c.limite)}`}
                  aoTocar={() => router.push({ pathname: '/limite', params: { id: c.id } })} />
              ) : <Linha icone={c.icone} titulo={c.nome} />}
            </View>
            <BotaoDeIcone nome="trash-outline" rotulo={`Remover ${c.nome}`} aoTocar={async () => {
              if (await confirmar(`Remover ${c.nome}?`, 'Os lançamentos dela ficam sem categoria.', 'Remover')) await repo.removerCategoria(c.id);
            }} />
          </View>
        ))}
      </Cartela>
    </Tela>
  );
}
