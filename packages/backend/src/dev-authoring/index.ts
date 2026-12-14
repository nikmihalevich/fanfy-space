import { readLocalConfiguration } from '../infrastructure/local-configuration.js';
import type { CreationInput } from '@fanfy/api-contracts/authoring';

export function devFirstChapterEnabled() {
  readLocalConfiguration();
  return process.env.FNF_DEV_FIRST_CHAPTER === '1';
}

export async function preparedFirstChapter(input: CreationInput) {
  const paragraphs = {
    ru: 'Утром город проснулся непривычно тихим. На столе лежало письмо без подписи, а за окном начиналась дорога, которой вчера ещё не было.',
    en: 'That morning the city woke in unusual silence. An unsigned letter lay on the table, and outside the window a road had appeared where none had been the day before.',
    es: 'Aquella mañana la ciudad despertó en un silencio extraño. Sobre la mesa había una carta sin firma, y tras la ventana comenzaba un camino que el día anterior no existía.',
    'pt-BR':
      'Naquela manhã, a cidade acordou em um silêncio incomum. Sobre a mesa havia uma carta sem assinatura, e do lado de fora surgira uma estrada que não existia no dia anterior.',
  };
  // Подготовленный текст, а не промпт или попытка имитировать вызов ИИ.
  return paragraphs[input.language];
}
