import { routingIssues } from './routing-issues.js';
import type { AiReason } from '@fanfy/api-contracts/authoring';

export function outputReason(error: string | null) {
  switch (error) {
    case 'AI_TRUNCATED':
    case 'AI_EMPTY':
    case 'AI_REFUSED':
      return error;
    default:
      return null;
  }
}
export function failureReason(
  calls: { status: string; error: string | null }[],
): AiReason | null {
  for (const call of calls) {
    const reason = outputReason(call.error);
    if (reason) return reason;
  }
  if (calls.some((c) => c.status === 'unknown')) return 'AI_UNKNOWN';
  for (const { error } of calls) {
    switch (error) {
      case 'Генерация приостановлена.':
        return 'AI_PAUSED';
      case 'Исчерпан лимит подготовки книги.':
      case 'Восстановление памяти выключено.':
      case 'Изменилась валюта подготовки книги.':
        return 'AI_PREPARATION';
      case 'Требуется актуальное согласие.':
        return 'AI_CONSENT';
      case 'Проверьте контекст и переменную новой главы.':
      case 'Нет предыдущей версии памяти.':
        return 'AI_CONTEXT';
    }
  }
  return calls.length ? 'AI_MODEL' : null;
}
// В старых записях остались русские причины. При неизвестном значении
// выдаём только общий диагноз, в том числе владельцу.
const output = [
  'Ответ обрезан.',
  'Увеличьте лимит ответа или уменьшите объём главы.',
];
const empty = ['Пустой ответ.', 'Проверьте промпт и совместимость модели.'];
const refusal = [
  'Отказ модели.',
  'Проверьте ограничения модели и формулировку промпта.',
];
const memory = [
  'Нарушена схема памяти.',
  'Проверьте формат фактов и лимит ответа.',
];
const preparation = [
  'Достигнуто ограничение подготовки книги.',
  'Проверьте бюджет восстановления памяти в разделе «Управление» ИИ-студии.',
];
const consent = [
  'Требуется актуальное согласие.',
  'Попросите автора проверить получателей.',
];
const paused = [
  'Генерация приостановлена.',
  'Проверьте общую паузу и паузу провайдера.',
];
const context = [
  'Недостаточно места в контексте.',
  'Проверьте окно модели, шаблон и число глав.',
];
const unknown = [
  'Исход неизвестен. Не повторяйте запрос.',
  'Сверьте историю провайдера.',
];
const messages = new Map([
  ['AI_TRUNCATED', output],
  ['Ответ обрезан', output],
  ['AI_EMPTY', empty],
  ['Пустой ответ', empty],
  ['AI_REFUSED', refusal],
  ['Отказ или незавершённый ответ', refusal],
  ['AI_UNKNOWN', unknown],
  [
    'Расход подтверждён владельцем. Результат не применён.',
    ['', 'Расход подтверждён владельцем. Результат не применён.'],
  ],
  [
    'Расход подтверждён по истории. Результат не применён.',
    ['', 'Расход подтверждён по истории. Результат не применён.'],
  ],
  [
    'Версия главы устарела.',
    [
      'Версия главы устарела. Память не применена.',
      'Проверьте память актуальной версии и расход в журнале.',
    ],
  ],
  [
    'Таймаут',
    [
      'Истёк срок ожидания. Исход неизвестен. Не повторяйте запрос.',
      'Сверьте историю провайдера и таймаут сценария.',
    ],
  ],
  ['AI_PAUSED', paused],
  ['Генерация приостановлена.', paused],
  ['AI_CONTEXT', context],
  ['Проверьте контекст и переменную новой главы.', context],
  ['AI_CONSENT', consent],
  ['Требуется актуальное согласие.', consent],
  ['AI_PREPARATION', preparation],
  ['Восстановление памяти выключено.', preparation],
  ['Исчерпан лимит подготовки книги.', preparation],
  ['Изменилась валюта подготовки книги.', preparation],
  ['Нарушена схема памяти. Проверьте промпт и лимит ответа.', memory],
  [
    'AI_MODEL',
    ['Модель недоступна.', 'Проверьте подключение, каталог и лимиты.'],
  ],
  [
    'Срок истёк до отправки.',
    ['Срок истёк до отправки.', 'Проверьте очередь и таймаут.'],
  ],
  [
    'Ключ недействителен. Замените ключ.',
    ['Ошибка авторизации у провайдера.', 'Замените ключ.'],
  ],
  [
    'Недостаточно средств или исчерпан лимит ключа.',
    ['Провайдер отклонил запрос.', 'Проверьте баланс и лимит ключа.'],
  ],
  [
    'Проверьте права ключа.',
    ['Доступ запрещён провайдером.', 'Проверьте права ключа.'],
  ],
  [
    'Слишком много запросов. Повторите проверку позже.',
    ['Превышена частота запросов.', 'Проверьте параллельность.'],
  ],
  [
    'Расход превысил резерв',
    ['', 'Расход превысил резерв. Проверьте тариф перед снятием паузы.'],
  ],
]);
export function diagnoses(owner: boolean) {
  const result = new Map<string, string>();
  if (owner) for (const issue of routingIssues) result.set(issue, issue);
  for (const [key, [reason, action]] of messages)
    if (owner || reason)
      result.set(
        key,
        `${reason} ${owner ? action : 'Сообщите владельцу.'}`.trim(),
      );
  return result;
}
const ownerMessages = diagnoses(true);
export function sandboxDiagnosis(call: {
  status: string;
  error: string | null;
  actual: bigint | null;
}) {
  if (call.status === 'succeeded' && call.actual === null)
    return 'Запрос выполнен. Расход не подтверждён, резерв сохранён. Проверьте историю провайдера.';
  const known =
    call.error &&
    ownerMessages.get(call.error.split('. Расход неизвестен')[0]!);
  if (known) return known;
  if (call.status === 'unknown') return ownerMessages.get('AI_UNKNOWN')!;
  if (call.status === 'cancelled')
    return 'Запрос отменён. Проверьте состояние книги и настройки.';
  return call.status === 'failed'
    ? 'Запрос не выполнен. Проверьте модель и параметры.'
    : null;
}
