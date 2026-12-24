import { z } from 'zod';
import { badRoute, noRoute, priceLimit, httpIssue } from './routing-issues.js';
import {
  configuration,
  requestMessages,
  type ModelInfo,
} from '@fanfy/api-contracts/admin';
import { amount, units } from './money.js';
import {
  validRoute,
  selection,
  suppliers,
  type RoutingPolicy,
} from './routing.js';

const record = z.record(z.string(), z.unknown());
function fields(v: unknown) {
  return record.safeParse(v).data ?? {};
}
function integer(v: unknown) {
  const n = Number(v);
  return typeof v === 'string' &&
    Number.isInteger(n) &&
    n >= 0 &&
    n <= 2147483647
    ? n
    : null;
}
class RemoteError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
class PriceRejection extends RemoteError {}
class InvalidMetadata extends Error {}
export class BeforeTransportTimeout extends Error {}
export const issueOf = (e: unknown) =>
  e instanceof RemoteError
    ? e.message
    : 'Поставщик временно недоступен. Повторите проверку.';
export { invalid } from './routing-issues.js';
export const supportsExpense = (id: string) => /^gen[-_][\w-]{1,124}$/.test(id);
// Сопоставляем только поля одного назначения в валюте конкретного API.
function expenseAmount(
  row: Record<string, unknown>,
  router: boolean,
  history = false,
  envelope?: Record<string, unknown>,
) {
  const currency = router ? 'USD' : 'RUB';
  for (const source of [row, envelope]) {
    if (!source) continue;
    for (const field of ['currency', 'cost_currency', 'unit', 'cost_unit'])
      if (Object.hasOwn(source, field) && source[field] !== currency)
        return null;
  }
  if (router) return units(history ? row.total_cost : row.cost);
  if (!Object.hasOwn(row, 'cost_rub')) return units(row.cost);
  const rub = units(row.cost_rub);
  return Object.hasOwn(row, 'cost') && units(row.cost) !== rub ? null : rub;
}
// Текстовый чат не отправляет вложения и не включает поиск или инструменты.
const optionalServices = new Set([
  'image',
  'audio',
  'image_token',
  'input_audio_cache',
  'web_search',
]);
const polzaServices = new Set([
  'web_search_per_thousand',
  'image_input_per_million',
  'audio_per_million',
  'input_audio_cache_per_million',
]);
const conditional = 'Цена зависит от условий запроса';
function surcharge(price: Record<string, unknown>, router: boolean) {
  for (const [k, v] of Object.entries(price)) {
    if (
      [
        'prompt',
        'completion',
        'prompt_per_million',
        'completion_per_million',
        'input_cache_read',
        'input_cache_read_per_million',
      ].includes(k)
    )
      continue;
    if (k === 'currency') {
      if (v !== (router ? 'USD' : 'RUB'))
        return 'Валюта тарифа не совпадает с валютой провайдера';
      continue;
    }
    if (['overrides', 'tiers', 'pricing_tiers'].includes(k)) return conditional;
    const fee = units(v);
    if (fee === null) return 'Некорректный тариф дополнительной услуги';
    if (optionalServices.has(k) || (!router && polzaServices.has(k))) continue;
    if (
      k === 'request' ||
      (!router && ['request_per_thousand', 'per_request'].includes(k))
    ) {
      if (fee) return 'Отдельная плата за запрос';
    } else if (
      k === 'internal_reasoning' ||
      (!router && k === 'internal_reasoning_per_million')
    ) {
      if (fee) return 'Отдельная плата за рассуждения';
    } else if (
      [
        'input_cache_write',
        'input_cache_write_1h',
        'input_cache_write_per_million',
        'input_cache_write_12h_per_million',
      ].includes(k)
    ) {
      if (fee) return 'Отдельная плата за запись в кеш';
    } else if (['image_output', 'audio_output'].includes(k)) {
      if (fee) return 'Платный вывод изображений или аудио';
    } else return 'Неизвестный компонент тарифа';
  }
  return null;
}
function rate(value: string | null) {
  const n = units(value);
  if (n === null) return null;
  const price = Number(amount(n * 1000000n));
  return units(String(price)) === n * 1000000n ? price : null;
}

