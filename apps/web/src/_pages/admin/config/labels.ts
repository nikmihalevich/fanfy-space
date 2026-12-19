import { createCopy } from '@/shared/lib/i18n';
import { consoleCopy } from './messages';
export const t = createCopy(consoleCopy, 'ru');
export function label(value: string) {
  return Object.hasOwn(consoleCopy, value)
    ? t(value as keyof typeof consoleCopy)
    : value;
}
