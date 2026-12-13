import { Types } from 'mongoose';
import { ReservationModel, type ReservationDocument } from '../models/Reservation.model';
import {
  ACTIVE_RESERVATION_STATUSES,
  type CreateReservationRequest,
  type Reservation,
  type ReservationStatus,
  type ReservationStatusUpdate,
} from '../types/reservation';
import { conflictError, notFoundError } from '../utils/errors';
import { findResourceById } from './resource.service';

const toReservation = (doc: ReservationDocument): Reservation => ({
  id: doc._id.toString(),
  resourceId: doc.resourceId.toString(),
  userId: doc.userId,
  startTime: doc.startTime.toISOString(),
  endTime: doc.endTime.toISOString(),
  status: doc.status,
});

/**
 * Half-open intervals [start, end) overlap when each starts before the other ends.
 * Note: this check-then-insert is not atomic; concurrent requests could both pass it.
 */
const hasOverlappingReservation = async (
  resourceId: Types.ObjectId,
  startTime: Date,
  endTime: Date,
): Promise<boolean> => {
  const existing = await ReservationModel.exists({
    resourceId,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
    $or: [{ startTime: { $gte: endTime } }, { endTime: { $lte: startTime } }],
  }).exec();
  return existing !== null;
};

export const createReservation = async (
  request: CreateReservationRequest,
): Promise<Reservation> => {
  const resource = await findResourceById(request.resourceId);
  if (resource === null) {
    throw notFoundError('RESOURCE_NOT_FOUND', `Resource ${request.resourceId} does not exist.`);
  }
  if (!resource.isAvailable) {
    throw conflictError(
      'RESOURCE_UNAVAILABLE',
      `Resource ${resource.id} is not available for booking.`,
    );
  }

  const resourceId = new Types.ObjectId(resource.id);
  const startTime = new Date(request.startTime);
  const endTime = new Date(request.endTime);

  if (await hasOverlappingReservation(resourceId, startTime, endTime)) {
    throw conflictError('DOUBLE_BOOKING', 'Resource is already reserved for this time slot.');
  }

  const doc = await ReservationModel.create({
    resourceId,
    userId: request.userId,
    startTime,
    endTime,
    status: 'PENDING',
  });
  return toReservation(doc);
};

export const listActiveReservationsForUser = async (userId: string): Promise<Reservation[]> => {
  const docs = await ReservationModel.find({
    userId,
    status: { $in: ACTIVE_RESERVATION_STATUSES },
  })
    .sort({ startTime: 1 })
    .exec();
  return docs.map(toReservation);
};

/** Statuses each update may move a reservation out of. CANCELLED is terminal. */
const allowedPreviousStatuses = (status: ReservationStatusUpdate): readonly ReservationStatus[] =>
  status === 'CONFIRMED' ? ['PENDING'] : ['PENDING', 'CONFIRMED'];

/**
 * Moves a reservation to `status` in a single atomic update, so a concurrent change
 * between reading and writing cannot produce an illegal transition.
 */
const updateReservationStatus = async (
  id: string,
  status: ReservationStatusUpdate,
): Promise<Reservation> => {
  const allowed = allowedPreviousStatuses(status);
  const updated = await ReservationModel.findOneAndUpdate(
    { _id: id, status: { $in: allowed } },
    { $set: { status } },
    { returnDocument: 'after', runValidators: true },
  ).exec();
  if (updated !== null) {
    return toReservation(updated);
  }

  const existing = await ReservationModel.findById(id).exec();
  if (existing === null) {
    throw notFoundError('RESERVATION_NOT_FOUND', `Reservation ${id} does not exist.`);
  }
  throw conflictError(
    'INVALID_STATUS_TRANSITION',
    `Cannot change reservation status from ${existing.status} to ${status}.`,
  );
};

/** Cancels a PENDING or CONFIRMED reservation, freeing its time slot immediately. */
export const cancelReservation = async (id: string): Promise<Reservation> =>
  updateReservationStatus(id, 'CANCELLED');

/** Confirms a PENDING reservation. */
export const confirmReservation = async (id: string): Promise<Reservation> =>
  updateReservationStatus(id, 'CONFIRMED');

/** The userId that owns reservation `id`, or null if it doesn't exist (for authorization checks). */
export const findReservationOwner = async (id: string): Promise<string | null> => {
  const doc = await ReservationModel.findById(id, { userId: 1 }).lean().exec();
  return doc === null ? null : doc.userId;
};
