import { AUTH_ROLES, type AuthRole, type DevTokenRequest } from '../types/auth';
import type { CreateReservationRequest } from '../types/reservation';
import { validationError } from './errors';

/** RFC 3339 / ISO 8601 date-time, as required by OpenAPI `format: date-time`. */
// Matched in two simple, linear steps: optional fractional seconds (up to nanoseconds) are
// removed first, then the rest must match the fixed-width pattern exactly.
const FRACTIONAL_SECONDS = /^(.{19})\.\d{1,9}/;
const ISO_DATE_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/i;

const CREATE_RESERVATION_FIELDS: readonly (keyof CreateReservationRequest)[] = [
  'resourceId',
  'userId',
  'startTime',
  'endTime',
];

/** MongoDB ObjectId: 24 hexadecimal characters. */
const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '';

const isObjectId = (value: unknown): value is string =>
  typeof value === 'string' && OBJECT_ID_PATTERN.test(value);

const requireField = (field: string, value: unknown): string => {
  if (!isNonEmptyString(value)) {
    throw validationError(`${field} is required and must be a non-empty string.`);
  }
  return value;
};

/**
 * Date.parse silently rolls impossible values over (2026-02-30 → 03-02, 24:00 → next day),
 * so check that the calendar date exists and the hour is 00–23, as RFC 3339 requires.
 * Assumes the string already matched ISO_DATE_TIME_PATTERN.
 */
const isRealDateAndTime = (value: string): boolean => {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const hour = Number(value.slice(11, 13));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth && hour <= 23;
};

export const isIsoDateTime = (value: string): boolean =>
  ISO_DATE_TIME_PATTERN.test(value.replace(FRACTIONAL_SECONDS, '$1')) &&
  isRealDateAndTime(value) &&
  !Number.isNaN(Date.parse(value));

/** Validates the optional `type` query parameter of GET /resources. */
export const parseResourceTypeFilter = (value: unknown): string | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (!isNonEmptyString(value)) {
    throw validationError('type must be a non-empty string when provided.');
  }
  return value;
};

/** Validates the optional `isAvailable` query parameter of GET /resources. */
export const parseIsAvailableFilter = (value: unknown): boolean | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (value === 'true') {
    return true;
  }
  if (value === 'false') {
    return false;
  }
  throw validationError('isAvailable must be "true" or "false" when provided.');
};

/** Validates the `id` path parameter of PATCH /reservations/{id}/cancel and /confirm. */
export const parseReservationId = (value: unknown): string => {
  if (!isObjectId(value)) {
    throw validationError('id must be a 24-character hexadecimal ObjectId.');
  }
  return value;
};

/** Validates the `userId` path parameter of GET /reservations/user/{userId}. */
export const parseUserId = (value: unknown): string => {
  if (!isNonEmptyString(value)) {
    throw validationError('userId must be a non-empty string.');
  }
  return value;
};

/** Validates a POST /reservations body against components/schemas/CreateReservationRequest. */
export const parseCreateReservationRequest = (body: unknown): CreateReservationRequest => {
  if (!isRecord(body)) {
    throw validationError('Request body must be a JSON object.');
  }

  const unknownFields = Object.keys(body).filter(
    (key) => !(CREATE_RESERVATION_FIELDS as readonly string[]).includes(key),
  );
  if (unknownFields.length > 0) {
    throw validationError(`Unknown field(s): ${unknownFields.join(', ')}.`);
  }

  const request: CreateReservationRequest = {
    resourceId: requireField('resourceId', body.resourceId),
    userId: requireField('userId', body.userId),
    startTime: requireField('startTime', body.startTime),
    endTime: requireField('endTime', body.endTime),
  };

  if (!isObjectId(request.resourceId)) {
    throw validationError('resourceId must be a 24-character hexadecimal ObjectId.');
  }
  if (!isIsoDateTime(request.startTime)) {
    throw validationError('startTime must be a valid ISO 8601 date-time string.');
  }
  if (!isIsoDateTime(request.endTime)) {
    throw validationError('endTime must be a valid ISO 8601 date-time string.');
  }
  if (Date.parse(request.endTime) <= Date.parse(request.startTime)) {
    throw validationError('endTime must be after startTime.');
  }

  return request;
};

const MAX_USER_ID_LENGTH = 64;
const DEV_TOKEN_FIELDS: readonly string[] = ['userId', 'role'];

const isAuthRole = (value: unknown): value is AuthRole =>
  typeof value === 'string' && (AUTH_ROLES as readonly string[]).includes(value);

/** Validates a POST /auth/dev-token body: `{ userId, role? }`, role defaulting to student. */
export const parseDevTokenRequest = (body: unknown): DevTokenRequest => {
  if (!isRecord(body)) {
    throw validationError('Request body must be a JSON object.');
  }
  const unknownFields = Object.keys(body).filter((key) => !DEV_TOKEN_FIELDS.includes(key));
  if (unknownFields.length > 0) {
    throw validationError(`Unknown field(s): ${unknownFields.join(', ')}.`);
  }
  const userId = requireField('userId', body.userId);
  if (userId.length > MAX_USER_ID_LENGTH) {
    throw validationError(`userId must be at most ${MAX_USER_ID_LENGTH} characters.`);
  }
  if (body.role !== undefined && !isAuthRole(body.role)) {
    throw validationError(`role must be one of: ${AUTH_ROLES.join(', ')}.`);
  }
  return { userId, role: body.role ?? 'student' };
};
