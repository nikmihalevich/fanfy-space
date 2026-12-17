export class AccessError extends Error {
  constructor(
    readonly code:
      | 'AUTHENTICATION_REQUIRED'
      | 'ACCOUNT_BLOCKED'
      | 'CSRF_REJECTED'
      | 'INVALID_REQUEST'
      | 'DEV_LINK_INVALID',
    readonly status: number,
  ) {
    super(code);
  }
}
