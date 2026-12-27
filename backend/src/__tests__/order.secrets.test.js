import { describe, it, expect } from 'vitest';
import { toOrderResponse } from '../dto/order.dto.js';

describe('respuesta de pedidos', () => {
  it('no expone las claves secretas de la tienda', () => {
    const response = toOrderResponse({
      restaurant: {
        config: { restaurantName: 'Demo', wompiPublicKey: 'pub', wompiPrivateKey: 'x', whatsappToken: 'x', googleMapsApiKey: 'x' }
      }
    });
    expect(response.restaurantConfig).toEqual({ restaurantName: 'Demo', wompiPublicKey: 'pub' });
  });
});
