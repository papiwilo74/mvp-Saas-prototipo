import { Router } from 'express';
import * as paymentController from '../controllers/payment.controller.js';
import { authenticate } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { z } from 'zod';

export const paymentRouter = Router();

const createPaymentLinkSchema = z.object({
  body: z.object({
    orderId: z.string().min(1)
  })
});

paymentRouter.post('/create-link', validate(createPaymentLinkSchema), asyncHandler(paymentController.createWompiLink));
paymentRouter.post('/webhook', asyncHandler(paymentController.webhook));
paymentRouter.get('/verify/:wompiId', authenticate, asyncHandler(paymentController.verifyTransaction));
