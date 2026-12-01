import jwt, { type JwtPayload } from 'jsonwebtoken';
import { getJwtSecret } from '../config/auth';
import { AUTH_ROLES, type AuthRole, type AuthUser, type TokenResponse } from '../types/auth';
import { unauthorizedError } from '../utils/errors';

const ALGORITHM = 'HS256';
const ISSUER = 'campushub';
const AUDIENCE = 'campushub-api';
const TOKEN_TTL_SECONDS = 60 * 60;

const isAuthRole = (value: unknown): value is AuthRole =>
  typeof value === 'string' && (AUTH_ROLES as readonly string[]).includes(value);

/** Signs a short-lived token whose `sub` is the user ID. */
export const issueToken = (user: AuthUser): TokenResponse => ({
  token: jwt.sign({ role: user.role }, getJwtSecret(), {
    algorithm: ALGORITHM,
    subject: user.userId,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: TOKEN_TTL_SECONDS,
  }),
  tokenType: 'Bearer',
  expiresIn: TOKEN_TTL_SECONDS,
  user,
});

/**
 * Verifies signature, algorithm (HS256 only, so `alg: none` and algorithm-confusion tokens
 * fail), issuer, audience, and expiry, then checks the claims this API relies on.
 */
export const verifyToken = (token: string): AuthUser => {
  let payload: string | JwtPayload;
  try {
    payload = jwt.verify(token, getJwtSecret(), {
      algorithms: [ALGORITHM],
      issuer: ISSUER,
      audience: AUDIENCE,
    });
  } catch {
    throw unauthorizedError('INVALID_TOKEN', 'The access token is invalid or has expired.');
  }
  if (typeof payload === 'string' || typeof payload.sub !== 'string' || payload.sub === '') {
    throw unauthorizedError('INVALID_TOKEN', 'The access token has no subject.');
  }
  const role: unknown = payload.role;
  if (!isAuthRole(role)) {
    throw unauthorizedError('INVALID_TOKEN', 'The access token has no valid role.');
  }
  return { userId: payload.sub, role };
};
