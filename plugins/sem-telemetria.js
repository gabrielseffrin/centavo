const { AndroidConfig, withAndroidManifest, withGradleProperties } = require('expo/config-plugins');

// É por este serviço que as bibliotecas do ML Kit acham para onde mandar métricas de uso.
const ENVIO_DE_METRICAS = 'com.google.android.datatransport.runtime.backends.TransportBackendDiscovery';
// Pede ao Google Play Services que baixe partes extras do ML Kit. O leitor de texto já vem inteiro no app.
const PARTES_PARA_BAIXAR = 'com.google.mlkit.vision.DEPENDENCIES';

const semDigitalizador = (config) => withGradleProperties(config, (c) => {
  c.modResults = AndroidConfig.BuildProperties.updateAndroidBuildProperty(c.modResults, 'expo.camera.document-scanner-enabled', 'false');
  return c;
});

const remover = (itens = [], nome) => [
  ...itens.filter((item) => item.$['android:name'] !== nome),
  { $: { 'android:name': nome, 'tools:node': 'remove' } },
];

/** Tira do app o que as bibliotecas do Google acrescentam sozinhas e o Centavo não usa. */
module.exports = (config) => withAndroidManifest(semDigitalizador(config), (c) => {
  AndroidConfig.Manifest.ensureToolsAvailable(c.modResults);
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
  app.service = remover(app.service, ENVIO_DE_METRICAS);
  app['meta-data'] = remover(app['meta-data'], PARTES_PARA_BAIXAR);
  return c;
});
