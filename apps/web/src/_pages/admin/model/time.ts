export function elapsed(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (seconds < 60) return `${seconds} с`;
  if (seconds < 3600)
    return `${Math.floor(seconds / 60)} мин ${seconds % 60} с`;
  return `${Math.floor(seconds / 3600)} ч ${Math.floor(seconds / 60) % 60} мин`;
}
export const stamp = (value: string) =>
  value
    .slice(5, 19)
    .replace('T', ' ')
    .replace(/^(\d\d)-(\d\d)/, '$2.$1');
