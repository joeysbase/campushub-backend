import app from './app';
import { config } from './config';
import { getJwtSecret, isDevLoginEnabled } from './config/auth';
import { connectDatabase, disconnectDatabase } from './config/database';
import { seedIfEmpty } from './scripts/seedData';

const start = async (): Promise<void> => {
  getJwtSecret(); // fail fast on a missing or weak JWT_SECRET
  if (isDevLoginEnabled()) {
    console.warn(
      'AUTH_DEV_LOGIN=true: POST /api/v1/auth/dev-token issues tokens without a password.',
    );
  }
  await connectDatabase(config.mongodbUri);
  if (process.env.SEED_IF_EMPTY === 'true') {
    const inserted = await seedIfEmpty();
    if (inserted > 0) console.log(`Seeded ${inserted} resources into an empty database.`);
  }
  if (process.env.CLIENT_DIST_DIR) {
    console.log(`Serving the client from ${process.env.CLIENT_DIST_DIR}`);
  }

  const server = app.listen(config.port, () => {
    console.log(`CampusHub backend listening on port ${config.port}`);
  });

  const shutdown = (): void => {
    server.close(() => {
      disconnectDatabase()
        .then(() => process.exit(0))
        .catch(() => process.exit(1));
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

start().catch((err: unknown) => {
  console.error('Failed to start CampusHub backend:', err);
  process.exit(1);
});
