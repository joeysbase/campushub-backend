import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../app';
import { getJwtSecret } from '../config/auth';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { resetDatabase, SEED_RESOURCES } from './seedData';

/**
 * API server for Playwright E2E runs (started by playwright.config.ts `webServer`).
 * Uses a throwaway in-memory MongoDB seeded with SEED_RESOURCES, so E2E tests never
 * touch the database in .env and need no Docker. Port: E2E_API_PORT (default 3100).
 */
const port = Number(process.env.E2E_API_PORT ?? 3100);

const start = async (): Promise<void> => {
  getJwtSecret(); // fail fast on a missing or weak JWT_SECRET
  const mongod = await MongoMemoryServer.create();
  await connectDatabase(mongod.getUri());
  await resetDatabase();

  const server = app.listen(port, () => {
    console.log(
      `CampusHub E2E API on http://localhost:${port} (in-memory MongoDB, ${SEED_RESOURCES.length} seeded resources)`,
    );
  });

  const shutdown = (): void => {
    server.close(() => {
      disconnectDatabase()
        .then(() => mongod.stop())
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

start().catch((err: unknown) => {
  console.error('Failed to start the E2E API server:', err);
  process.exit(1);
});
