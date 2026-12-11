import { Types } from 'mongoose';
import { ReservationModel } from '../models/Reservation.model';
import { ResourceModel, type IResource } from '../models/Resource.model';

interface SeedResource extends IResource {
  _id: Types.ObjectId;
}

/** Fixed ObjectIds so manual curl tests and E2E tests can reference stable resource IDs. */
export const SEED_RESOURCES: SeedResource[] = [
  {
    _id: new Types.ObjectId('000000000000000000000101'),
    name: 'Study Room 302',
    type: 'ROOM',
    location: 'Snell Library, Floor 3',
    isAvailable: true,
  },
  {
    _id: new Types.ObjectId('000000000000000000000102'),
    name: '3D Printer A',
    type: 'EQUIPMENT',
    location: 'EXP Makerspace',
    isAvailable: true,
  },
  {
    _id: new Types.ObjectId('000000000000000000000103'),
    name: 'Chemistry Lab B',
    type: 'LAB',
    location: 'Hurtig Hall, Room 110',
    isAvailable: true,
  },
  {
    _id: new Types.ObjectId('000000000000000000000104'),
    name: 'Study Room 105',
    type: 'ROOM',
    location: 'Snell Library, Floor 1',
    isAvailable: false,
  },
];

/** Resets the connected database to a known state: seeded resources and no reservations. */
export const resetDatabase = async (): Promise<void> => {
  await ReservationModel.deleteMany({}).exec();
  await ResourceModel.deleteMany({}).exec();
  await ResourceModel.insertMany(SEED_RESOURCES);
  await Promise.all([ResourceModel.syncIndexes(), ReservationModel.syncIndexes()]);
};

/**
 * Inserts the seed resources only if there are none, and never deletes anything. Used on
 * startup in production (SEED_IF_EMPTY=true), where hosts like Render's free tier offer no
 * shell to run `npm run seed`. Returns how many resources were inserted.
 */
export const seedIfEmpty = async (): Promise<number> => {
  if ((await ResourceModel.estimatedDocumentCount().exec()) > 0) return 0;
  await ResourceModel.insertMany(SEED_RESOURCES);
  await Promise.all([ResourceModel.syncIndexes(), ReservationModel.syncIndexes()]);
  return SEED_RESOURCES.length;
};
