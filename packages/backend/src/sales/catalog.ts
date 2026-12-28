import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { ConsoleChange, SalesCatalog } from '@fanfy/api-contracts/admin';
import type { Prisma } from '../generated/prisma/client.js';
import { readOffers, saveOffer } from './offers.js';
import { simulationEnabled } from './sales-service.js';

type Tx = Prisma.TransactionClient;
type Command = Extract<
  ConsoleChange,
  {
    action:
      | 'savePackage'
      | 'savePrices'
      | 'deleteCurrency'
      | 'saveCurrencies'
      | 'saveOffer';
  }
>;

export async function readCatalog(tx: Tx) {
  const currencies = await tx.salesCurrency.findMany({
    orderBy: { position: 'asc' },
    omit: { position: true },
  });
  const packages = await tx.salesPackage.findMany({
    orderBy: { position: 'asc' },
    omit: { position: true },
    include: { prices: true },
  });
  return {
    simulation: simulationEnabled(),
    orderCurrencies: (await tx.salesOrder.groupBy({ by: ['currency'] })).map(
      (r) => r.currency,
    ),
    offers: await readOffers(tx),
    currencies,
    packages: packages.map(({ prices, image, ...item }) => ({
      ...item,
      image: image ? Buffer.from(image).toString('base64') : null,
      prices: Object.fromEntries(
        prices.map((p) => [p.currency, String(p.amount)]),
      ),
    })),
  };
}

// Принимаем только один непрозрачный кадр WebP без метаданных и анимации.
function decodeImage(value: string | null) {
  if (value === null) return null;
  const b = Buffer.from(value, 'base64');
  if (
    b.length < 30 ||
    b.length > 153600 ||
    b.toString('base64') !== value ||
    b.toString('latin1', 0, 4) !== 'RIFF' ||
    b.readUInt32LE(4) !== b.length - 8 ||
    b.toString('latin1', 8, 16) !== 'WEBPVP8 ' ||
    b.readUInt32LE(16) < 10 ||
    20 + b.readUInt32LE(16) + (b.readUInt8(16) & 1) !== b.length ||
    (b.readUInt8(20) & 1) !== 0 ||
    b.readUIntBE(23, 3) !== 0x9d012a ||
    b.readUInt16LE(26) !== 640 ||
    b.readUInt16LE(28) !== 400
  )
    throw new UnprocessableEntityException();
  return b;
}

async function saveCurrencies(tx: Tx, rows: SalesCatalog['currencies']) {
  const old = await tx.salesCurrency.findMany();
  if (
    old.some(
      (row) =>
        !rows.some((r) => r.code === row.code && r.precision === row.precision),
    )
  )
    throw new UnprocessableEntityException();
  await tx.salesCurrency.updateMany({
    where: { preferred: true },
    data: { preferred: false },
  });
  for (const [position, row] of rows.entries()) {
    const data = { ...row, position };
    await tx.salesCurrency.upsert({
      where: { code: row.code },
      create: data,
      update: data,
    });
  }
}

