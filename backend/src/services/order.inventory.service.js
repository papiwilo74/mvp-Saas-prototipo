import { ApiError } from '../utils/apiError.js';

export const validateStock = (productsById, items) => {
  for (const item of items) {
    const product = productsById.get(item.productId);
    if (product.trackStock && typeof product.stock === 'number' && item.quantity > product.stock) {
      throw new ApiError(400, `Stock insuficiente para ${product.name}`);
    }
  }
};

export const deductStock = async (transaction, items, productsById) => {
  for (const item of items) {
    const product = productsById.get(item.productId);
    if (product.trackStock && typeof product.stock === 'number') {
      // Solo descuenta si todavía alcanza en el momento de escribir.
      const { count } = await transaction.product.updateMany({
        where: { id: product.id, stock: { gte: item.quantity } },
        data: { stock: { decrement: item.quantity } }
      });
      if (!count) throw new ApiError(400, `Stock insuficiente para ${product.name}`);
    }
  }
};

export const restoreStock = async (transaction, items) => {
  for (const item of items) {
    await transaction.product.updateMany({
      where: { id: item.productId, trackStock: true, stock: { not: null } },
      data: { stock: { increment: item.quantity } }
    });
  }
};
