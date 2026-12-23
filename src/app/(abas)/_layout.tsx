import { Tabs } from 'expo-router';
import { Icone } from '@/ui/basico';
import { fontes, useCores } from '@/ui/tema';

const ABAS = [
  { rota: 'index', titulo: 'Resumo', icone: 'pie-chart' },
  { rota: 'lancamentos', titulo: 'Lançamentos', icone: 'list' },
  { rota: 'investimentos', titulo: 'Investimentos', icone: 'trending-up' },
  { rota: 'carteira', titulo: 'Carteira', icone: 'card' },
  { rota: 'ajustes', titulo: 'Ajustes', icone: 'settings' },
] as const;

export default function Abas() {
  const cores = useCores();
  return (
    <Tabs screenOptions={{
      headerShown: false,
      tabBarActiveTintColor: cores.acento,
      tabBarInactiveTintColor: cores.suave,
      // Sem a folga lateral, "Investimentos" cabe inteiro em telas de 360 dp.
      tabBarLabelStyle: { fontFamily: fontes.media, marginHorizontal: -4 },
      tabBarStyle: { backgroundColor: cores.superficie, borderTopColor: cores.linha },
      sceneStyle: { backgroundColor: cores.fundo },
    }}>
      {ABAS.map(({ rota, titulo, icone }) => (
        <Tabs.Screen key={rota} name={rota} options={{
          title: titulo,
          tabBarIcon: ({ focused }) => (
            <Icone nome={focused ? icone : `${icone}-outline`} cor={focused ? 'acento' : 'suave'} />
          ),
        }} />
      ))}
    </Tabs>
  );
}
