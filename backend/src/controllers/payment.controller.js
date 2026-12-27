import * as paymentService from '../services/payment.service.js';
import { ApiError } from '../utils/apiError.js';
import { prisma } from '../config/prisma.js';

export const createWompiLink = async (req, res) => {
  // El monto sale siempre del pedido guardado, nunca del navegador.
  const order = await prisma.order.findUnique({ where: { id: req.validated.body.orderId } });
  if (!order) throw new ApiError(404, 'Pedido no encontrado');
  if (order.paymentMethod !== 'WOMPI' || order.paymentStatus === 'APPROVED') {
    throw new ApiError(400, 'Este pedido no admite pago en línea');
  }

  const result = await paymentService.createPaymentLink({
    amountInCents: Math.round(Number(order.total) * 100),
    reference: order.id,
    restaurantId: order.restaurantId
  });
  await prisma.order.update({ where: { id: order.id }, data: { wompiTransactionId: result.wompiId } });
  res.json(result);
};

export const webhook = async (req, res) => {
  const signature = req.headers['x-signature'];
  const rawBody = req.rawBody || JSON.stringify(req.body);
  const result = await paymentService.processWompiWebhook(rawBody, signature);
  res.json({ success: true, transaction: result });
};

export const verifyTransaction = async (req, res) => {
  const { wompiId } = req.params;
  const result = await paymentService.verifyWompiTransaction(wompiId);
  if (!result) throw new ApiError(404, 'Transaccion no encontrada');
  res.json({ transaction: result });
};
