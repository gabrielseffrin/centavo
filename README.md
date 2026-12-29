# Centavo

[![Confere](https://github.com/gabrielseffrin/centavo/actions/workflows/confere.yml/badge.svg)](https://github.com/gabrielseffrin/centavo/actions/workflows/confere.yml)

Controle financeiro pessoal para Android. Os dados ficam cifrados no aparelho: não há servidor, conta nem analytics. A conexão com o banco, pela Pluggy, é opcional, e o Android barra qualquer outro endereço.

## Telas

Pessoas, lojas, bancos e valores são inventados.

<table>
  <tr>
    <td width="33%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/telas/resumo-escuro.png">
        <img src="assets/telas/resumo.png" alt="Tela Resumo: sobram R$ 2.905,90 do salário de dezembro, com as faturas a pagar, as contas fixas e os gastos do mês.">
      </picture>
      <br>Quanto sobra do salário
    </td>
    <td width="33%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/telas/nota-escuro.png">
        <img src="assets/telas/nota.png" alt="Tela Novo lançamento, preenchida pela foto de uma nota: R$ 64,80, Educação, Livraria do Centro, no Cartão verde.">
      </picture>
      <br>Lançar pela foto da nota
    </td>
    <td width="33%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/telas/banco-escuro.png">
        <img src="assets/telas/banco.png" alt="Tela Para conferir: três compras prontas para lançar e duas perguntas, uma sobre compra repetida e outra sobre R$ 370,00 que entraram na conta.">
      </picture>
      <br>Conferir o que vem do banco
    </td>
  </tr>
  <tr>
    <td width="33%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/telas/gastos-escuro.png">
        <img src="assets/telas/gastos.png" alt="Tela Gastos por mês: gráfico de julho a dezembro e a lista de categorias, com o limite de Restaurante ultrapassado.">
      </picture>
      <br>Gastos e limites do mês
    </td>
    <td width="33%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/telas/fatura-escuro.png">
        <img src="assets/telas/fatura.png" alt="Tela da fatura de janeiro do Cartão azul: R$ 1.952,00, sendo R$ 1.582,00 de quem usa o app e R$ 370,00 de Ana.">
      </picture>
      <br>Fatura dividida por pessoa
    </td>
    <td width="33%" align="center" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/telas/investimentos-escuro.png">
        <img src="assets/telas/investimentos.png" alt="Tela Investimentos: R$ 13.484,70 no total, entre o que veio do banco e o que foi cadastrado à mão.">
      </picture>
      <br>Investimentos
    </td>
  </tr>
</table>

## Instalar

Baixe o APK na [página da última versão](https://github.com/gabrielseffrin/centavo/releases/latest). Precisa de Android 7 ou mais novo, de 64 bits. Ele não se atualiza sozinho: a versão nova entra por cima, sem apagar os dados. Desinstalar antes apaga tudo.

## Rodar

Precisa do Node 24 (`.nvmrc`).

| Comando | O que faz |
| --- | --- |
| `npm run android` | Compila e instala a versão de desenvolvimento, `Centavo (dev)`. Precisa de JDK 17 e Android SDK. |
| `npm run expo-go` | Abre as telas no Expo Go, **sem criptografia** e com um aviso fixo. Só para dados e senha inventados. Fora da rede local: `npm run expo-go -- --tunnel ngrok`. |
| `npm start` | Inicia o Metro para a versão de desenvolvimento já instalada. |
| `npx eas-cli build -p android --profile pessoal` | Gera na nuvem da Expo o APK de uso diário. |
| `npx eas-cli build -p android --profile teste` | Gera o `Centavo (teste)`, que recebe correções pela internet. |
| `npm test` | Roda os testes. Cofre e backup usam o programa `sqlcipher` (`sudo apt install sqlcipher`, ou `SQLCIPHER_BIN`); sem ele, são pulados. |
| `npm run tipos` | Confere os tipos do app e dos testes. |

Para compilar na nuvem com a sua conta da Expo, crie lá um projeto com o slug `centavo` e troque o ID dele em `app.config.ts` (`projeto`) e em `ferramentas/sem-dados-pessoais.mjs` (`PROJETO_NA_EXPO`). O APK só instala em celulares de 64 bits (arm64).

A cada envio, o GitHub roda tipos, estilo, testes e a trava de dados pessoais, e monta o pacote do app (`.github/workflows/confere.yml`). Ele não usa segredo nenhum, não compila o APK nem publica na Expo.

As três versões têm identificadores diferentes e não compartilham dados. A de uso diário só alcança `api.pluggy.ai`. A de teste também alcança `u.expo.dev` e `assets.eascdn.net`, para se atualizar. A de desenvolvimento não tem essa trava, porque fala com o Metro.

## Proteção dos dados

- `centavo.db` guarda os lançamentos, cifrado com SQLCipher e uma chave aleatória de 256 bits.
- `cofre.db` guarda só essa chave, cifrado com a senha do usuário (PBKDF2, 600 mil iterações) somada a um segredo do Android Keystore. Copiar os arquivos do aparelho não basta para testar senhas em outro lugar.
- A biometria usa uma segunda cópia da chave no Keystore. O Android a invalida quando uma digital nova é cadastrada, e o PIN do celular não serve no lugar dela.
- Depois de 5 senhas erradas, a espera cresce de 30 segundos até 1 hora. Mudar a hora do celular não a encurta, e religar o aparelho a faz recomeçar. Com o celular parado e a tela apagada, ela pode demorar mais.
- O app tranca ao sair da tela e após 3 minutos sem toque, e uma pergunta aberta some junto, sem resposta. Prints e a miniatura nos apps recentes são bloqueados.
- O modo sem criptografia só existe dentro do Expo Go e em desenvolvimento (`src/seguranca/modoDeTeste.ts`). O app instalado se recusa a abrir se o SQLCipher faltar.
- O backup é cifrado só com a senha escolhida ao gerá-lo (1 milhão de iterações), para poder ser aberto em outro aparelho. O Android não conta se o arquivo foi mesmo guardado, então o app pergunta depois, e até a resposta vale a data do backup anterior.
- Os avisos de vencimento começam desligados. São marcados no próprio aparelho (`modules/lembretes`), sem servidor e sem a biblioteca de mensagens do Google. Como chegam com o app trancado, a lista fica fora do banco cifrado, e por isso só tem o dia e uma frase sem valor nem nome.
- A planilha é o único arquivo que o app de uso diário gera sem senha. Ele avisa, pede a senha antes de gerar e apaga a cópia na próxima vez em que é aberto. O de teste também envia o texto lido de uma nota, se a pessoa pedir.

O que isso não cobre: alguém com o app já aberto na mão, quem controlar a conta da Expo que publica as atualizações do app de teste, a Client Secret que ficou na área de transferência depois de copiada, um aparelho comprometido por root ou malware, e o esquecimento da senha sem biometria nem backup.

## Regras de fatura

- A fatura é identificada pelo mês em que vence.
- Compra no dia do fechamento entra na próxima fatura. O lançamento permite mover uma fatura para trás ou para frente.
- A sobra de centavos do parcelamento vai para a primeira parcela.
- Mudar os dias de um cartão não mexe em compras já lançadas.
- Receita no crédito é estorno e abate a fatura.
- Lançamentos segue o dia da compra: a parcelada aparece inteira no mês em que foi feita, e cada parcela seguinte, um mês depois da outra. O mês em que cada uma pesa está na fatura.

## Dados pessoais fora do repositório

O código é público, e a Expo recebe uma parte dele. `ferramentas/sem-dados-pessoais.mjs` procura e-mail, telefone, CPF, CNPJ, chave de nota, cartão, senhas, caminhos deste computador, fotos, vídeos e bancos de dados. Cada cópia do repositório ativa a trava uma vez, e de novo se `.githooks` mudar:

```bash
cp .githooks/* .git/hooks/
```

Com ela, o commit e o push param quando acham algo. Em `.git/termos-pessoais`, que nunca é enviado, dá para listar palavras suas, uma por linha. O GitHub roda a mesma trava, mas ali o código já é público: quem protege são os ganchos. A trava não reconhece tudo: valores, datas e nomes fora da lista passam. Nos testes, use só papéis inventados, nunca uma nota real com o nome trocado.

Atualização do app de teste, também conferida antes de sair:

```bash
export APP_VARIANT=teste
npx expo-updates runtimeversion:resolve --platform android   # tem de ser a mesma do APK instalado
npx expo export --platform android && node ferramentas/sem-dados-pessoais.mjs dist
npx eas-cli update --channel teste --environment preview --platform android --skip-bundler --input-dir dist
```

## Conexão com o banco

É opcional. O app traz as compras do cartão e o que saiu e entrou na conta para a pessoa conferir, e nada entra nos lançamentos sozinho. Também mostra o que ela tem investido (veja [Investimentos](#investimentos)). A pessoa autoriza os bancos no site da [Pluggy](https://passport.pluggy.ai), pelo Open Finance, e cola em Ajustes o Client ID, a Client Secret e o código de cada conexão.

- Uma compra que já foi lançada, à mão ou pela foto, é ligada em vez de somada (`src/dominio/comprasDoBanco.ts`). Na dúvida, o app pergunta. O que ele deixa de fora, como o pagamento da fatura, continua à vista, menos o que a conta rende em centavos.
- O dinheiro que entra pode ser o salário já previsto, a parte de alguém na fatura ou uma transferência entre contas da própria pessoa. Contar qualquer um deles como receita somaria duas vezes, então o app pergunta ou deixa de fora (`src/dados/entradas.ts`). O que o texto do banco quer dizer fica em `src/dominio/textosDoBanco.ts`.
- Do CPF de quem pagou ou recebeu, o app guarda à parte só os seis números do meio, que bastam para reconhecer a mesma pessoa. O CNPJ fica inteiro. Nos gastos, o texto do banco fica como veio, e alguns bancos escrevem o CPF nele.
- Os dados passam pelos servidores da Pluggy. O app só lê (`src/pluggy/api.ts`), e a senha do banco nunca passa por ele.
- **A Pluggy orienta a não guardar a Client Secret em um celular**, porque ela dá acesso a todos os bancos liberados em Acesso via API. Aqui cada pessoa usa a própria. Ela fica no `centavo.db`, só é enviada à Pluggy e não entra no backup. Se o aparelho for perdido, gere outra no site e não mantenha a anterior.
- `plugins/internet-fechada.js` usa o Network Security Config do Android: só os endereços listados em `app.config.ts` completam uma conexão. Isso não alcança código nativo que traga a própria criptografia de rede, e o app não tem nenhum.
- Por padrão, o Android gravaria as respostas em um cache sem cifra. Todo pedido vai com `Cache-Control: no-store` para impedir isso.
- No app de teste, Ajustes > Testar o bloqueio de internet confere as duas coisas no próprio aparelho.

## Cartão usado por mais de uma pessoa

- Em cada cartão, a pessoa diz quem mais usa e de quem é cada final que o banco mostrou. Os nomes só saem do aparelho no backup, que é cifrado, e na planilha, que não é.
- A fatura continua com o total. Gastos, categorias e o que já está comprometido contam só a parte de quem usa o app, e o que o outro manda não é receita: quando o Pix chega do banco e a pessoa confirma, ele abate o que falta nas faturas.
- O dono vem do final do cartão até alguém escolher à mão; a partir daí, nada muda a escolha sozinho. Se o banco não mandar o final, dá para marcar as compras na própria fatura.
- O final separa duas compras à vista iguais no mesmo dia. Nas parceladas ele só desempata, porque o banco pode trocar o cartão no meio das parcelas.
- Tirar alguém da lista não mexe no que já foi dessa pessoa.

## Vale e convênio

- O vale tem saldo próprio, que vale a partir do dia do cadastro. Compra com vale não mexe na fatura nem na sobra do salário.
- O convênio é o que a empresa desconta em folha. Em Ajustes se escolhe se ele sai do próprio salário, e de qual, ou do de outra pessoa.
- Do próprio salário, a compra diminui a previsão do mês em que será descontada. De outra pessoa, fica só no histórico.

## Ciclo do salário

- Com salário cadastrado, o Resumo vai de um pagamento ao seguinte; sem ele, usa o mês civil. No alto fica a sobra, e tocar nela abre a conta.
- Cada gasto pesa no dia em que o dinheiro sai: o vencimento da fatura, ou a data da compra fora do crédito. Com salário no dia 5, fechamento no 2 e vencimento no 8, o salário do dia 5 paga a fatura que vence três dias depois.
- O pagamento que cai em fim de semana pode ir para sexta, para segunda ou não mudar. Feriados não são considerados.
- O salário é uma previsão até ser confirmado. A confirmação cria o lançamento, que pode ter outro valor ou data, e substitui a previsão daquele mês.
- Com mais de uma receita fixa, a primeira cadastrada define o ciclo.

## Gastos por mês e limites

- Aqui cada compra conta no mês em que foi feita, e a parcelada, uma parcela por mês. A sobra do Resumo conta quando o dinheiro sai: a compra de hoje no crédito só pesaria no limite do mês que vem.
- Contam só os gastos de quem usa o app, também no vale e no convênio. O estorno abate a categoria que tiver, e o que vem do banco já chega com a da compra devolvida ou, sem ela, com a das outras compras daquela loja.
- O limite é um valor por categoria, igual todo mês. Só conta o que já foi lançado; a conta fixa que ainda vence aparece à parte.
- Os meses antes da primeira compra à vista não entram na comparação: neles só há parcelas de compras antigas.
- Com o mês pela metade, o app não diz se foi mais ou menos que no anterior: só mostra quanto ele foi.

## Busca e planilha

- A busca em Lançamentos olha todos os meses: nome, categoria, cartão, pessoa, nome na nota ou no banco, valor da compra e da parcela.
- A planilha é um `.xlsx` montado no aparelho, sem biblioteca (`src/dominio/planilha.ts`). Um texto do banco que comece com `=` nunca vira fórmula. Final de cartão, CPF, CNPJ, o texto original do banco e investimentos não vão.

## Contas fixas

- Aluguel, internet e assinaturas se cadastram uma vez, na Carteira ou em "Repete todo mês" no lançamento. A sobra já desconta o que ainda vai vencer no período.
- O previsto é o último valor pago. Fora do crédito, a conta pesa no vencimento; no crédito, no vencimento da fatura em que a cobrança cai, sem mudar o total dela.
- O pagamento que vem do banco com o nome da conta, ou com um nome que ela já teve lá, fica ligado ao mês quando a pessoa o lança. Se o app ainda não sabe como ela aparece no banco, ou se o valor foge do comum, ele pergunta. Acima do triplo, trata como outra compra (`src/dominio/contasFixas.ts`).
- Uma conta esquecida não vira uma dívida que só cresce: há no máximo um mês atrasado por conta, e depois de dois sem aparecer o app pergunta se ela ainda é paga.

## Foto da nota

- O texto é lido no próprio aparelho, pelo módulo `modules/leitor-de-nota`. A foto fica só na memória, durante a leitura.
- A leitura abre o lançamento preenchido e nunca salva sozinha. O que o papel não deixa claro aparece ao lado do campo, com as opções lidas.
- Um valor que não bate com o resto do papel (desconto, troco, parcelas) vira pergunta, não palpite.
- O lançamento guarda o CNPJ, o nome lido e o final do cartão. Eles servem para sugerir o nome, a categoria e o cartão na próxima compra.
- Vale o que o papel diz. Onde ele se cala, fica o que já estava preenchido à mão.
- Se a forma de pagamento lida não existe na Carteira, nenhuma fica marcada.
- Todo gasto novo é comparado com os já lançados: mesmo valor no mesmo dia gera um aviso, sem impedir de salvar.

## Investimentos

O que a pessoa cadastra:

- Cofrinhos e CDBs, com aplicar, resgatar e atualizar valor. A Área do Investidor da B3 não mostra cofrinhos, por isso não há importação de lá.
- O valor atual e o rendimento não são gravados. Saem sempre do histórico, na ordem dos dias (e, no mesmo dia, na ordem do cadastro). Rendimento é o que vale hoje, mais o que foi resgatado, menos o que foi aplicado.
- Aplicar e resgatar mexem na sobra do salário sem virar gasto nem receita. O que já estava investido no dia do cadastro não passa pelo Resumo, e por isso nada pode ser registrado antes desse dia.
- O valor a informar é o líquido, para o imposto não aparecer como perda no resgate.
- O Resumo avisa uma semana antes do vencimento, até o resgate ser registrado.

O que vem do banco, pela Pluggy (`src/dominio/posicoes.ts`):

- É só uma cópia do que o banco diz hoje, refeita a cada leitura. Nada disso mexe na sobra do salário: para isso, a pessoa registra em Aplicar.
- O valor é o líquido, já sem o imposto. Quando o banco só informa o bruto, o app diz.
- Alguns bancos continuam mandando, com valor, um CDB que já foi resgatado. Fica fora do total o que parou de se atualizar, o que já venceu e o que o banco dá como resgatado. Continua à vista, com o motivo, e a pessoa pode somar assim mesmo.
- Uma lista vazia nunca apaga nada, porque também é o que vem quando falta autorização. Ficam os últimos valores, com um aviso.
- O cofrinho do Mercado Pago não vem como investimento: chega como saldo reservado da conta. O app lê os dois.
- O que já estava cadastrado à mão pode ser o mesmo dinheiro. Fica fora do total até a pessoa responder se é o mesmo ou outro.
- O valor de cada dia fica guardado (`historico_das_posicoes`), porque a Pluggy só informa o de hoje. Tirar o banco apaga o histórico dele; autorizá-lo de novo, não.

## Pastas

- `src/dominio`: regras puras de dinheiro, datas, faturas e senha.
- `src/dados`: esquema, migrações e consultas.
- `src/seguranca`: cofre, backup e sessão.
- `src/pluggy`: leitura da Pluggy, busca das compras e dos investimentos e teste do bloqueio de internet.
- `src/lembretes`: os avisos de vencimento.
- `src/app` e `src/ui`: telas (Expo Router) e componentes.
- `assets`: ícone, abertura e símbolo, feitos a partir de `assets/simbolo/simbolo.svg`. Em `assets/telas`, as telas deste README.

## Licença

MIT, de Gabriel Fernando Seffrin: dá para usar, copiar e mudar, mantendo o aviso de [LICENSE](LICENSE). O projeto partiu do modelo da Expo, e por isso o aviso dela continua lá.
