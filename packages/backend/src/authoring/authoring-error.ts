export class AuthoringError extends Error {
  constructor(
    readonly code:
      | 'DRAFT_CONFLICT'
      | 'STORY_CONFLICT'
      | 'CANDIDATE_PENDING'
      | 'CANDIDATE_DECISION_CONFLICT'
      | 'DRAFT_LOCKED'
      | 'DRAFT_COMPLETED'
      | 'IDEMPOTENCY_KEY_CONFLICT'
      | 'GENERATION_ACTIVE'
      | 'INSUFFICIENT_BALANCE'
      | 'VALIDATION_FAILED'
      | 'ACTION_FORBIDDEN'
      | 'RESOURCE_NOT_FOUND',
    readonly status: number,
  ) {
    super(code);
  }
}
