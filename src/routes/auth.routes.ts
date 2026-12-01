import { Router } from 'express';
import { postDevToken } from '../controllers/auth.controller';

const authRouter = Router();

authRouter.post('/dev-token', postDevToken);

export default authRouter;