function tariff(price: Record<string, unknown>, router: boolean) {
  function token(field: string) {
    const perToken = units(price[field]);
    const raw = price[`${field}_per_million`];
    if (raw === undefined) return perToken;
    const million = units(raw);
    if (million === null || million % 1000000n) return null;
    const converted = million / 1000000n;
    return price[field] === undefined || perToken === converted
      ? converted
      : null;
  }
  const input = token('prompt'),
    output = token('completion');
  // Резерв покрывает весь ввод по полной ставке. Скидку не вычитаем:
  // за миллион её можно сравнить точно даже при долях единицы за токен.
  const cache = units(price.input_cache_read);
  const perMillion = units(price.input_cache_read_per_million);
  const invalidRead =
    (Object.hasOwn(price, 'input_cache_read') &&
      (cache === null || input === null || cache > input)) ||
    (Object.hasOwn(price, 'input_cache_read_per_million') &&
      (perMillion === null ||
        input === null ||
        perMillion > input * 1000000n ||
        (cache !== null && cache * 1000000n !== perMillion)));
  return {
    input,
    output,
    issue: invalidRead
      ? 'Цена чтения кеша не подтверждена или выше цены ввода'
      : surcharge(price, router),
  };
}
function normalize(
  item: Record<string, unknown>,
  remote: string,
  router: boolean,
  textOnly: boolean,
): ModelInfo {
  const top = fields(item.top_provider);
  const sources = [item.pricing, top.pricing]
    .filter((v) => v !== undefined)
    .map((v) => tariff(fields(v), router));
  const { input, output } = sources[0] ?? { input: null, output: null };
  const context = integer(item.context_length ?? top.context_length) ?? 0;
  const max =
    integer(top.max_completion_tokens ?? item.max_completion_tokens) ?? 0;
  const supported =
    z
      .array(z.string())
      .safeParse(item.supported_parameters ?? top.supported_parameters).data ??
    [];
  function blockReason() {
    if (
      input === null ||
      output === null ||
      sources.some((s) => s.input !== input || s.output !== output) ||
      rate(amount(input)) === null ||
      rate(amount(output)) === null ||
      (router && item.pricing === undefined)
    )
      return 'Тариф неполный, противоречивый или неточный. Обновите каталог.';
    if (item.pricing_tiers || item.tiers || top.pricing_tiers || top.tiers)
      return conditional;
    if (
      /^(?:perplexity\/)|(?:^|[/.:_-])(?:sonar|search|online|research)(?:[/.:_-]|$)/i.test(
        remote,
      )
    )
      return 'Модель может использовать встроенный поиск';
    for (const source of sources) if (source.issue) return source.issue;
    if (!textOnly) return 'Модель поддерживает не только текстовый вывод';
    if (!context || !max || !supported.includes('max_tokens'))
      return 'Не подтверждены ограничения токенов';
    if (
      !/^[\w.-]+\/[\w.-]+(:free)?$/.test(remote) ||
      remote.startsWith('openrouter/')
    )
      return 'Маршрутизация не подтверждена';
    return null;
  }
  const blocked = blockReason();
  return {
    tariffVersion: 2,
    name: typeof item.name === 'string' ? item.name.slice(0, 240) : remote,
    description:
      typeof item.description === 'string'
        ? item.description.slice(0, 4000)
        : '',
    developer: remote.split('/')[0] ?? '',
    context,
    max,
    blocked,
    ...(!router && !blocked && top.pricing && validRoute(top.name)
      ? { route: top.name }
      : {}),
    input: input === null ? null : amount(input),
    output: output === null ? null : amount(output),
    features: supported.filter((s) =>
      [
        'system',
        'temperature',
        'top_p',
        'top_k',
        'frequency_penalty',
        'presence_penalty',
        'repetition_penalty',
        'seed',
        'structured_outputs',
        'reasoning',
        'include_reasoning',
        'max_tokens',
      ].includes(s),
    ),
  };
}

export function catalog(data: Record<string, unknown>, router: boolean) {
  const rows = z.array(record).min(1).max(10000).parse(data.data);
  const meta = fields(data.meta);
  if (
    data.next ||
    data.has_more ||
    data.next_cursor ||
    data.partial ||
    data.error ||
    Number(data.total) > rows.length ||
    Number(meta.total) > rows.length ||
    Number(meta.totalPages) > 1 ||
    meta.has_more
  )
    throw new Error();
  const seen = new Set<string>();
  const models = [];
  const modalities = z.array(z.string()).min(1);
  let skippedModels = 0;
  for (const row of rows) {
    const remote = z.string().min(1).max(256).parse(row.id);
    if (seen.has(remote)) throw new Error();
    seen.add(remote);
    const arch = fields(row.architecture);
    const output = modalities.safeParse(arch.output_modalities);
    if (output.success && !output.data.includes('text')) continue;
    const input = modalities.safeParse(arch.input_modalities);
    // Polza иногда не заполняет модальности отдельных chat-моделей.
    // ID уже проверен: дубликат даже пропущенной модели отменяет весь снимок.
    if (!output.success || !input.success) {
      if (router) throw new Error();
      skippedModels++;
      continue;
    }
    if (!input.data.includes('text')) continue;
    models.push({
      remote,
      info: normalize(
        row,
        remote,
        router,
        output.data.every((x) => x === 'text'),
      ),
    });
  }
  if (!models.length) throw new Error();
  return { models, skippedModels };
}

