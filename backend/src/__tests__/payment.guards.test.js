import { describe, it, expect, vi, beforeEach } from 'vitest';

const prisma = vi.hoisted(() => ({
  $transaction: vi.fn(),
  order: { findFirst: vi.fn(), update: vi.fn() },
  paymentTransaction: { findUnique: vi.fn() }
}));
vi.mock('../config/prisma.js', () => ({ prisma }));

const { handlePaymentSuccess } = await import('../services/order.service.js');
const { deductStock, restoreStock } = await import('../services/order.inventory.service.js');

describe('cobros y existencias', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prisma.order.findFirst.mockResolvedValue({ id: 'o1', restaurantId: 'r1', total: 30000 });
    prisma.order.update.mockResolvedValue({ id: 'o1' });
  });

  it('no aprueba un pago menor al total', async () => {
    expect(await handlePaymentSuccess('o1', 'tx', 100)).toBeNull();
    expect(prisma.order.update).not.toHaveBeenCalled();
  });

  it('aprueba un pago por el total', async () => {
    await handlePaymentSuccess('o1', 'tx', 3000000);
    expect(prisma.order.update).toHaveBeenCalled();
  });

  it('devuelve las existencias de cada producto del pedido', async () => {
    const transaction = { product: { updateMany: vi.fn() } };
    await restoreStock(transaction, [{ productId: 'p1', quantity: 2 }]);
    expect(transaction.product.updateMany).toHaveBeenCalledWith({
      where: { id: 'p1', trackStock: true, stock: { not: null } },
      data: { stock: { increment: 2 } }
    });
  });

  it('rechaza el pedido si las existencias se agotaron mientras tanto', async () => {
    const transaction = { product: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) } };
    const products = new Map([['p1', { id: 'p1', name: 'Clasica', trackStock: true, stock: 5 }]]);
    await expect(deductStock(transaction, [{ productId: 'p1', quantity: 1 }], products)).rejects.toThrow('Stock insuficiente');
  });
});
