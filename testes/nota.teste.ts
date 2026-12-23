import { describe, expect, it } from 'vitest';
import { lerNota, type LinhaLida, type NotaLida } from '@/dominio/nota';
import { cnpjValido, lerChave } from '@/dominio/nota/chave';
import { emFileiras, giroDoPapel } from '@/dominio/nota/fileiras';
import { papel } from './falsos/papel';

// Tudo aqui é inventado: lojas, CNPJs, chaves e cartões. O repositório é público; nunca cole uma nota real.
const HOJE = '2026-12-23';
const CNPJ = '11.222.333/0001-81';
const CHAVE = '3526 1211 2223 3300 0181 6500 1000 0123 4514 0718 2360';

type Esperado = {
  total?: number; data?: string; loja?: string; parcelas?: number;
  /** Campos que não podem vir preenchidos. */
  pergunta?: ('total' | 'data' | 'loja' | 'parcelas')[];
  /** Valores oferecidos no lugar do total. */
  opcoes?: number[];
  confirmado?: boolean;
} & Partial<Pick<NotaLida, 'documento' | 'compraFeita' | 'forma' | 'cnpj'>>;

const casos: Record<string, [texto: string, esperado: Esperado]> = {
  'nota com desconto, paga no crédito': [`
 CNPJ: ${CNPJ} Mercado Boa Esquina Ltda
        Rua das Acacias, 120, Centro, Sao Paulo, SP
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
Codigo Descricao         Qtde UN   Vl Unit    Vl Total
001234 CAFE TORRADO 500G    2 UN     18,90       37,80
005678 ARROZ TIPO 1 5KG     1 UN     29,90       29,90
Qtde. total de itens                                 2
Valor total R$                                   67,70
Desconto R$                                       5,00
Valor a Pagar R$                                 62,70
FORMA PAGAMENTO                          VALOR PAGO R$
Cartao de Credito                                62,70
 Consulte pela Chave de Acesso em
 ${CHAVE}
 CONSUMIDOR NAO IDENTIFICADO
 NFC-e n 000012345 Serie 001 23/12/2026 12:30:00
 Protocolo de autorizacao: 135260000012345
 Data de autorizacao 23/12/2026 12:30:02
Tributos Totais Incidentes (Lei Federal 12.741/2012): R$14,21`,
  { documento: 'nota', compraFeita: true, total: 6270, confirmado: true, data: '2026-12-23', loja: 'Mercado Boa Esquina', cnpj: '11222333000181', forma: 'credito', pergunta: ['parcelas'] }],

  'dinheiro com troco: vale o total, não os 100 entregues': [`
          PADARIA DO LARGO LTDA
     CNPJ: ${CNPJ} IE: 123456789110
Qtde. total de itens                      3
Valor Total R$                        32,45
FORMA DE PAGAMENTO            VALOR PAGO R$
Dinheiro                             100,00
Troco R$                              67,55
NFC-e n 000012345 Serie 001 22/12/2026 08:10:00`,
  { total: 3245, data: '2026-12-22', loja: 'Padaria do Largo' }],

  'letras trocadas e vírgula perdida, mas o pagamento confirma': [`
 CNPJ: ${CNPJ} Mercado Boa Esquina Ltda
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
Va1or tota1 R$                      148,60
Desc0nto R$                           8,O0
VaIor a Pagar R$                     14060
FORMA PAGAMENT0              VALOR PAG0 R$
Cartao de Credito                   14O,60
NFC-e n 000012345 Serie 001 23/12/2026 15:30:00`,
  { total: 14060, confirmado: false, data: '2026-12-23' }],

  'vírgula perdida sem confirmação: não chuta': [`
 CNPJ: ${CNPJ} Mercado Boa Esquina Ltda
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
Valor a Pagar R$                     14060
NFC-e n 000012345 Serie 001 23/12/2026 15:30:00`,
  { pergunta: ['total'], opcoes: [14060], data: '2026-12-23' }],

  'borda cortada na foto: "250,8" não vira 250,80': [`
        POSTO ESTRADA NOVA LTDA
 CNPJ ${CNPJ} - IE 123456789110
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
001 1 GASOLINA COMUM Bico 18
      50,160L X 5,000 (60,00)         250,8
VALOR TOTAL R$                        250,8
Cartao de Credito                     250,8
NFC-e n 000012345 Serie 001 23/12/2026 15:45:00`,
  { pergunta: ['total'], opcoes: [], data: '2026-12-23', loja: 'Posto Estrada Nova' }],

  'dois cartões na mesma nota': [`
 CNPJ: ${CNPJ} Moveis Horizonte SA
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
Valor total R$                    3.200,00
Desconto R$                         400,00
Frete R$                             80,00
Valor a Pagar R$                  2.880,00
FORMA PAGAMENTO              VALOR PAGO R$
Cartao de Credito                 1.680,00
Cartao de Credito                 1.200,00
NFC-e n 000012345 Serie 001 20/12/2026 15:30:00`,
  { pergunta: ['total', 'parcelas'], opcoes: [288000, 168000, 120000], data: '2026-12-20' }],

  'impostos novos (IBS e CBS) não entram na conta': [`
 CNPJ: ${CNPJ} Livraria Pagina Dois
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
Valor dos itens                      100,00
Desconto total                       -10,00
Valor a pagar R$                      90,00
FORMA PAGAMENTO               VALOR PAGO R$
Cartao de credito                     90,00
       TRIBUTOS MERAMENTE INFORMATIVOS
       (nao compoem o valor a pagar)
ICMS R$ 16,20   CBS R$ 0,81   IBS R$ 0,09
Valores exibidos apenas para transparencia tributaria
NFC-e n 000012345 Serie 001 23/12/2026
Tributos Totais Incidentes (Lei Federal 12.741/2012) - Total R$ 24,10`,
  { total: 9000, data: '2026-12-23', loja: 'Livraria Pagina Dois' }],

  'tributos quebrados em duas linhas no papel de 58 mm': [`
 MERCEARIA DOIS IRMAOS LTDA
 CNPJ: ${CNPJ}
Documento Auxiliar da Nota Fiscal
de Consumidor Eletronica
Valor total R$        29,90
FORMA DE PAGAMENTO  VALOR PAGO R$
Cartao de Credito     29,90
Tributos Incidentes Lei Federal
12.741/12 - Total R$ 4,21
Federal R$ 2,00 Estadual R$ 2,21
NFC-e n 12345 Serie 1 23/12/2026 12:30:00`,
  { total: 2990, data: '2026-12-23' }],

  'item cancelado não anula a compra': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${CNPJ}
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
001 789 ARROZ 5KG 1 UN X 29,90      29,90
002 790 FEIJAO 1 UN X 8,00       8,00
CANCELAMENTO ITEM 002     -8,00
Valor total R$               29,90
Cartao de Credito            29,90
NFC-e n 12345 Serie 1 23/12/2026 12:30:00`,
  { compraFeita: true, total: 2990 }],

  'desconto por item e desconto total': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${CNPJ}
001 789 ARROZ 5KG 1 UN X 29,90      29,90
Desconto        -2,00     27,90
Qtde. total de itens   001
Valor total R$          29,90
Desconto total          -2,00
Valor a Pagar R$        27,90
Cartao de Credito       27,90
NFC-e n 12345 Serie 1 23/12/2026 12:30:00`,
  { total: 2790 }],

  'clube de descontos com "total sem desconto"': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${CNPJ}