// JSON.parse уже проверил синтаксис, но его reviver видит лишь последний
// одноимённый ключ. Сравниваем декодированные имена в границах каждого объекта.
function duplicateFields(source: string) {
  const objects: Set<string>[] = [];
  let duplicate = false;
  let ambiguousId = false;
  for (const [token] of source.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)) {
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (token.endsWith(':')) {
      const name: string = JSON.parse(token.slice(0, -1));
      const names = objects.at(-1)!;
      if (names.has(name)) {
        duplicate = true;
        if (objects.length === 1 && name === 'id') ambiguousId = true;
      }
      names.add(name);
    }
  }
  return { duplicate, ambiguousId };
}

const polzaRejection = z.strictObject({
  error: z.strictObject({
    code: z.literal('BAD_REQUEST'),
    message: z.string(),
    trace_id: z.string().regex(/^\S+$/),
  }),
  trace_id: z.string(),
});
function priceRejection(source: string, model: string) {
  try {
    const raw = polzaRejection.parse(JSON.parse(source));
    if (duplicateFields(source).duplicate) return false;
    return (
      raw.trace_id === raw.error.trace_id &&
      raw.error.message ===
        `Ни один провайдер модели "${model}" не укладывается в заданный provider.max_price. Цены указываются в рублях и сравниваются с ценой Polza с наценкой.`
    );
  } catch {
    return false;
  }
}
function rejected(error: string) {
  return {
    actual: 0n,
    error,
    result: null,
    external: null,
    input: null,
    output: null,
    finish: null,
  };
}

