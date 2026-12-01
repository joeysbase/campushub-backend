import type { NextFunction, Request, Response } from 'express';
import type { ErrorResponse } from '../types/reservation';
import { AppError, type AppErrorKind } from '../utils/errors';

/** Errors raised by Express itself (e.g. body-parser) carry an HTTP status and a type. */
export interface HttpError extends Error {
  status?: number;
  statusCode?: number;
  type?: string;
  expose?: boolean;
}

const STATUS_BY_KIND: Record<AppErrorKind, number> = {
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
};

/** body-parser failures we report as client errors instead of 500 (see docs/security-audit.md). */
const CLIENT_ERRORS: Readonly<Record<string, { status: number } & ErrorResponse>> = {
  'entity.parse.failed': {
    status: 400,
    code: 'VALIDATION_ERROR',
    message: 'Request body must be valid JSON.',
  },
  'entity.too.large': {
    status: 413,
    code: 'PAYLOAD_TOO_LARGE',
    message: 'Request body is too large.',
  },
  'encoding.unsupported': {
    status: 415,
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: 'Unsupported content encoding.',
  },
  'charset.unsupported': {
    status: 415,
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: 'Unsupported charset.',
  },
};

const clientErrorFor = (err: HttpError): ({ status: number } & ErrorResponse) | undefined =>
  err.type !== undefined && Object.hasOwn(CLIENT_ERRORS, err.type)
    ? CLIENT_ERRORS[err.type]
    : undefined;

export const notFoundHandler = (req: Request, res: Response<ErrorResponse>): void => {
  res.status(404).json({ code: 'ROUTE_NOT_FOUND', message: `Cannot ${req.method} ${req.path}` });
};

export const errorHandler = (
  err: HttpError,
  _req: Request,
  res: Response<ErrorResponse>,
  _next: NextFunction,
): void => {
  if (err instanceof AppError) {
    if (err.kind === 'UNAUTHORIZED') res.set('WWW-Authenticate', 'Bearer');
    res.status(STATUS_BY_KIND[err.kind]).json({ code: err.code, message: err.message });
    return;
  }
  const clientError = clientErrorFor(err);
  if (clientError) {
    res.status(clientError.status).json({ code: clientError.code, message: clientError.message });
    return;
  }

  // Unexpected: log details server-side, return nothing that reveals internals.
  console.error(err);
  res.status(500).json({ code: 'INTERNAL_SERVER_ERROR', message: 'Internal Server Error' });
};
