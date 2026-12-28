import type { SalesCatalog } from '@fanfy/api-contracts/admin';
export type Package = SalesCatalog['packages'][number];
export type Currency = SalesCatalog['currencies'][number];

export function decimal(amount: string, precision: number) {
  if (!precision || !amount) return amount;
  const padded = amount.padStart(precision + 1, '0');
  return `${padded.slice(0, -precision)},${padded.slice(-precision)}`;
}

export function minor(input: string, precision: number) {
  if (!/^\d+(?:[.,]\d+)?$/.test(input)) return null;
  const [whole, fraction = ''] = input.split(/[.,]/);
  if (fraction.length > precision) return null;
  const value = (whole + fraction.padEnd(precision, '0')).replace(/^0+/, '');
  return value && value.length <= 18 ? value : null;
}

// Chromium добавляет ICC-профиль. Сохраняем только кадр из холста sRGB.
function frame(base64: string) {
  const raw = atob(base64);
  const view = new DataView(
    Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer,
  );
  for (let i = 12; i + 8 <= raw.length;) {
    const length = view.getUint32(i + 4, true);
    const end = i + 8 + length + (length % 2);
    if (raw.slice(i, i + 4) === 'VP8 ' && end <= raw.length) {
      view.setUint32(4, end - i + 4, true);
      return btoa(
        'RIFF' +
          String.fromCharCode(...new Uint8Array(view.buffer, 4, 4)) +
          'WEBP' +
          raw.slice(i, end),
      );
    }
    i = end;
  }
  throw new Error();
}

export async function illustration(
  file: File,
  crop = { x: 50, y: 50, zoom: 100 },
) {
  if (
    file.size > 5 * 1024 * 1024 ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
  )
    throw new Error();
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 400;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error();
    const scale =
      (Math.max(640 / bitmap.width, 400 / bitmap.height) * crop.zoom) / 100;
    const w = bitmap.width * scale,
      h = bitmap.height * scale;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 640, 400);
    ctx.drawImage(
      bitmap,
      ((640 - w) * crop.x) / 100,
      ((400 - h) * crop.y) / 100,
      w,
      h,
    );
    for (const quality of [0.88, 0.72, 0.52]) {
      const url = canvas.toDataURL('image/webp', quality);
      if (url.startsWith('data:image/webp;base64,') && url.length <= 204823)
        return frame(url.slice(23));
    }
    throw new Error();
  } finally {
    bitmap.close();
  }
}
