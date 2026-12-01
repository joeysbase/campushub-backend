import express, { type Express } from 'express';
import apiRouter from './routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { sanitizeInput } from './middleware/sanitize';

/**
 * The Express app, without a database connection or a listening port, so tests
 * can drive it with Supertest. src/server.ts starts it for real.
 */
const app: Express = express();

// Don't advertise the framework (OWASP A05 Security Misconfiguration).
app.disable('x-powered-by');
// Every request body this API accepts is a few hundred bytes; cap it well below the 100 KB default.
app.use(express.json({ limit: '10kb' }));
app.use(sanitizeInput);
app.use('/api/v1', apiRouter);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
