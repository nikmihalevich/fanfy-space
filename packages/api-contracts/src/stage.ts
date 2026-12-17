// Общая проверка строк; модуль не читает окружение и не содержит адресов.
export function serviceHost(host: string) {
  return (
    host.length <= 253 &&
    !/^[\d.]+$/.test(host) &&
    !/(^|\.)localhost$/i.test(host) &&
    host
      .split('.')
      .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

export function stageOrigins(webOrigin?: string, apiOrigin?: string) {
  if (!webOrigin || !apiOrigin) return null;
  try {
    const web = new URL(webOrigin);
    const api = new URL(apiOrigin);
    if (
      web.origin !== webOrigin ||
      web.protocol !== 'https:' ||
      !web.hostname.includes('.') ||
      !serviceHost(web.hostname) ||
      api.origin !== apiOrigin ||
      api.protocol !== 'http:' ||
      api.port !== '3400' ||
      !serviceHost(api.hostname) ||
      web.hostname === api.hostname
    )
      return null;
    return { webOrigin, apiOrigin };
  } catch {
    return null;
  }
}
