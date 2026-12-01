import { Router } from 'express';
import {
  getUserReservations,
  patchCancelReservation,
  patchConfirmReservation,
  postReservation,
} from '../controllers/reservation.controller';
import { getResources } from '../controllers/resource.controller';
import {
  authorizeBodyUser,
  authorizeReservationOwner,
  authorizeUserParam,
  requireAuth,
  requireRole,
} from '../middleware/auth';

/**
 * Routes bound to the endpoints in docs/openapi.yaml (mounted under /api/v1). Browsing
 * resources is public; every reservation route needs a token, and the caller may only act
 * on their own reservations (staff may act on any, and only staff may confirm).
 */
const reservationRouter = Router();

reservationRouter.get('/resources', getResources);
reservationRouter.post('/reservations', requireAuth, authorizeBodyUser, postReservation);
reservationRouter.get(
  '/reservations/user/:userId',
  requireAuth,
  authorizeUserParam,
  getUserReservations,
);
reservationRouter.patch(
  '/reservations/:id/cancel',
  requireAuth,
  authorizeReservationOwner,
  patchCancelReservation,
);
reservationRouter.patch(
  '/reservations/:id/confirm',
  requireAuth,
  requireRole('staff'),
  patchConfirmReservation,
);

export default reservationRouter;
