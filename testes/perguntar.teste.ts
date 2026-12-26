import { describe, expect, it } from 'vitest';
import { lerPergunta, ouvirPerguntas, perguntar, responderPergunta } from '@/seguranca/perguntar';

describe('perguntar', () => {
  const pergunta = (titulo: string) => ({ titulo, texto: '', opcoes: ['Sim'] });

  it('mostra uma por vez e entrega a resposta', async () => {
    let vezes = 0;
    const parar = ouvirPerguntas(() => { vezes += 1; });
    const resposta = perguntar(pergunta('Um?'));
    expect(lerPergunta()?.titulo).toBe('Um?');
    responderPergunta('Sim');
    expect([await resposta, lerPergunta(), vezes]).toEqual(['Sim', null, 2]);
    parar();
  });
  it('trancar o app a leva embora, sem resposta', async () => {
    const resposta = perguntar(pergunta('Um?'));
    responderPergunta(null);
    responderPergunta('Sim');
    expect([await resposta, lerPergunta()]).toEqual([null, null]);
  });
  it('uma nova encerra a anterior', async () => {
    const [um, dois] = [perguntar(pergunta('Um?')), perguntar(pergunta('Dois?'))];
    expect([await um, lerPergunta()?.titulo]).toEqual([null, 'Dois?']);
    responderPergunta('Sim');
    expect(await dois).toBe('Sim');
  });
});
