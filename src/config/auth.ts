/**
 * Auth settings, read from the environment when first used (not at import time), so tests
 * and the E2E server can set them without a .env file.
 */
const MIN_SECRET_LENGTH = 32;

/** HMAC secret for signing and verifying JWTs. A missing or short secret is a startup error. */
export const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET ?? '';
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set to at least ${MIN_SECRET_LENGTH} characters. See .env-example.`,
    );
  }
  return secret;
};

/**
 * POST /auth/dev-token mints a token for any user ID, which is only acceptable while there is
 * no real identity provider. It exists only when AUTH_DEV_LOGIN=true.
 */
export const isDevLoginEnabled = (): boolean => process.env.AUTH_DEV_LOGIN === 'true';
