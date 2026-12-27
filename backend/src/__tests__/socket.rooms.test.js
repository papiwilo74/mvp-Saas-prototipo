import { describe, it, expect, vi, beforeAll } from 'vitest';

const server = vi.hoisted(() => ({ handlers: {}, emitted: [] }));

vi.mock('socket.io', () => ({
  Server: class {
    use(fn) { server.middleware = fn; }
    on(event, fn) { server.handlers[event] = fn; }
    to(room) { return { emit: (event, payload) => server.emitted.push({ room, event, payload }) }; }
  }
}));

const { initSocket, emitOrderStatusChanged } = await import('../services/socket.service.js');
const { signToken, signSocketToken, verifyToken } = await import('../utils/token.js');

const connect = (query, auth = {}) => {
  const rooms = [];
  const socket = { handshake: { query, auth, headers: {} }, data: {}, join: (room) => rooms.push(room), on: () => {} };
  server.middleware(socket, () => {});
  server.handlers.connection(socket);
  return rooms;
};

const user = (role, restaurantId) => ({ id: 'u1', role, restaurantId });
const ticket = (role, restaurantId) => ({ token: signSocketToken(user(role, restaurantId)) });

describe('salas de Socket.IO', () => {
  beforeAll(() => { initSocket({}); });

  it('un visitante anónimo no entra a las salas de la tienda', () => {
    expect(connect({ restaurantId: 'r1' })).toEqual([]);
  });

  it('un cliente o el admin de otra tienda tampoco', () => {
    expect(connect({ restaurantId: 'r1' }, ticket('CUSTOMER', 'r1'))).toEqual([]);
    expect(connect({ restaurantId: 'r1' }, ticket('ADMIN', 'r2'))).toEqual([]);
  });

  it('el admin de la tienda y el superadmin sí entran', () => {
    const rooms = ['restaurant:r1', 'kitchen:r1'];
    expect(connect({ restaurantId: 'r1' }, ticket('ADMIN', 'r1'))).toEqual(rooms);
    expect(connect({ restaurantId: 'r1' }, ticket('SUPERADMIN', null))).toEqual(rooms);
  });

  it('el cliente sigue solo su pedido', () => {
    expect(connect({ orderId: 'o1' })).toEqual(['order:o1']);
  });

  it('el seguimiento del pedido no incluye datos personales', () => {
    emitOrderStatusChanged('r1', { id: 'o1', status: 'PREPARING', customerPhone: '3000000000' });
    const sent = server.emitted.filter((e) => e.room === 'order:o1');
    expect(sent).toHaveLength(2);
    sent.forEach((e) => expect(e.payload).not.toHaveProperty('customerPhone'));
  });

  it('el pase del socket no sirve como token de la API ni al revés', () => {
    expect(() => verifyToken(signSocketToken(user('ADMIN', 'r1')))).toThrow();
    expect(connect({ restaurantId: 'r1' }, { token: signToken(user('ADMIN', 'r1')) })).toEqual([]);
  });
});