Total sem desconto       34,90
Descontos clube          -5,00
TOTAL R$                 29,90
Cartao de Credito       29,90
VOCE ECONOMIZOU R$ 5,00
NFC-e n 12345 Serie 1 23/12/2026 12:30:00`,
  { total: 2990 }],

  'desconto sem "Valor a Pagar" e sem pagamento legível': [`
 CNPJ: ${CNPJ} Mercado Boa Esquina Ltda
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
Valor total R$                       80,00
Desconto R$                           8,00
NFC-e n 000012345 Serie 001 23/12/2026 09:00:00`,
  { pergunta: ['total'], opcoes: [7200, 8000] }],

  'pagamento repetido igual ao total conta uma vez': [`
 MERCEARIA DOIS IRMAOS LTDA
 CNPJ: ${CNPJ}
QTD. TOTAL DE ITENS      3
TOTAL R$        29,90
CREDITO         29,90
VALOR PAGO R$   29,90
NFC-e n 12345 Serie 1 23/12/2026 12:30:00`,
  { total: 2990 }],

  'só o total, sem outra linha que confirme': [`
 PASTELARIA DO ZE
 CNPJ: ${CNPJ}
PEDIDO 45  23/12/2026 13:10
TOTAL R$     38,00
 SEM VALOR FISCAL`,
  { total: 3800, confirmado: false }],

  'cupom antigo prefere o nome fantasia': [`
          MERCEARIA DOIS IRMAOS LTDA
            Mercearia da Esquina
          Rua do Porto, 55 - Centro
CNPJ: ${CNPJ}
IE: 123456789110
23/12/2026 11:22:10   CCF:001234   COO:004567
               CUPOM FISCAL
001 7891000 LEITE 1UN X 5,49          5,49
002 7891001 PAO DE FORMA 1UN X 8,90   8,90
TOTAL R$                             14,39
Cartao                               14,39`,
  { documento: 'nota', total: 1439, data: '2026-12-23', loja: 'Mercearia da Esquina' }],

  'extrato SAT com data velha pergunta a data': [`
        POSTO ESTRADA NOVA LTDA
 CNPJ: ${CNPJ}   I.E.: 123456789110
        Extrato No. 123456
   CUPOM FISCAL ELETRONICO - SAT
1 1234 ETANOL   45,0000 L X4,10 (35,00)   184,50
Total de descontos/ acrescimos sobre item   0,00
TOTAL R$                                  184,50
Cartao de Credito                         184,50
Troco R$                                    0,00
Valor aproximado dos tributos deste cupom R$ 35,00
        SAT No 000.123.450
        20/09/2026 - 16:30:00`,
  { documento: 'nota', total: 18450, loja: 'Posto Estrada Nova', pergunta: ['data'] }],

  'CNPJ com letras': [`
 CNPJ: 99.AB8.777/0001-77 X Y COMERCIO DE HORTALICAS LTDA
VALOR TOTAL R$                       37,20
CARTAO DE CREDITO                    37,20
NFC-e n 000012345 Serie 001 23/12/2026 07:30:00`,
  { total: 3720, cnpj: '99AB8777000177', loja: 'X Y Comercio de Hortalicas' }],

  'mês da data contradiz a chave impressa': [`
 CNPJ: ${CNPJ} Mercado Boa Esquina Ltda
Valor total R$                       45,00
Cartao de Credito                    45,00
 ${CHAVE}
NFC-e n 000012345 Serie 001 18/11/2026 09:00:00`,
  { total: 4500, pergunta: ['data'] }],

  'datas de troca e de oferta não são a da compra': [`
 CNPJ: ${CNPJ} Loja Vento Sul
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
VALOR TOTAL R$                        59,90
Cartao de Credito                     59,90
Trocas ate 22/12/2026 com este cupom
Oferta valida ate 21/12/2026`,
  { total: 5990, pergunta: ['data'] }],

  'comprovante à vista': [`
cielo                          23/12/26 * 18:30
                                    VIA CLIENTE
RESTAURANTE SOL E MAR
CNPJ: ${CNPJ}
SANTOS SP
CREDITO A VISTA                          128,40
************4821                     MASTERCARD
DOC: 123456                       POS: 00012345
PARA CANCELAMENTO PROCURE A LOJA`,
  { documento: 'maquininha', compraFeita: true, total: 12840, data: '2026-12-23', loja: 'Restaurante Sol e Mar', parcelas: 1, forma: 'credito' }],

  'comprovante em 3x que fecha com o total': [`
VIA CLIENTE                               stone
SANTOS/SP               LOJA DO PEDAL LTDA
COMPRA                CNPJ: ${CNPJ}
22/12/2026 - 08:00
CREDITO PARCELADO                     R$ 299,90
PARCELADO LOJA 3X DE R$ 99,97
ELO - ****4821                       AUT 123456
Senha Aprovada`,
  { total: 29990, data: '2026-12-22', loja: 'Loja do Pedal', parcelas: 3 }],

  'parcela 01/03': [`
