import path from 'node:path';
import express, { type Express } from 'express';
import apiRouter from './routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { sanitizeInput } from './middleware/sanitize';
import { securityHeaders } from './middleware/securityHeaders';

export interface AppOptions {
  /**
   * Directory of the built React client (client/dist). When set, the app also serves it, so
   * production runs as one service on one URL. Unset in development and tests, where Vite
   * serves the client.
   */
  clientDir?: string | undefined;
}

/** Vite's hashed bundles never change, so browsers may cache them for a year. */
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

/** Builds the Express app, without a database connection or a listening port (see server.ts). */
export const createApp = ({ clientDir }: AppOptions = {}): Express => {
  const app = express();

  // Don't advertise the framework (OWASP A05 Security Misconfiguration).
  app.disable('x-powered-by');
  app.use(securityHeaders);

  if (clientDir) {
    app.use(
      express.static(clientDir, {
        index: false,
        setHeaders: (res, filePath) => {
          const hashed = filePath.includes(`${path.sep}assets${path.sep}`);
          res.set(
            'Cache-Control',
            hashed ? `public, max-age=${ONE_YEAR_SECONDS}, immutable` : 'no-cache',
          );
        },
      }),
    );
  }

  // Every request body this API accepts is a few hundred bytes; cap it well below the 100 KB default.
  app.use(express.json({ limit: '10kb' }));
  app.use(sanitizeInput);
  app.use('/api/v1', apiRouter);

  if (clientDir) {
    // Any other GET outside /api is a client-side route: answer with the app shell.
    app.get(/^\/(?!api(?:\/|$)).*/, (_req, res) => {
      res.set('Cache-Control', 'no-cache');
      res.sendFile('index.html', { root: clientDir });
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};

/** The app as configured by the environment: CLIENT_DIST_DIR turns on serving the client. */
const app: Express = createApp({ clientDir: process.env.CLIENT_DIST_DIR });

export default app;
