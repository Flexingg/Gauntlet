// Only a new button tap may start another request. Never retry a dismissed picker automatically.
export function createGoogleSignIn<T>(request: (useAccountSheet: boolean) => Promise<T>) {
  let retryWithSheet = false;
  return async (android: boolean) => {
    const useSheet = android && retryWithSheet;
    retryWithSheet = false;
    try {
      return await request(useSheet);
    } catch (error) {
      if (
        !android ||
        !(error instanceof Error) ||
        !/^\[16\] Account reauth failed\.?$/i.test(error.message.trim())
      ) {
        throw error;
      }
      retryWithSheet = !useSheet;
      throw new Error(
        useSheet
          ? 'Google still couldn’t verify your account. Check your Google account on this phone or contact Gauntlet support and mention error 16.'
          : 'Google couldn’t verify your account. Tap Continue with Google again to try a different account picker.',
        { cause: error },
      );
    }
  };
}
