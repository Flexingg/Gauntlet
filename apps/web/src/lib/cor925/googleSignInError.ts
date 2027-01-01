// Status 16 alone can also mean the user dismissed the account chooser.
export function googleSignInError(error: unknown): unknown {
  if (error instanceof Error && /^\[16\] Account reauth failed\.?$/i.test(error.message.trim())) {
    return new Error(
      'Google couldn’t verify your account. Try signing in again. If this keeps happening, contact Gauntlet support and mention error 16.',
    );
  }
  return error;
}