VIA CLIENTE   stone
LOJA DO PEDAL LTDA
CNPJ: ${CNPJ}
22/12/2026 - 08:00
CREDITO PARCELADO     R$ 299,90
PARCELA 01/03 R$ 99,97
ELO - ****4821`,
  { total: 29990, parcelas: 3 }],

  'parcelado em 3 vezes, por extenso': [`
Mercado Pago
 VIA CLIENTE
LOJA DO PEDAL
CNPJ: ${CNPJ}
22/12/2026 08:00
Credito
Parcelado em 3 vezes de R$ 99,97
Total R$ 299,90
Visa ****4821`,
  { parcelas: 3 }],

  'parcelado sem dizer em quantas vezes': [`
              REDE
         MASTERCARD
         VIA CLIENTE
CASA DAS TINTAS SAO JORGE
${CNPJ}
COMPROV: 123456789          VALOR: 160,00
ESTAB:000012345
23.12.26-19:30:00      TERM:PV123456
CARTAO: ************4821
AUTORIZACAO: 001234
VENDA PARCELADO ESTAB`,
  { total: 16000, data: '2026-12-23', loja: 'Casa das Tintas Sao Jorge', pergunta: ['parcelas'] }],

  'parcelado com juros: 10 x 35,20 não dá 299,90': [`
cielo                        23/12/26 * 18:30
                                  VIA CLIENTE
LOJA DO PEDAL LTDA
CNPJ: ${CNPJ}
CREDITO PARCELADO ADM                  299,90
10 PARCELAS DE 35,20
************4821                         VISA`,
  { total: 29990, pergunta: ['parcelas'] }],

  'valor só na linha de baixo e mês escrito': [`
VIA CLIENTE
LOJA DO PEDAL LTDA
CNPJ: ${CNPJ}
22/DEZ/26 08:00
DEBITO A VISTA
VALOR
R$ 45,00
VISA **4821`,
  { total: 4500, data: '2026-12-22', forma: 'debito' }],

  'Pix na maquininha': [`
VIA CLIENTE
PADARIA DO LARGO
CNPJ: ${CNPJ}
23/12/2026 08:00
PIX
VALOR R$ 12,50`,
  { total: 1250, forma: 'pix' }],

  'saldo do cartão-refeição não é o valor': [`
VIA CLIENTE
PADARIA DO LARGO
CNPJ: ${CNPJ}
23/12/2026 08:00
ALELO REFEICAO
VALOR R$ 32,50
SALDO DISPONIVEL R$ 210,00
****1111`,
  { total: 3250 }],

  'nota e comprovante com valores diferentes na mesma foto': [`
        HOTEL MONTANHA AZUL LTDA
     CNPJ: ${CNPJ}
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
Valor Total R$                          250,00
Cartao de Credito                       250,00
NFC-e n 000012345 Serie 001 23/12/2026 10:30
Getnet     Via Cliente     VISA
23/12/26 10:20     **** 4821
HOTEL MONTANHA AZUL
CREDITO A VISTA                      R$ 262,00
AUT:123456                       TERM:00012345`,
  { pergunta: ['total'], opcoes: [26200, 25000], data: '2026-12-23' }],

  'estorno mostra o que leu, mas não preenche o valor': [`
stone                  VIA CLIENTE
LOJA DO PEDAL LTDA
CNPJ: ${CNPJ}
23/12/2026 - 08:10
CANCELAMENTO DE COMPRA
CREDITO               R$ 299,90
ELO - ****4821`,
  { compraFeita: false, pergunta: ['total'], opcoes: [29990], data: '2026-12-23', loja: 'Loja do Pedal' }],

  'conta de mesa ainda não foi paga': [`
        CONFERENCIA DE MESA
 RESTAURANTE SOL E MAR
Mesa 12          23/12/2026 13:10
Subtotal                    180,00
Servico 10%                  18,00
Total                       198,00`,
  { compraFeita: false, pergunta: ['total'], opcoes: [19800] }],

  'corrida que virou a meia-noite tem duas datas': [`
22dedez.de2026
Total                              R$ 28,40
Pagamentos
Visa ••••4821                      R$ 28,40
23/12/202600:30`,
  { total: 2840, pergunta: ['data'] }],

  'recibo de aplicativo com créditos': [`
23 de dez. de 2026
21:00
Total                              R$ 28,40
R$ 2,84
Creditos ganhos
Preco da viagem                    R$ 28,90
Taxa de intermediacao               R$ 1,00
Custo fixo                          R$ 2,00
Creditos do clube                  -R$ 3,50
Pagamentos
Mastercard Credit ••••4821         R$ 28,40
23/12/2026 21:40`,
  { documento: 'aplicativo', total: 2840, data: '2026-12-23', pergunta: ['loja', 'parcelas'] }],

  '"VALOR 52,90" em um trecho só: o R é da palavra': [`
              REDE
         VIA CLIENTE
CASA DAS TINTAS SAO JORGE
${CNPJ}
COMPROV 123456789   VALOR 52,90
23.12.26-19:30:00      TERM:PV123456
CREDITO A VISTA`,
  { total: 5290, parcelas: 1 }],

  'gorjeta na maquininha: vale o total, então pergunta': [`
CIELO
VIA CLIENTE
CANTINA DA NONA
CNPJ ${CNPJ}
22/12/26 22:00
CREDITO A VISTA
VALOR DA COMPRA                          100,00
GORJETA                                   10,00
TOTAL                                    110,00`,
  { pergunta: ['total'], data: '2026-12-22' }],

  'total em dólar na mesma linha': [`
 LOJA FRANCA AEROPORTO LTDA
 CNPJ: ${CNPJ}
20/12/2026 05:40
TOTAL R$ 250,80   US$ 45,60`,
  { pergunta: ['total'], opcoes: [25080, 4560] }],

  'milhar sem o ponto não perde o 1': [`
 MOVEIS HORIZONTE SA
 CNPJ: ${CNPJ}
18/12/2026 16:00
TOTAL R$ 1 234,56
CREDITO 1 234,56`,
  { pergunta: ['total'] }],

  'conta de restaurante: a pagar com o serviço': [`
 CANTINA DA NONA
 CNPJ: ${CNPJ}
