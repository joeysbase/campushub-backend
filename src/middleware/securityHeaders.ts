import type { NextFunction, Request, Response } from 'express';

/*
 * Browser security headers (OWASP A05), set by hand to avoid a dependency for six headers.
 * They matter once the API also serves the React app in production (see app.ts). The CSP
 * allows only same-origin scripts, styles, and API calls, which is all the Vite build needs.
 */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const securityHeaders = (_req: Request, res: Response, next: NextFunction): void => {
  res.set({
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
  });
  // HTTPS is terminated by the host in production; tell browsers never to use plain HTTP.
  if (process.env.NODE_ENV === 'production') {
    res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
};
