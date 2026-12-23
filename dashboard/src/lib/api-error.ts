/** An error safe to show: its status, a stable code clients branch on, and a message for people. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export const ACCOUNT_DELETED = 'ACCOUNT_DELETED';

/** The session is genuine, but its account was deleted in another browser. `fail` then ends the session here too. */
export const accountDeleted = (): ApiError => new ApiError(401, ACCOUNT_DELETED, 'This account was deleted. Reload the page to sign up again.');