MESA 12   22/12/2026 21:40
TOTAL                           180,00
SERVICO OPCIONAL (10%)           18,00
A PAGAR                         198,00`,
  { total: 19800, confirmado: true }],

  'venda não aprovada': [`
stone
VIA CLIENTE
CNPJ: ${CNPJ}
23/12/2026 18:30
CREDITO                               R$ 128,40
TRANSACAO NAO APROVADA`,
  { compraFeita: false, pergunta: ['total'], opcoes: [12840] }],

  'Rua Boa Vista não é pagamento à vista': [`
        POSTO ESTRADA NOVA LTDA
 CNPJ ${CNPJ}
 RUA BOA VISTA, 120 - CENTRO
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
VALOR TOTAL R$                        150,00
Cartao de Credito                     150,00
NFC-e n 000012345 Serie 001 23/12/2026 15:45:00`,
  { total: 15000, pergunta: ['parcelas'] }],

  'propaganda de parcelamento não é o parcelamento da compra': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ ${CNPJ}
23/12/2026 10:10
TOTAL R$                              150,00
CARTAO DE CREDITO                     150,00
PARCELE SUAS COMPRAS EM ATE 10X SEM JUROS`,
  { total: 15000, pergunta: ['parcelas'] }],

  'parcela 1 de 5': [`
STONE
VIA CLIENTE
CNPJ: ${CNPJ}
CREDITO PARCELADO EM 22/12/2026 08:00   R$ 500,00
PARCELA 1 DE 5                          R$ 100,00`,
  { total: 50000, parcelas: 5 }],

  'nota mal lida, com cartão da loja: palavras coladas e vírgula perdida': [`
CNPJ ${CNPJ}   FERRAGENS
I TINTAS BOA ESQUINA SA
DOCUNTETOAKI COIs UMID OFR ELETRÖi1CA
001 12345 PARAFUSO M6   1 UN   148,05   14,80   133,25
QTD. TOTAL DEITENS   001
VAL OR TOTAL R$   148 05
Descant as RS   -14,80
VAL ORAPAGAR RS   133,25
FORHA DE PAGAMEENTO   Valar Pago
Cara iaLoja (Private L abel)   133, 25
Consulte pefa Chave de Acesso em
NFCe 000012345 Série 001 5-12-26 20:30:00`,
  { documento: 'nota', total: 13325, confirmado: true, data: '2026-12-05', loja: 'Ferragens e Tintas Boa Esquina', forma: 'outra' }],

  'data antiga, com o mês em um algarismo: oferece em vez de sumir': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ ${CNPJ}
TOTAL R$   45,00
NFCe 000012345 Série 001 15-9-26 20:30:00`,
  { total: 4500, pergunta: ['data'] }],

  'convênio com segunda via: vale o "a pagar", e o débito é na folha': [`
9VIID
rRÖr1CA
Mercado Boa Esquina- Filial 12
MeAar
CNP J: 11.222,333/00 01-81   VI Total
Doc. Auxiliar da Nota Fiscal de ConsUN idor Eletronica   133,25
12345 SABONETE 90G   1 UN   52,30   14,80
Desconto:   10%   5,23   47,07
Qtde. total de i tens   1
Valor total R$   52,30
Desconto R$   5,23
Valor a Prgar R$   47,07
FORMA PAGAMENTO   VALOR PAGO RS
CONVENIO   47,07
Data de Enissau 18/12/2026 09:30:00
io VIA
Reconheco o valor do presente comprovante e autorizo o
debito em minha folha de pagamento, conforme
Valur R$ 47,07
Tatal R$ 47,07`,
  { documento: 'nota', total: 4707, confirmado: true, data: '2026-12-18', loja: 'Mercado Boa Esquina', cnpj: '11222333000181', forma: 'convenio', pergunta: ['parcelas'] }],

  'papel curvo: os valores subiram uma linha, mas o pago confirma': [`
Mercado Boa Esquina- Filial 12
CNPJ: 11.222,3|3/00 01-81
Doc. Auxiliar da Nota Fiscal de Consumidor Eletronica
Qtde. total de itens   52,30
Valor total Rs   5,23
Desconto R$
47,07
Valor a Pagar R$
FORMA PAGAMENTO   VALOR PAGO RS
Cartao de Credito   47,07
Tatal R$ 47,07`,
  { total: 4707, confirmado: false, loja: 'Mercado Boa Esquina', forma: 'credito' }],

  'vale-alimentação não é cartão de crédito': [`
Utde. tota) de itens   35
UETOr totai R$   1184,30
DESCOntO total RS   34,10
1150.20
FORMA DE PAGAHENTG   UALOR PAGO R$
Uale Aiinentecau   1150,20
HFC-e n9: 000012345 Serie: 001 22/12/2026 19:30:00
PECA JA O SEU CARTAO DE CREDITO`,
  { total: 115020, confirmado: true, data: '2026-12-22', forma: 'vale', pergunta: ['loja', 'parcelas'] }],

  'ordem de serviço já paga: nome só no alto, sem CNPJ': [`
RELOJOARIA DO LARGO
RUA DAS ACACIAS, 120
Ordem de Servico: 0000001234
Data da Abertura: 21/12/2026
Previsão de Entrega: 15/01/2027
Valor Total: 170,00   Valor a Pagar: 0,00
Data   Valor   Observações
21/12/2026   170,00
Total em Adiantamentos:   170,00
Condição de pagamento: CARTAO CREDITO`,
  { total: 17000, data: '2026-12-21', loja: 'Relojoaria do Largo', forma: 'credito', pergunta: ['parcelas'] }],

  'papel curvo: os valores subiram uma linha, e a parcela ficou maior que a venda': [`
VIA CLIENTE
LOJA DO PEDAL
CNPJ: ${CNPJ}
22/12/2026 14:20
CREDITO PARCELADO LOJA 6X
VALOR:
6 PARCELAS DE                                600,00
                                             100,00`,
  { documento: 'maquininha', pergunta: ['total'], opcoes: [10000, 60000] }],

  'papel curvo: o valor de um item foi parar no total, e o do total, na linha de baixo': [`
