import { config } from '../config';
import { connectDatabase, disconnectDatabase } from '../config/database';
import { resetDatabase, SEED_RESOURCES } from './seedData';

/** `npm run seed`: resets the database in .env to the seeded resources and no reservations. */
const seed = async (): Promise<void> => {
  await connectDatabase(config.mongodbUri);
  try {
    await resetDatabase();
    console.log(`Seeded ${SEED_RESOURCES.length} resources and cleared reservations.`);
  } finally {
    await disconnectDatabase();
  }
};

seed().catch((err: unknown) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
