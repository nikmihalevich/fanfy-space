export const invalid = 'Ключ недействителен. Замените ключ.';
export const badRoute = 'Некорректный маршрут. Обновите каталог.';
export const noRoute =
  'Нет доступного маршрута в пределах цены. Обновите каталог.';
export const priceLimit =
  'HTTP 400: нет поставщика в пределах указанной цены. Обновите каталог или измените лимит.';
const messages: Record<number, string> = {
  400: 'Поставщик отклонил параметры запроса.',
  402: 'Недостаточно средств или исчерпан лимит ключа.',
  403: 'Проверьте права ключа.',
  404: 'Модель или маршрут недоступны. Обновите каталог.',
  408: 'Истекло время ожидания ответа.',
  422: 'Проверьте параметры модели.',
  429: 'Слишком много запросов. Повторите проверку позже.',
  500: 'Внутренняя ошибка поставщика.',
  502: 'Ошибка шлюза поставщика.',
  503: 'Поставщик временно недоступен.',
  504: 'Истекло время ожидания шлюза.',
};
export function httpIssue(status: number) {
  if (status === 401) return invalid;
  return messages[status]
    ? `HTTP ${status}: ${messages[status]}`
    : 'Ошибка поставщика. Проверьте подключение.';
}
export const routingIssues = [
  badRoute,
  noRoute,
  priceLimit,
  ...Object.keys(messages).map((status) => httpIssue(Number(status))),
  httpIssue(0),
];