PADARIA PAO DOURADO
23/12/2026 07:12
10 PAO FRANCES                                12,00
1 QUEIJO MINAS
TOTAL                                         11,50
OBRIGADO E VOLTE SEMPRE                       23,50`,
  { pergunta: ['total'], opcoes: [1150, 1200, 2350] }],

  'papel curvo: de duas notas, só uma ficou com o total na linha': [`
PADARIA DO LARGO
TOTAL R$
                                              29,90
CARTAO DE CREDITO
                                              29,90
LIVRARIA PAGINA DOIS
TOTAL R$                                      45,00
CARTAO DE CREDITO                             45,00`,
  { pergunta: ['total'], opcoes: [4500, 2990] }],

  'duas notas lado a lado, uma mais alta que a outra': [`
PADARIA DO LARGO                     LIVRARIA PAGINA DOIS
TOTAL R$           29,90             TOTAL R$
                                                        45,00
CARTAO DE CREDITO  29,90             CARTAO DE CREDITO
                                                        45,00`,
  { pergunta: ['total'], opcoes: [2990, 4500] }],

  'período de sorteio não dá a data da compra': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ ${CNPJ}
VALOR TOTAL R$                               154,00
CARTAO DE CREDITO                            154,00
COMPRE DE 01/12/2026 A 31/12/2026 E CONCORRA`,
  { total: 15400, pergunta: ['data'] }],

  'maquininha sem CNPJ: o nome vem antes do endereço, e as parcelas em "3x de"': [`
mercado pago
VIA CLIENTE
LOJA DO PEDAL
Rua das Acacias 120 - Santos - SP
22/12/2026 15:20
Credito
3x de R$ 50,00
Total   R$ 150,00`,
  { documento: 'maquininha', total: 15000, loja: 'Loja do Pedal', parcelas: 3, forma: 'credito' }],

  'parcelas em "6x R$" na linha de baixo, e a conta dá o total': [`
mercado pago
VIA CLIENTE
21/12/2026 13:30
Credito parcelado
6x R$ 45,35
Total   R$ 272,10
LOJA DO PEDAL
CNPJ: ${CNPJ}`,
  { documento: 'maquininha', total: 27210, parcelas: 6, forma: 'credito' }],

  '"6x R$" que não dá o total pode ser juros: pergunta': [`
mercado pago
VIA CLIENTE
21/12/2026 13:30
Credito parcelado
6x R$ 45,35
Total   R$ 300,00
LOJA DO PEDAL
CNPJ: ${CNPJ}`,
  { documento: 'maquininha', pergunta: ['parcelas'] }],

  'parcelado na maquininha, sem a palavra crédito': [`
REDE
VISA
LOJA DO PEDAL
CNPJ: ${CNPJ}
19.12.26-15:00:00   VIA CLIENTE
PARCELADO LOJA EM 04X
VALOR   R$ 1.120,40
04 PARCELAS DE   R$ 280,10`,
  { documento: 'maquininha', total: 112040, parcelas: 4, forma: 'credito' }],

  'data por extenso com a hora ao lado não é valor': [`
mercado pago
Via do cliente
21 dez 2026, 13:30
R$ 64,00
Credito a vista
LOJA DO PEDAL
CNPJ: ${CNPJ}`,
  { documento: 'maquininha', total: 6400, parcelas: 1, forma: 'credito' }],

  'via da loja, com a borda de outra nota em cima': [`
Consulte pela Chave de Acesso em
stone   VIA DA LOJA
LOJA DO PEDAL LTDA
CNPJ: ${CNPJ}
22/12/2026 - 08:00
CREDITO PARC LOJA   R$ 84,00
QTD PARC:   2
VL PARC:   42,00`,
  { documento: 'maquininha', total: 8400, loja: 'Loja do Pedal', parcelas: 2, forma: 'credito' }],

  'sem CNPJ, a marca da maquininha não é a loja': [`
Cielo S.A.
VIA CLIENTE
22/12/2026 13:10
CREDITO A VISTA   38,00`,
  { total: 3800, parcelas: 1, pergunta: ['loja'] }],

  'sem CNPJ, bairro acima da cidade não é a loja': [`
JARDIM EUROPA
SANTOS - SP
VIA CLIENTE
22/12/2026 13:10
CREDITO A VISTA   38,00`,
  { total: 3800, pergunta: ['loja'] }],

  'cartão-refeição: o saldo não entra na conta': [`
cielo   VIA CLIENTE
CANTINA DA NONA
CNPJ: ${CNPJ}
22/12/26 12:15
ALELO REFEICAO   38,50
SALDO DISPONIVEL   412,10`,
  { total: 3850, loja: 'Cantina da Nona' }],

  'crédito e vale na mesma nota: uma parte vai para a fatura': [`
 LOJA 3 IRMAOS LTDA
 CNPJ: ${CNPJ}
VALOR TOTAL R$   150,00
FORMA DE PAGAMENTO   VALOR PAGO R$
VALE ALIMENTACAO   50,00
CARTAO DE CREDITO   10000
 NFC-e No 000123456 Serie 001 22/12/2026 18:30:00`,
  { pergunta: ['total'], loja: 'Loja 3 Irmaos', forma: 'credito' }],

  'Crédito Loja é o crediário, não o cartão': [`
 LOJA VENTO SUL
 CNPJ: ${CNPJ}
22/12/2026 18:30
VALOR TOTAL R$   62,70
FORMA DE PAGAMENTO   VALOR PAGO R$
CREDITO LOJA   62,70`,
  { total: 6270, forma: 'outra' }],

  '"Crédito/Débito" não diz qual foi': [`
 LOJA VENTO SUL
 CNPJ: ${CNPJ}
22/12/2026 18:30
VALOR TOTAL R$   62,70
FORMA DE PAGAMENTO   VALOR PAGO R$
CARTAO CREDITO/DEBITO   62,70`,
  { total: 6270, forma: null }],

  'débito, com o limite do cartão de crédito na propaganda': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${CNPJ}
22/12/2026 18:30
VALOR TOTAL R$   62,70
CARTAO DE DEBITO   62,70
PECA SEU CARTAO DE CREDITO COM LIMITE DE R$ 500,00`,
  { total: 6270, forma: 'debito' }],

  'parcela e imposto embaixo do cartão não são outro pagamento': [`
 LOJA VENTO SUL
 CNPJ: ${CNPJ}
