import type { NextFunction, Request, Response } from 'express';
import { verifyToken } from '../services/auth.service';
import { findReservationOwner } from '../services/reservation.service';
import type { AuthRole, AuthUser } from '../types/auth';
import { forbiddenError, notFoundError, unauthorizedError } from '../utils/errors';
import { parseReservationId, parseUserId } from '../utils/validation';

/*
 * Authentication and authorization for the reservation routes (OWASP A01 Broken Access
 * Control, A07 Identification and Authentication Failures). requireAuth runs first and
 * stores the verified caller in res.locals; the other checks read it back with getAuthUser.
 */

const BEARER_PATTERN = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/;

/** The caller verified by requireAuth. Throws if requireAuth didn't run (a wiring bug). */
export const getAuthUser = (res: Response): AuthUser => {
  const user: unknown = res.locals.user;
  if (typeof user !== 'object' || user === null || !('userId' in user) || !('role' in user)) {
    throw new Error('getAuthUser called on a route without requireAuth.');
  }
  return user as AuthUser;
};

const isStaff = (user: AuthUser): boolean => user.role === 'staff';

/** 401 unless the request carries a valid `Authorization: Bearer <JWT>` header. */
export const requireAuth = (req: Request, res: Response, next: NextFunction): void => {
  const match = BEARER_PATTERN.exec(req.get('authorization') ?? '');
  if (!match?.[1]) {
    throw unauthorizedError(
      'AUTH_REQUIRED',
      'Sign in first: send an access token as "Authorization: Bearer <token>".',
    );
  }
  res.locals.user = verifyToken(match[1]);
  next();
};

/** 403 unless the caller has `role`. */
export const requireRole =
  (role: AuthRole) =>
  (_req: Request, res: Response, next: NextFunction): void => {
    if (getAuthUser(res).role !== role) {
      throw forbiddenError(`Only ${role} users can do this.`);
    }
    next();
  };

/** GET /reservations/user/:userId: students may only read their own reservations. */
export const authorizeUserParam = (req: Request, res: Response, next: NextFunction): void => {
  const user = getAuthUser(res);
  if (parseUserId(req.params.userId) !== user.userId && !isStaff(user)) {
    throw forbiddenError('You can only view your own reservations.');
  }
  next();
};

/**
 * POST /reservations: the body's userId must be the caller (prevents booking as someone else).
 * A missing or malformed userId is left for the controller's validation to reject with 400.
 */
export const authorizeBodyUser = (req: Request, res: Response, next: NextFunction): void => {
  const user = getAuthUser(res);
  const body: unknown = req.body;
  const requested =
    typeof body === 'object' && body !== null && 'userId' in body ? body.userId : undefined;
  if (typeof requested === 'string' && requested !== user.userId && !isStaff(user)) {
    throw forbiddenError('You can only create reservations for yourself.');
  }
  next();
};

/**
 * PATCH /reservations/:id/cancel: the reservation must belong to the caller (prevents IDOR).
 * Owners never change, so checking before the service's atomic status update is race-free.
 */
export const authorizeReservationOwner = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const user = getAuthUser(res);
  const id = parseReservationId(req.params.id);
  const owner = await findReservationOwner(id);
  if (owner === null) {
    throw notFoundError('RESERVATION_NOT_FOUND', `Reservation ${id} does not exist.`);
  }
  if (owner !== user.userId && !isStaff(user)) {
    throw forbiddenError('You can only change your own reservations.');
  }
  next();
};