export async function changeCatalog(tx: Tx, c: Command) {
  const settings = await tx.salesSettings.findFirstOrThrow();
  if (settings.revision !== c.revision) throw new ConflictException();
  const updated = await tx.salesSettings.updateMany({
    where: { id: settings.id, revision: c.revision },
    data: { revision: { increment: 1 } },
  });
  if (!updated.count) throw new ConflictException();
  if (c.action === 'deleteCurrency') {
    const code = c.code;
    const unit = await tx.salesCurrency.findUnique({ where: { code } });
    if (
      !unit ||
      unit.preferred ||
      (await tx.salesPrice.findFirst({ where: { currency: code } })) ||
      (await tx.salesOrder.findFirst({ where: { currency: code } })) ||
      (await readOffers(tx)).some((o) => o.rules.currencies.includes(code))
    )
      throw new UnprocessableEntityException();
    await tx.salesCurrency.delete({ where: { code } });
    return { targetId: settings.id, difference: `Удалена валюта ${code}` };
  }
  if (c.action === 'savePrices') {
    const units = await tx.salesCurrency.findMany();
    const packages = await tx.salesPackage.findMany({
      include: { prices: true },
      omit: { image: true },
    });
    const remaining = new Map(packages.map((p) => [p.id, p]));
    if (c.rows.filter((r) => r.packageId !== null).length !== remaining.size)
      throw new ConflictException();
    if (c.rows.some((r) => r.details?.recommended)) {
      if (c.rows.filter((r) => r.details?.recommended).length > 1)
        throw new UnprocessableEntityException();
      await tx.salesPackage.updateMany({
        where: { recommended: true },
        data: { recommended: false },
      });
    }
    let changes = 0,
      moved = 0;
    for (const [position, row] of c.rows.entries()) {
      const { prices, details } = row;
      let packageId = row.packageId;
      const item = packageId ? remaining.get(packageId) : undefined;
      if ((packageId && !item) || (!packageId && !details))
        throw new UnprocessableEntityException();
      if (packageId) remaining.delete(packageId);
      const status = details?.status ?? item?.status;
      if (!status || (details?.recommended && status !== 'visible'))
        throw new UnprocessableEntityException();
      const entries = Object.entries(prices);
      const same =
        item &&
        entries.length === item.prices.length &&
        item.prices.every((p) => prices[p.currency] === String(p.amount));
      if (
        (details || !same) &&
        (entries.some(([code]) => !units.some((u) => u.code === code)) ||
          (['visible', 'special'].includes(status) &&
            !units.some((u) => u.enabled && prices[u.code])))
      )
        throw new UnprocessableEntityException();
      if (details) {
        const { image, ...fields } = details;
        const data = {
          ...fields,
          position,
          ...(image !== undefined ? { image: decodeImage(image) } : {}),
        };
        if (packageId)
          await tx.salesPackage.update({ where: { id: packageId }, data });
        else packageId = (await tx.salesPackage.create({ data })).id;
      } else if (packageId && position !== item?.position) {
        await tx.salesPackage.update({
          where: { id: packageId },
          data: { position },
        });
      }
      if (item && position !== item.position) moved++;
      if (same) continue;
      if (!packageId) throw new UnprocessableEntityException();
      const id = packageId;
      await tx.salesPrice.deleteMany({ where: { packageId } });
      if (entries.length)
        await tx.salesPrice.createMany({
          data: entries.map(([currency, value]) => ({
            packageId: id,
            currency,
            amount: BigInt(value),
          })),
        });
      changes++;
    }
    return {
      targetId: settings.id,
      difference: `Изменены цены пакетов: ${changes}, позиции: ${moved}, карточки: ${c.rows.filter((r) => r.details).length}`,
    };
  }
  if (c.action === 'saveOffer') return saveOffer(tx, c);
  if (c.action === 'saveCurrencies') {
    await saveCurrencies(tx, c.currencies);
    return {
      targetId: settings.id,
      difference: `Валюты: ${c.currencies.length}, основная: ${c.currencies.find((r) => r.preferred)?.code}`,
    };
  }
  const { item, packageId, position } = c;
  const currencies = await tx.salesCurrency.findMany();
  const prices = Object.entries(item.prices).map(([currency, value]) => ({
    currency,
    amount: BigInt(value),
  }));
  if (
    prices.some((p) => !currencies.some((r) => r.code === p.currency)) ||
    ((item.status === 'visible' || item.status === 'special') &&
      !currencies.some((r) => r.enabled && item.prices[r.code])) ||
    (item.recommended && item.status !== 'visible')
  )
    throw new UnprocessableEntityException();
  const rows = await tx.salesPackage.findMany({
    select: { id: true, position: true },
    orderBy: { position: 'asc' },
  });
  if (packageId && !rows.some((row) => row.id === packageId))
    throw new ConflictException();
  const others = rows.filter((row) => row.id !== packageId);
  if (position > others.length) throw new UnprocessableEntityException();
  if (item.recommended)
    await tx.salesPackage.updateMany({
      where: { recommended: true },
      data: { recommended: false },
    });
  const data = {
    chapters: item.chapters,
    titles: item.titles,
    status: item.status,
    recommended: item.recommended,
    position,
    image: decodeImage(item.image),
  };
  const saved = packageId
    ? await tx.salesPackage.update({
        where: { id: packageId },
        data: { ...data, prices: { deleteMany: {}, create: prices } },
      })
    : await tx.salesPackage.create({
        data: { ...data, prices: { create: prices } },
      });
  for (const [i, row] of others.entries()) {
    const next = i < position ? i : i + 1;
    if (next !== row.position)
      await tx.salesPackage.update({
        where: { id: row.id },
        data: { position: next },
      });
  }
  return {
    targetId: saved.id,
    difference: `${item.status} · глав: ${item.chapters} · позиция: ${position + 1} · цен: ${prices.length}`,
  };
}
