import { z } from 'zod';
export function validRoute(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length <= 128 &&
    /^[\w-][\w.-]*(?:\/[\w-][\w.-]*)*$/.test(name)
  );
}
export type RoutingPolicy = {
  strategy: 'economy' | 'balanced' | 'speed';
  markup: number;
};
export function selection(
  strategy: RoutingPolicy['strategy'],
  only?: string[],
) {
  return {
    only,
    allow_fallbacks: !only || only.length > 1,
    ...(strategy === 'balanced'
      ? {}
      : { sort: strategy === 'speed' ? 'latency' : 'price' }),
  };
}
const rows = z.array(z.record(z.string(), z.unknown())).max(1000);
export function suppliers(
  data: Record<string, unknown>,
  model: string,
  router: boolean,
  maxTokens: number,
  fits: (price: unknown) => boolean,
) {
  if (data.error || (data.id !== undefined && data.id !== model)) return [];
  const list =
    rows.safeParse(router ? data.endpoints : data.providers).data ?? [];
  const names = new Set<string>(),
    rejected = new Set<string>();
  for (const row of list) {
    const name = router ? (row.tag ?? row.provider_name) : row.name;
    if (!validRoute(name)) continue;
    if (
      (row.status !== undefined &&
        !['0', 'online', 'available', 'active'].includes(String(row.status))) ||
      (row.supported_parameters !== undefined &&
        (!Array.isArray(row.supported_parameters) ||
          !(
            row.supported_parameters.includes('max_tokens') ||
            (router &&
              row.supported_parameters.includes('max_completion_tokens'))
          ))) ||
      row.is_unofficial ||
      row.available === false ||
      row.tiers ||
      row.pricing_tiers ||
      (row.max_completion_tokens !== undefined &&
        !(Number(row.max_completion_tokens) >= maxTokens)) ||
      !fits(row.pricing)
    )
      rejected.add(name);
    else names.add(name);
  }
  return [...names].filter((name) => !rejected.has(name));
}
