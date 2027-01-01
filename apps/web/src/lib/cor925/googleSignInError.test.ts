import { expect, it, vi } from 'vitest';
import { createGoogleSignIn } from './googleSignInError';

const failure = new Error('[16] Account reauth failed.');

it('uses the account sheet once on the next explicit Android retry', async () => {
  const request = vi.fn().mockRejectedValueOnce(failure).mockResolvedValue({ idToken: 'token' });
  const signIn = createGoogleSignIn(request);
  await expect(signIn(true)).rejects.toThrow('different account picker');
  expect(request.mock.calls).toEqual([[false]]);
  await expect(signIn(true)).resolves.toEqual({ idToken: 'token' });
  await signIn(true);
  expect(request.mock.calls).toEqual([[false], [true], [false]]);
});

it('resets after a failed sheet and preserves cancellation', async () => {
  const cancel = new Error('[16] User cancelled');
  const request = vi
    .fn()
    .mockRejectedValueOnce(failure)
    .mockRejectedValueOnce(failure)
    .mockRejectedValue(cancel);
  const signIn = createGoogleSignIn(request);
  await expect(signIn(true)).rejects.toThrow('different account picker');
  await expect(signIn(true)).rejects.toThrow('error 16');
  await expect(signIn(true)).rejects.toBe(cancel);
  await expect(signIn(true)).rejects.toBe(cancel);
  expect(request.mock.calls).toEqual([[false], [true], [false], [false]]);
});

it('leaves iOS sign-in errors unchanged', async () => {
  const signIn = createGoogleSignIn(async () => {
    throw failure;
  });
  await expect(signIn(false)).rejects.toBe(failure);
});
