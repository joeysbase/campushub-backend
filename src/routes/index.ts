import { Router } from 'express';
import authRouter from './auth.routes';
import healthRouter from './health.routes';
import reservationRouter from './reservation.routes';

const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/', reservationRouter);

export default apiRouter;
