const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const ARQUIVO = 'internet_fechada';

/**
 * Conexão segura precisa de uma autoridade que ateste o endereço. Sem nenhuma na regra geral, o Android
 * derruba todas, menos as dos endereços listados. Conexão sem cifra é proibida em qualquer um; o próprio
 * aparelho (localhost) é citado porque, do Android 17 em diante, ficaria liberado.
 */
const regras = (enderecos) => `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors />
  </base-config>
  <domain-config cleartextTrafficPermitted="false">
${enderecos.map((endereco) => `    <domain includeSubdomains="false">${endereco}</domain>`).join('\n')}
    <trust-anchors>
      <certificates src="system" />
    </trust-anchors>
  </domain-config>
  <domain-config cleartextTrafficPermitted="false">
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">127.0.0.1</domain>
  </domain-config>
</network-security-config>
`;

/** O app só completa conexões com os endereços de `enderecos`. */
module.exports = (config, { enderecos }) => {
  const comArquivo = withDangerousMod(config, ['android', (c) => {
    const pasta = join(c.modRequest.platformProjectRoot, 'app/src/main/res/xml');
    mkdirSync(pasta, { recursive: true });
    writeFileSync(join(pasta, `${ARQUIVO}.xml`), regras(enderecos));
    return c;
  }]);
  return withAndroidManifest(comArquivo, (c) => {
    AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults).$['android:networkSecurityConfig'] = `@xml/${ARQUIVO}`;
    return c;
  });
};
