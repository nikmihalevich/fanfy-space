import { readLocalText, writeLocalText } from '@/shared/lib/local-storage';

function read(section: string, field: string) {
  try {
    return readLocalText(`fanfy.admin.${section}.${field}`);
  } catch {
    return null;
  }
}

export function remember(
  section: string,
  field: 'size' | 'hidden',
  value: string,
) {
  try {
    writeLocalText(`fanfy.admin.${section}.${field}`, value);
  } catch {
    // При запрете хранения настройки остаются в текущей таблице.
  }
}

export function pageSize(section: string) {
  const size = read(section, 'size');
  return size === '25' || size === '50' ? Number(size) : 10;
}

export function hiddenColumns(section: string, keys: string[]) {
  const hidden = read(section, 'hidden')?.split(',');
  return keys.filter((key) => hidden?.includes(key));
}
