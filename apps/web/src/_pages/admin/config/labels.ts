import { createCopy } from '@/shared/lib/i18n';
import { consoleCopy } from './messages';
export const t = createCopy(consoleCopy, 'ru');
const journal: Record<string, string> = {
  'studio.audience': 'Доступ к ИИ-генерации',
  source: 'Источник',
  provider: 'Агрегатор',
  promptVersion: 'Версия промпта',
  input: 'Вход, токены',
  output: 'Выход, токены',
  charge: 'Баланс глав',
  cost: 'Стоимость',
  currency: 'Валюта',
  unknown: 'Неизвестный исход',
  cancelled: 'Отменено',
  chapterNumber: 'Глава',
  memory: 'Обновление памяти',
  author: 'Авторская',
  service: 'Служебная',
  sandbox: 'Песочница',
  model: 'Модель',
  working: 'Выполняются',
  errors: 'Ошибки',
};
export function label(value: string) {
  if (Object.hasOwn(journal, value)) return journal[value];
  return Object.hasOwn(consoleCopy, value)
    ? t(value as keyof typeof consoleCopy)
    : value;
}
