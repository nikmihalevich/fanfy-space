export function sessionCookie(headers: Headers) {
  // CookieMap скрывает неоднозначные дубликаты имени сессии.
  const values = (headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith('fanfy_session='))
    .map((part) => part.slice('fanfy_session='.length));
  if (!values.length) return undefined;
  if (values.length !== 1 || !/^[A-Za-z0-9_-]{1,128}$/.test(values[0])) {
    return null;
  }
  return values[0];
}
