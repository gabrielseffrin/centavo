const { withSettingsGradle } = require('expo/config-plugins');

const PACOTES = ['expo-updates', 'expo-eas-client', 'expo-structured-headers'];
const MONTAGEM = 'expoAutolinking.useExpoModules()';

/** Deixa fora do app o código que baixa versões novas pela internet. */
module.exports = (config) => withSettingsGradle(config, (c) => {
  if (!c.modResults.contents.includes(MONTAGEM)) throw new Error(`Não achei "${MONTAGEM}" no settings.gradle.`);
  c.modResults.contents = c.modResults.contents.replace(MONTAGEM, `expoAutolinking.exclude = ${JSON.stringify(PACOTES)}\n${MONTAGEM}`);
  return c;
});