VALOR TOTAL R$   299,70
FORMA DE PAGAMENTO   VALOR PAGO R$
CARTAO DE CREDITO   299,70
PARCELADO EM 3X DE R$ 99,90
CARGA TRIBUTARIA   14,21
 NFC-e No 000123456 Serie 001 22/12/2026 18:30:00`,
  { total: 29970, confirmado: true, parcelas: 3, forma: 'credito' }],

  'forma dita no título: embaixo vem a conta, não o pagamento': [`
 CANTINA DA NONA
 CNPJ: ${CNPJ}
MESA 12   22/12/2026 21:40
FORMA DE PAGAMENTO: CARTAO DE CREDITO
CONSUMO   180,00
SERVICO 10%   18,00
TOTAL   198,00`,
  { total: 19800, forma: 'credito' }],

  'forma dita no título e um vale entre os produtos': [`
 LOJA VENTO SUL
 CNPJ: ${CNPJ}
PEDIDO 12   22/12/2026 16:40
FORMA DE PAGAMENTO: CREDITO
CARTAO VALE PRESENTE   100,00
CAMISETA M   34,90
TOTAL   134,90`,
  { pergunta: ['total'], opcoes: [13490, 10000], forma: 'credito' }],

  'em dinheiro, o "total pago" é o que a pessoa entregou': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${CNPJ}
22/12/2026 18:30
VALOR A PAGAR R$   62.7
DINHEIRO   100,00
TOTAL PAGO R$   100,00`,
  { pergunta: ['total'], forma: 'dinheiro' }],

  '"a pagar" ilegível, e o comprovante cobra o serviço': [`
 CANTINA DA NONA LTDA
 CNPJ: ${CNPJ}
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
VALOR TOTAL R$   180,00
VALOR A PAGAR R$
FORMA DE PAGAMENTO   VALOR PAGO R$
CARTAO DE CREDITO   180,00
 NFC-e No 000123456 Serie 001 22/12/2026 21:40:00
Getnet   Via Cliente   VISA
CREDITO A VISTA   R$ 198,00`,
  { pergunta: ['total'], opcoes: [18000, 19800] }],

  'sinal já pago: o que falta não é o preço da compra': [`
 RELOJOARIA DO LARGO
 CNPJ: ${CNPJ}
22/12/2026 15:40
VALOR TOTAL   300,00
SINAL   100,00
VALOR A PAGAR   200,00`,
  { pergunta: ['total'], opcoes: [20000, 30000] }],

  'vale com troco zero e propaganda de cartão': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${CNPJ}
VALOR TOTAL R$   62,70
FORMA DE PAGAMENTO   VALOR PAGO R$
VALE ALIMENTACAO   62,70
Troco R$   0,00
 NFC-e No 000123456 Serie 001 22/12/2026 18:30:00
NO CARTAO DE CREDITO TUDO EM 3X`,
  { total: 6270, forma: 'vale' }],

  'pagamento de nome desconhecido: a propaganda não responde por ele': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${CNPJ}
22/12/2026 18:30
VALOR TOTAL R$   62,70
FORMA DE PAGAMENTO   VALOR PAGO R$
OUTROS   62,70
TEMOS CARTAO DE CREDITO PROPRIO`,
  { total: 6270, forma: null }],

  'débito em loja com "crédito" no nome, sem a vírgula do valor': [`
stone   VIA CLIENTE
CASA DO CREDITO MOVEIS
CNPJ: ${CNPJ}
22/12/2026 - 08:00
DEBITO A VISTA   R$ 45 00`,
  { pergunta: ['total', 'loja'], forma: null }],

  'o comprovante sem a vírgula ainda desmente a nota': [`
 CANTINA DA NONA LTDA
 CNPJ: ${CNPJ}
 Documento Auxiliar da Nota Fiscal de Consumidor Eletronica
VALOR TOTAL R$   180,00
FORMA DE PAGAMENTO   VALOR PAGO R$
CARTAO DE CREDITO   180,00
 NFC-e No 000123456 Serie 001 22/12/2026 21:40:00
Getnet   Via Cliente   VISA
CREDITO A VISTA   R$ 198 00`,
  { pergunta: ['total'], opcoes: [19800, 18000], parcelas: 1 }],

  'cartão e código na linha do crédito não são valor sem vírgula': [`
REDE
VIA CLIENTE
LOJA DO PEDAL
CNPJ: ${CNPJ}
22.12.26-19:30:00
VISA CREDITO 4821
CREDITO A VISTA   CV: 123456
CREDITO AUTORIZACAO 004512
VALOR:   57,00`,
  { total: 5700, parcelas: 1, forma: 'credito', loja: 'Loja do Pedal' }],

  'pedido com "via cliente": o total é antes do desconto': [`
 LOJA VENTO SUL
 CNPJ: ${CNPJ}
PEDIDO 4512   1a VIA CLIENTE
22/12/2026 16:40
TOTAL   69,80
DESCONTO   5,00
LIQUIDO   64,80
CARTAO DE CREDITO`,
  { pergunta: ['total'], opcoes: [6980, 6480] }],

  'o pagamento de outra nota, na borda de cima, não é a loja': [`
OPERADOR: JOANA
DINHEIRO   20,00
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${CNPJ}
22/12/2026 18:30
VALOR TOTAL R$   62,70`,
  { loja: 'Mercado Boa Esquina', pergunta: ['total'] }],

  'sem CNPJ, slogan em cima da rua não é a loja': [`
O MELHOR PAO DA CIDADE
RUA DAS ACACIAS 120
22/12/2026 07:10
CREDITO A VISTA   12,00
TOTAL R$   12,00`,
  { total: 1200, pergunta: ['loja'] }],

  'papel curvo: cada valor subiu uma linha, e a taxa parou no "a pagar"': [`
 MERCADO BOA ESQUINA LTDA
 CNPJ: ${CNPJ}
22/12/2026 18:30
VALOR TOTAL R$
62,70
DESCONTO R$   62,70
ACRESCIMO R$   1,00
VALOR A PAGAR R$   5,00
FORMA DE PAGAMENTO   66,70
CARTAO DE CREDITO   VALOR PAGO R$
66,70`,
  { pergunta: ['total'], opcoes: [500, 6270, 6670] }],

  'desconto maior que o total ainda bate com o subtotal': [`
 LOJA VENTO SUL
 CNPJ: ${CNPJ}
22/12/2026 18:30
SUBTOTAL   100,00
DESCONTO   70,00
TOTAL   30,00`,
  { total: 3000, confirmado: true }],

  'preço do quilo maior que o total': [`
 CANTINA DA NONA
 CNPJ: ${CNPJ}
22/12/2026 12:22
PRECO DO KG   79,90
PESO KG   0,450
TOTAL   35,95`,
  { total: 3595, confirmado: false }],

  'venda negada, com outro papel ao lado na mesma linha': [`
cielo   VIA CLIENTE
LOJA DO PEDAL
CNPJ: ${CNPJ}
22/12/26 18:30
TRANSACAO NEGADA   RECIBO DE OUTRA LOJA DA RUA
CREDITO A VISTA   57,00`,
  { compraFeita: false, pergunta: ['total'], opcoes: [5700] }],

  'com desconto e taxa, um deles sozinho não prova o "a pagar"': [`
 CANTINA DA NONA
 CNPJ: ${CNPJ}
22/12/2026 21:40
TOTAL   100,00
DESCONTO   10,00
TAXA   9,00
A PAGAR   90,00`,
  { pergunta: ['total'], opcoes: [9000, 10000] }],
};