export function adapter(provider: string, key: string) {
  const router = provider === 'openrouter';
  if (!router && provider !== 'polza') throw new Error();
  const base = router ? 'https://openrouter.ai/api/' : 'https://polza.ai/api/';
  async function request(
    path: string,
    body?: object,
    timeout = 3000,
    deadline?: Date,
  ): Promise<Record<string, unknown>> {
    const payload = body ? JSON.stringify(body) : undefined;
    const remaining = deadline ? deadline.getTime() - Date.now() : timeout;
    if (remaining <= 0) throw new BeforeTransportTimeout();
    const response = await fetch(base + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(remaining),
      body: payload,
    });
    if (!response.ok) {
      if (!router && body && response.status === 400) {
        if (
          'model' in body &&
          typeof body.model === 'string' &&
          priceRejection(await response.text().catch(() => ''), body.model)
        )
          throw new PriceRejection(priceLimit, 400);
      } else await response.body?.cancel();
      throw new RemoteError(httpIssue(response.status), response.status);
    }
    // Node 24 даёт исходную десятичную запись числа до потери точности в Number.
    const source = await response.text();
    try {
      const parsed: unknown = JSON.parse(
        source,
        (field: string, v: unknown, ctx?: { source?: string }) => {
          if (
            field.includes(key) ||
            (typeof v === 'string' && (v.includes(key) || v.includes('\0')))
          )
            throw new Error();
          return typeof v === 'number' ? ctx?.source : v;
        },
      );
      const result = record.parse(parsed);
      const { duplicate, ambiguousId } = duplicateFields(source);
      if (duplicate) {
        if (!body) {
          if (
            path.startsWith('v1/generation?') ||
            path.startsWith('v1/history/')
          )
            return {};
          throw new Error();
        }
        // Текст остаётся доступен, расход подтверждаем только по истории.
        delete result.usage;
        if (ambiguousId) delete result.id;
      }
      return result;
    } catch (error) {
      if (path.startsWith('v1/models/')) throw new InvalidMetadata();
      throw error;
    }
  }
  return {
    async verify() {
      const current = await request('v1/key');
      if (units((router ? fields(current.data) : current).usage) === null)
        throw new Error();
    },
    async balance() {
      const raw = await request(router ? 'v1/credits' : 'v2/balance');
      if (!router) {
        const value = units(raw.amount);
        return value === null ? null : amount(value);
      }
      const data = fields(raw.data);
      const total = units(data.total_credits),
        spent = units(data.total_usage);
      return total === null ||
        spent === null ||
        spent > total ||
        data.grant_credits
        ? null
        : amount(total - spent);
    },
    async models() {
      return catalog(
        await request(router ? 'v1/models' : 'v1/models?type=chat'),
        router,
      );
    },
    async expense(id: string) {
      if (!supportsExpense(id) || id.includes(key)) return null;
      if (router) {
        const raw = await request(`v1/generation?id=${id}`);
        const row = fields(raw.data);
        return row.id === id && !raw.error && !row.error
          ? expenseAmount(row, true, true, raw)
          : null;
      }
      const row = await request(`v1/history/generations/${id}`);
      return row.id === id && row.status === 'completed' && !row.error
        ? expenseAmount(row, false, true)
        : null;
    },
    async generate(
      model: string,
      info: ModelInfo,
      messages: { role: string; content: string }[],
      maxTokens: number,
      timeout: number,
      options: Record<string, number> = {},
      deadline?: Date,
      policy?: RoutingPolicy,
    ) {
      const prompt = rate(info.input),
        completion = rate(info.output);
      if (prompt === null || completion === null) throw new Error();
      const end = deadline ?? new Date(Date.now() + timeout);
      let routing: object = { allow_fallbacks: false };
      if (policy && (router || info.route)) {
        if (
          !/^[\w.-]+\/[\w.-]+(:free)?$/.test(model) ||
          (!router && !validRoute(info.route)) ||
          (model.endsWith(':free') && (prompt || completion))
        )
          return rejected(badRoute);
        const path = `v1/models/${model}${router ? '/endpoints' : ''}`;
        let metadata;
        try {
          metadata = await request(
            path,
            undefined,
            3000,
            new Date(Math.min(end.getTime(), Date.now() + 3000)),
          );
        } catch (e) {
          if (e instanceof BeforeTransportTimeout) throw e;
          if (e instanceof InvalidMetadata) return rejected(badRoute);
          if (e instanceof RemoteError && e.status < 500)
            return rejected(issueOf(e));
          // Временный сбой справочника не отменяет ограничения цены и маршрута каталога.
        }
        let only = info.route && !router ? [info.route] : undefined;
        if (metadata) {
          const input = units(info.input)!,
            output = units(info.output)!;
          only = metadata.error
            ? []
            : suppliers(
                router ? fields(metadata.data) : metadata,
                model,
                router,
                maxTokens,
                (price) => {
                  const data = fields(price);
                  if (router && units(data.discount) === 0n)
                    delete data.discount;
                  const t = tariff(data, router);
                  return (
                    !t.issue &&
                    t.input !== null &&
                    t.output !== null &&
                    t.input <= input &&
                    t.output <= output
                  );
                },
              );
          if (!only.length) return rejected(noRoute);
        }
        routing = selection(policy.strategy, only);
      }
      let raw;
      try {
        raw = await request(
          'v1/chat/completions',
          {
            model,
            messages: requestMessages.parse(messages),
            ...configuration.shape.options.parse(options),
            max_tokens: maxTokens,
            stream: false,
            provider: {
              ...routing,
              ...(router ? { require_parameters: true } : {}),
              max_price: {
                prompt,
                completion,
                request: 0,
              },
            },
          },
          timeout,
          end,
        );
      } catch (e) {
        if (e instanceof PriceRejection) return rejected(e.message);
        throw e;
      }
      const usage = fields(raw.usage);
      const actual = expenseAmount(usage, router, false, raw);
      const choice = fields(Array.isArray(raw.choices) ? raw.choices[0] : null);
      const message = fields(choice.message);
      const content =
        typeof message.content === 'string' ? message.content.trim() : '';
      const error =
        raw.error || choice.error
          ? 'Ошибка генерации'
          : choice.finish_reason === 'length'
            ? 'AI_TRUNCATED'
            : message.refusal || choice.finish_reason !== 'stop'
              ? 'AI_REFUSED'
              : !content
                ? 'AI_EMPTY'
                : null;
      return {
        actual,
        finish: ['stop', 'length', 'content_filter', 'tool_calls'].includes(
          String(choice.finish_reason),
        )
          ? String(choice.finish_reason)
          : null,
        error,
        input: integer(usage.prompt_tokens),
        output: integer(usage.completion_tokens),
        external:
          typeof raw.id === 'string' && /^[\w.-]{1,128}$/.test(raw.id)
            ? raw.id
            : null,
        result: error && error !== 'AI_TRUNCATED' ? null : content || null,
      };
    },
  };
}
