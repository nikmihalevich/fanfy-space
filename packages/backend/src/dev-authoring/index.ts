import { readServerConfiguration } from '../infrastructure/server-configuration.js';
import type { CreationInput } from '@fanfy/api-contracts/authoring';

export function devFirstChapterEnabled() {
  return (
    readServerConfiguration().stage || process.env.FNF_DEV_FIRST_CHAPTER === '1'
  );
}

export async function preparedFirstChapter(
  input: Pick<CreationInput, 'language'>,
  continuation?: {
    instructions: string;
    chapterNumber: number;
    kind?: 'continuation' | 'rewrite';
    baseText?: string;
  },
) {
  const paragraphs = {
    ru: 'Утром город проснулся непривычно тихим. На столе лежало письмо без подписи, а за окном начиналась дорога, которой вчера ещё не было.',
    en: 'That morning the city woke in unusual silence. An unsigned letter lay on the table, and outside the window a road had appeared where none had been the day before.',
    es: 'Aquella mañana la ciudad despertó en un silencio extraño. Sobre la mesa había una carta sin firma, y tras la ventana comenzaba un camino que el día anterior no existía.',
    'pt-BR':
      'Naquela manhã, a cidade acordou em um silêncio incomum. Sobre a mesa havia uma carta sem assinatura, e do lado de fora surgira uma estrada que não existia no dia anterior.',
  };
  // Подготовленный текст, а не промпт или попытка имитировать вызов ИИ.
  if (!continuation) return paragraphs[input.language];
  if (continuation.kind === 'rewrite') {
    const rewritten = {
      ru: 'Письмо нашлось не на столе, а под дверью. Оно было адресовано человеку, которого в городе никто не помнил. В тот же миг за окном погас свет старого маяка.',
      en: 'The letter was found under the door, not on the table. It was addressed to someone nobody in town remembered. At that moment, the old lighthouse went dark.',
      es: 'La carta apareció bajo la puerta, no sobre la mesa. Iba dirigida a alguien a quien nadie recordaba. En ese instante se apagó la luz del viejo faro.',
      'pt-BR':
        'A carta apareceu debaixo da porta, não sobre a mesa. Era dirigida a alguém de quem ninguém se lembrava. Naquele instante, o velho farol se apagou.',
    };
    return rewritten[input.language];
  }
  const next = {
    ru: 'За поворотом дорога привела к старому маяку. В его окне мелькнул свет: кто-то уже ждал гостя и знал, что письмо наконец прочитано.',
    en: 'Beyond the bend, the road led to an old lighthouse. A light flashed in its window: someone was waiting and knew the letter had finally been read.',
    es: 'Tras la curva, el camino condujo a un viejo faro. Una luz brilló en su ventana: alguien esperaba y sabía que la carta por fin había sido leída.',
    'pt-BR':
      'Depois da curva, a estrada levou a um velho farol. Uma luz brilhou na janela: alguém esperava e sabia que a carta finalmente fora lida.',
  };
  return next[input.language];
}
