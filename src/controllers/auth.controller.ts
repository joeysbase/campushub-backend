import type { Request, Response } from 'express';
import { isDevLoginEnabled } from '../config/auth';
import { issueToken } from '../services/auth.service';
import type { TokenResponse } from '../types/auth';
import { notFoundError } from '../utils/errors';
import { parseDevTokenRequest } from '../utils/validation';

/**
 * POST /auth/dev-token: issues a token for the given user ID without a password. Development
 * and E2E only (AUTH_DEV_LOGIN=true); otherwise it answers exactly like an unknown route.
 */
export const postDevToken = (req: Request, res: Response<TokenResponse>): void => {
  if (!isDevLoginEnabled()) {
    throw notFoundError('ROUTE_NOT_FOUND', `Cannot ${req.method} ${req.originalUrl}`);
  }
  res.status(201).json(issueToken(parseDevTokenRequest(req.body)));
};
