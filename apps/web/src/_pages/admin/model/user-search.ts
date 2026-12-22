import { consoleQuery } from '@fanfy/api-contracts/admin';

export function userSearch(input: string, owner: boolean, masked: boolean) {
  const term = input.trim();
  if (!term) return;
  if (/^[\da-f]{8}(?:-(?:[\da-f]{4}-){3}[\da-f]{12})?$/i.test(term)) {
    if (term.length === 8 && owner && !masked) return { fragment: term };
    return { q: term };
  }
  if (masked) return;
  if (consoleQuery.safeParse({ section: 'users', email: term }).success)
    return { email: term };
  if (
    owner &&
    consoleQuery.safeParse({ section: 'users', fragment: term }).success
  )
    return { fragment: term };
}