function conferir(nota: NotaLida, { pergunta = [], opcoes, confirmado, documento, compraFeita, forma, cnpj, ...campos }: Esperado) {
  for (const [campo, valor] of Object.entries(campos)) expect(nota[campo as 'total'], campo).toMatchObject({ valor });
  for (const campo of pergunta) expect(nota[campo].valor, campo).toBeNull();
  if (opcoes) expect(nota.total).toMatchObject({ candidatos: opcoes });
  for (const [campo, valor] of Object.entries({ documento, compraFeita, forma, cnpj })) {
    if (valor !== undefined) expect(nota[campo as 'cnpj'], campo).toBe(valor);
  }
  if (confirmado !== undefined) expect(nota.total).toMatchObject({ confirmado });
}

describe('lê o papel', () => {
  it.each(Object.entries(casos))('%s', (_nome, [texto, esperado]) => conferir(lerNota(papel(texto), HOJE), esperado));

  it.each([-12, -6, -2, 0, 2, 6, 12, 90, 177, 183, 270])('com o papel girado %i°', (graus) => {
    for (const [texto, esperado] of Object.values(casos)) conferir(lerNota(papel(texto, graus), HOJE), esperado);
  });
});

describe('nunca quebra nem inventa', () => {
  it('data impressa uma vez não vale como confirmada', () => {
    expect(lerNota(papel('PASTELARIA DO ZE\n15/12/2026 13:10\nTOTAL R$ 38,00'), HOJE).data).toMatchObject({ valor: '2026-12-15', confirmado: false });
  });

  it.each(['l8/12/2026 20:30:00', '1 8/12/2026 20:30:00', 'PDV 3.12.26 20:30'])('"%s" não é dia 8 nem dia 3', (linha) => {
    expect(lerNota(papel(`PASTELARIA DO ZE\n${linha}\nTOTAL R$ 38,00`), HOJE).data.valor).toBeNull();
  });

  const pagoCom = (texto: string) => lerNota(papel(`MERCADO BOA ESQUINA\n${texto}`), HOJE).forma;
  const naNota = (linha: string, depois = '') => pagoCom(`NFC-e 000012345 22/12/2026\nVALOR TOTAL R$   62,70\nFORMA DE PAGAMENTO   VALOR PAGO R$\n${linha}   62,70\n${depois}`);
  const naMaquininha = (texto: string) => pagoCom(`cielo   VIA CLIENTE\n22/12/2026 14:20\nVISA   ************4821\n${texto}\nVALOR   62,70`);

  it.each(['Valor aprox. dos tributos R$   5,12', 'Federal R$   3,10', 'CARGA TRIBUTARIA   14,21', 'VOCE ECONOMIZOU R$   3,00', 'Troco R$   0,00'])(
    'o que vem depois do pagamento não esconde a forma: %s', (depois) => {
      expect([naNota('VALE ALIMENTACAO', depois), naNota('CONVENIO', depois), naNota('CREDIARIO', depois)]).toEqual(['vale', 'convenio', 'outra']);
    });

  it.each([
    ['ALELO', 'vale'], ['Ticket Restaurante', 'vale'], ['VR Beneficios', 'vale'], ['Vale Presente', 'outra'], ['Vale Combustivel', 'outra'],
    ['Pagamento Instantaneo', 'pix'],
  ])('na nota, %s é %s', (linha, forma) => expect(naNota(linha)).toBe(forma));

  it.each([
    ['ELO REFEICAO', 'vale'], ['TICKET RESTAURANTE', 'vale'], ['ALELO REFEICAO\nPAGUE TAMBEM COM PIX', 'vale'], ['DEBITO A VISTA\nPAGUE COM PIX', 'debito'],
    ['SABOR DO SUL ALIMENTACAO LTDA\nPARCELADO LOJA EM 03X', 'credito'], ['SABOR DO SUL ALIMENTACAO LTDA', null], ['REFEICAO KG 0,450 X 80,00', null],
  ])('na maquininha, %s é %s', (texto, forma) => expect(naMaquininha(texto)).toBe(forma));

  it('o final do cartão não é o do telefone, o do CPF nem o "consumidor final"', () => {
    const final = (linha: string) => lerNota(papel(`MERCADO BOA ESQUINA\n${linha}\nTOTAL   62,70`), HOJE).finalDoCartao;
    expect(['CONSUMIDOR FINAL (0001)', 'CLIENTE CLUBE: (11) *****7788', 'CPF CONSUMIDOR: *******4725'].map(final)).toEqual([null, null, null]);
    expect(['VIA CLIENTE   VISA ****4821', 'Visa final 4821', '555555XXXXXX4821'].map(final)).toEqual(['4821', '4821', '4821']);
  });

  it.each([['ÓTICA DO LARGO', 'Ótica do Largo'], ['ÁGUA VIVA LTDA', 'Água Viva'], ['NOME: FULANA DE TAL\nPET SHOP AMIGO LTDA', 'Pet Shop Amigo']])(
    'nome da loja em "%s"', (alto, loja) => expect(lerNota(papel(`${alto}\nCNPJ: ${CNPJ}\nTOTAL   62,70`), HOJE).loja).toMatchObject({ valor: loja }));

  it('sem texto, pergunta tudo', () => {
    const nota = lerNota([], HOJE);
    expect([nota.total, nota.data, nota.loja, nota.parcelas].map((l) => l.valor)).toEqual([null, null, null, null]);
    expect(nota.cnpj).toBeNull();
  });

  it('total é sempre um inteiro positivo, mesmo com o texto estragado', () => {
    let semente = 7;
    const sorteio = (ate: number) => { semente = (semente * 48271) % 2147483647; return semente % ate; };
    for (const [texto] of Object.values(casos)) {
      for (let rodada = 0; rodada < 15; rodada++) {
        const estragado = [...texto].map((c) => (c !== '\n' && sorteio(12) === 0 ? 'O0lI1S5B8,. |-R$X'[sorteio(17)]! : c)).join('');
        const { total } = lerNota(papel(estragado), HOJE);
        for (const v of total.valor === null ? total.candidatos : [total.valor]) {
          expect(Number.isSafeInteger(v) && v > 0, `${v} em ${estragado}`).toBe(true);
        }
      }
    }
  });
});

