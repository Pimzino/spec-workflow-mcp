/**
 * An error whose message is meant for the person using the dashboard.
 * Every other error is logged and answered with a general message.
 */
export class UserError extends Error {
  constructor(message: string, readonly statusCode: number = 400) {
    super(message);
    this.name = 'UserError';
  }
}

export class TooManyTries extends UserError {
  constructor(readonly seconds: number) {
    super(`Too many tries. Try again in ${seconds} seconds.`, 429);
  }
}

export function hasCode(error: unknown, ...codes: string[]): boolean {
  return error instanceof Error && codes.includes((error as NodeJS.ErrnoException).code ?? '');
}
