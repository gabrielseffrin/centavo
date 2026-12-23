import { describe, expect, it } from 'vitest';
import { achados, achadosNoArquivo, arquivoProibido } from '../ferramentas/sem-dados-pessoais.mjs';

// Os exemplos são montados aos pedaços: escritos inteiros, a própria trava barraria este arquivo.
const junta = (...partes: string[]) => partes.join('');
const motivos = (texto: string, termos?: string[]) => achados(texto, termos).map((a) => a.motivo);

describe('barra', () => {
  it.each([
    ['e-mail', junta('fulana', '@', 'provedor.com.br')],
    ['CPF', junta('111.444', '.777-35')],
    ['CPF', junta('111444', '77735')],
    ['CNPJ', junta('12.345.678', '/0001-95')],
    ['CNPJ', junta('12345678', '000195')],
    ['CNPJ', junta('12345678', '/0001-95')],
    ['telefone', junta('(11) 91234', '-5678')],
    ['telefone', junta('wa.me/55', '11912345678')],
    ['chave de nota', junta('3526 1212 3456 7800 0195 ', '6500 1000 0123 4514 0718 2361')],
    ['número de cartão', junta('4111 1111 ', '1111 1111')],
    ['número de cartão', junta('4111 1111 ', '1111 1111', '.')],
    ['chave secreta', junta('pluggy_', 'sk_abcdef123456')],
    ['chave secreta', junta('-----BEGIN RSA ', 'PRIVATE KEY-----')],
    ['senha ou chave no código', junta('clientSecret', ': "a1b2c3d4e5f6g7h8i9"')],
    ['senha ou chave no código', junta('PLUGGY_CLIENT_', 'SECRET=a1b2c3d4e5f6g7h8i9')],
    ['identificador', junta('0f8fad5b-d9cb-469f-', 'a165-70867728950e')],
    ['pasta deste computador', junta('/home', '/fulana/projeto')],
  ])('%s: %s', (motivo, texto) => {
    expect(motivos(`antes\n${texto}\ndepois`)).toContain(motivo);
    expect(achadosNoArquivo(Buffer.from(texto), []).map((a) => a.motivo)).toContain(motivo);
  });

  it('os termos de cada pessoa, em qualquer caixa, e diz a linha', () => {
    expect(achados('um\ndois Fulana tres', ['fulana'])).toEqual([{ motivo: 'termo pessoal', linha: 2 }]);
  });

  it('texto dentro de arquivo compilado, com um ou dois bytes por letra', () => {
    const email = junta('fulana', '@', 'provedor.com.br');
    for (const texto of [Buffer.from(email, 'latin1'), Buffer.from(email, 'utf16le'), Buffer.concat([Buffer.from([7]), Buffer.from(email, 'utf16le')])]) {
      expect(achadosNoArquivo(Buffer.concat([Buffer.from([0, 0]), texto, Buffer.from([0, 0])]), []).map((a) => a.motivo)).toContain('e-mail');
    }
  });

  it.each([
    ['CPF', junta('111.444', '.777-35')], ['CNPJ', junta('12.345.678', '/0001-95')], ['número de cartão', junta('4111 1111 ', '1111 1111')],
    ['chave de nota', junta('3526 1212 3456 7800 0195 ', '6500 1000 0123 4514 0718 2361')], ['identificador', junta('0f8fad5b-d9cb-469f-', 'a165-70867728950e')],
  ])('%s colado em outros textos no pacote compilado', (motivo, texto) => {
    expect(achadosNoArquivo(Buffer.from(`\0SalvarA${texto}Voltar\0`), []).map((a) => a.motivo)).toContain(motivo);
  });

  it.each(['centavo.jks', 'x/.env', '.env.local', 'notas/foto.jpg', 'tela.png', 'backup.centavo', 'leituras.pdf'])(
    'o arquivo %s', (nome) => expect(arquivoProibido(nome)).not.toBeNull());
});

describe('deixa passar', () => {
  it.each([
    'CNPJ: 11.222.333/0001-81', 'CPF: 529.982.247-25', '3526 1211 2223 3300 0181 6500 1000 0123 4514 0718 2360',
    'noreply@anthropic.com', '1+autor@users.noreply.github.com', 'git@github.com:autor/centavo.git', 'seta@2x.png',
    'https://github.com/user-attachments/assets/0f8fad5b-d9cb-469f-a165-70867728950e',
    '6ba7b810-9dad-11d1-80b4-00c04fd430c8', '(11) 99999-9999', '(11) *****7788',
    '************4821', '22/12/2026 14:20', 'R$ 1.234,56', 'senha: "curta"', '111.111.111-11',
  ])('%s', (texto) => expect(motivos(texto)).toEqual([]));

  it.each(['assets/icon.png', '.env.example', 'src/app/nota.tsx'])('o arquivo %s', (nome) => expect(arquivoProibido(nome)).toBeNull());
});