describe('fileiras', () => {
  const linha = (texto: string, x: number, y: number): LinhaLida =>
    ({ texto, cantos: [[x, y], [x + texto.length * 12, y], [x + texto.length * 12, y + 24], [x, y + 24]] });

  it('junta o rótulo ao valor que está longe, na mesma altura', () => {
    expect(emFileiras([linha('62,70', 600, 34), linha('Valor a Pagar', 0, 30), linha('67,70', 600, 0), linha('Valor total', 0, 2)]))
      .toEqual(['Valor total   67,70', 'Valor a Pagar   62,70']);
  });

  it('nome quebrado em duas linhas não divide a linha dos valores', () => {
    const nome = [linha('OLEO DIESEL', 100, 0), linha('S10 ADITIVADO', 100, 26)];
    const valores = [linha('000005', 0, 12.5), linha('50,100', 400, 11.5), linha('8,00', 600, 12.5), linha('400,80', 800, 11.5)];
    expect(emFileiras([...nome, ...valores])).toEqual(['OLEO DIESEL', '000005   50,100   8,00   400,80', 'S10 ADITIVADO']);
  });

  it('não põe na mesma linha dois textos um em cima do outro', () => {
    expect(emFileiras([linha('Desconto', 0, 0), linha('Valor a Pagar', 0, 11), linha('62,70', 600, 10)]))
      .toEqual(['Desconto', 'Valor a Pagar   62,70']);
  });

  const [NOTA] = casos['nota com desconto, paga no crédito']!;
  const LISO = emFileiras(papel(NOTA, 0));
  const doMeio = (x: number) => x / 325 - 1;
  const tortos: Record<string, (x: number, y: number) => [number, number]> = {
    'curvo, com as bordas para baixo': (x, y) => [x, y + 25 * doMeio(x) ** 2],
    'curvo, com as bordas para cima': (x, y) => [x, y - 25 * doMeio(x) ** 2],
    'fotografado de lado, com as linhas em leque': (x, y) => [x, y + 35 * doMeio(x) * (y / 300 - 1)],
    'mais curvo embaixo do que em cima': (x, y) => [x, y + 25 * doMeio(x) ** 2 * (y / 300)],
  };
  it.each(Object.entries(tortos))('mantém cada valor na linha do nome em papel %s', (_nome, entortar) => {
    for (const graus of [0, 5, 90, 183]) {
      const linhas = papel(NOTA, graus, entortar);
      expect(emFileiras(linhas)).toEqual(LISO);
      expect(lerNota(linhas, HOJE).total).toMatchObject({ valor: 6270, confirmado: true });
    }
  });

  it('caixa torta e outro papel na foto não entortam as linhas', () => {
    const torta = papel(NOTA, 0).map((l) => (l.texto.startsWith('Rua das Acacias')
      ? { ...l, cantos: l.cantos.map(([x, y]) => [x, y + x / 12 - 25]) as LinhaLida['cantos'] } : l));
    const outroPapel = papel('RECIBO DE OUTRA LOJA\nTROCAS EM ATE 30 DIAS', 0, (x, y) => [900 - y, x]);
    const juntos = emFileiras([...torta, ...outroPapel]).filter((f) => !/RECIBO|TROCAS/.test(f));
    expect(juntos).toEqual(expect.arrayContaining(LISO.filter((f) => /R\$/.test(f))));
  });

  it('separa o quarto de volta da inclinação', () => {
    const texto = 'primeira linha\nsegunda linha\nterceira linha\nquarta linha';
    for (const [graus, quarto, resto] of [[3, 0, 3], [-3, 0, -3], [93, 90, 3], [177, 180, -3], [-178, 180, 2], [268, 270, -2]] as const) {
      const giro = giroDoPapel(papel(texto, graus));
      expect(giro.quarto).toBe(quarto);
      expect(giro.resto).toBeCloseTo(resto, 5);
    }
  });
});

describe('chave de acesso e CNPJ', () => {
  it('confere os dígitos verificadores', () => {
    expect(cnpjValido('11222333000181')).toBe(true);
    expect(cnpjValido('99AB8777000177')).toBe(true);
    expect(cnpjValido('11222333000182')).toBe(false);
    expect(cnpjValido('00000000000000')).toBe(false);
  });
  it('tira da chave o CNPJ e o mês', () => {
    expect(lerChave(CHAVE)).toEqual({ cnpj: '11222333000181', mes: '2026-12', modelo: 'NFC-e' });
    expect(lerChave(CHAVE.replace('2360', '2361'))).toBeNull();
    expect(lerChave('123')).toBeNull();
  });
});
