import { expect, it } from 'vitest';
import { googleSignInError } from './googleSignInError';

it('explains a failed Google reauthentication and retains the support code', () => {
  const result = googleSignInError(new Error('[16] Account reauth failed.'));
  expect(result).toBeInstanceOf(Error);
  expect((result as Error).message).toMatch(/Try signing in again.*error 16/);
});

it('preserves cancellation and other provider errors', () => {
  for (const error of [new Error('[16] User cancelled'), new Error('Network error'), null]) {
    expect(googleSignInError(error)).toBe(error);
  }
});
