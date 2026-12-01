import type { NextFunction, Request, Response } from 'express';
import { validationError } from '../utils/errors';

/*
 * Input sanitization (OWASP A03 Injection). Rejects, rather than strips, request data that
 * could be read as a MongoDB operator or used for prototype pollution, so attacks fail loudly
 * with 400 instead of being half-processed. Defense in depth: validation.ts already requires
 * plain strings for every field a query uses.
 *
 * (express-mongo-sanitize was the lab's suggestion, but v2.2.0 reassigns req.query, which is
 * read-only in Express 5, so it fails every request with 500.)
 */

const MAX_DEPTH = 10;
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** `$gt`, `$where`, `a.b` (dotted paths), and prototype keys are never valid field names here. */
const isUnsafeKey = (key: string): boolean =>
  key.startsWith('$') || key.includes('.') || PROTOTYPE_KEYS.has(key);

/** Returns the first unsafe key anywhere in `value`, or null. Depth-limited against huge nesting. */
const findUnsafeKey = (value: unknown, depth = 0): string | null => {
  if (depth > MAX_DEPTH) return '(nested too deeply)';
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findUnsafeKey(item, depth + 1);
      if (found !== null) return found;
    }
    return null;
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, child] of Object.entries(value)) {
      if (isUnsafeKey(key)) return key;
      const found = findUnsafeKey(child, depth + 1);
      if (found !== null) return found;
    }
  }
  return null;
};

const show = (key: string): string => JSON.stringify(key.slice(0, 40));

export const sanitizeInput = (req: Request, _res: Response, next: NextFunction): void => {
  const bodyKey = findUnsafeKey(req.body);
  if (bodyKey !== null) {
    throw validationError(`Request body contains a forbidden key: ${show(bodyKey)}.`);
  }
  // Express 5's query parser never builds objects, so `?type[$ne]=x` arrives as a key named
  // "type[$ne]". It would be ignored downstream, but it is always an attack or a client bug.
  for (const key of Object.keys(req.query)) {
    if (isUnsafeKey(key) || key.includes('[') || key.includes(']')) {
      throw validationError(`Query parameter ${show(key)} is not allowed.`);
    }
  }
  next();
};
