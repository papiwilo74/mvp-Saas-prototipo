import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { verifyToken, verifySocketTicket } from '../utils/token.js';
import { toPublicConfig } from '../dto/config.dto.js';
import { parseCookie } from 'cookie';

let io = null;

const verifySocketToken = (handshake) => {
  const authToken = handshake.auth?.token;
  if (authToken) {
    try { return verifySocketTicket(authToken); } catch { return null; }
  }

  const cookies = handshake.headers?.cookie;
  if (cookies) {
    const parsed = parseCookie(cookies);
    const token = parsed.ff_token;
    if (token) {
      try { return verifyToken(token); } catch { return null; }
    }
  }

  return null;
};

const isStaffOf = (user, restaurantId) =>
  user?.role === 'SUPERADMIN' || (user?.role === 'ADMIN' && user.restaurantId === restaurantId);

const normalizeOrigin = (url) => (typeof url === 'string' ? url.trim().replace(/\/+$/, '') : '');

const expandOriginVariants = (originUrl) => {
  const clean = normalizeOrigin(originUrl);
  if (!clean) return [];
  try {
    const parsed = new URL(clean);
    if (parsed.hostname.startsWith('www.')) {
      const nonWww = new URL(clean);
      nonWww.hostname = parsed.hostname.replace(/^www\./, '');
      return [clean, normalizeOrigin(nonWww.origin)];
    } else if (parsed.hostname !== 'localhost' && !parsed.hostname.match(/^(\d{1,3}\.){3}\d{1,3}$/)) {
      const withWww = new URL(clean);
      withWww.hostname = `www.${parsed.hostname}`;
      return [clean, normalizeOrigin(withWww.origin)];
    }
    return [clean];
  } catch {
    return [clean];
  }
};

const rawSocketOrigins = [
  env.FRONTEND_URL,
  ...(env.ALLOWED_ORIGINS ? env.ALLOWED_ORIGINS.split(',') : [])
];

const allowedSocketOrigins = Array.from(new Set(rawSocketOrigins.flatMap(expandOriginVariants).filter(Boolean)));

export function initSocket(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        const cleanOrigin = normalizeOrigin(origin);
        if (allowedSocketOrigins.includes(cleanOrigin)) {
          return callback(null, true);
        }
        return callback(new Error('Origen no permitido por CORS en Socket.IO'));
      },
      credentials: true
    }
  });

  io.use((socket, next) => {
    const payload = verifySocketToken(socket.handshake);
    if (payload) {
      socket.data.user = payload;
    }
    // Permitimos conexión para clientes (guests) para seguir estado de pedidos
    return next();
  });

  io.on('connection', (socket) => {
    const { restaurantId, orderId } = socket.handshake.query;

    // Los pedidos llevan datos del cliente: solo los recibe el personal de esa tienda.
    if (restaurantId && isStaffOf(socket.data.user, restaurantId)) {
      socket.join(`restaurant:${restaurantId}`);
      socket.join(`kitchen:${restaurantId}`);
    }

    // El cliente sigue únicamente su pedido, cuyo identificador solo conoce él.
    if (orderId) {
      socket.join(`order:${orderId}`);
    }
  });

  return io;
}

const withPublicConfig = (order) => (order?.restaurant
  ? { ...order, restaurant: { ...order.restaurant, config: toPublicConfig(order.restaurant.config) } }
  : order);

export function emitNewOrder(restaurantId, fullOrder) {
  if (!io) return;
  const order = withPublicConfig(fullOrder);
  io.to(`restaurant:${restaurantId}`).emit('new-order', order);
  io.to(`kitchen:${restaurantId}`).emit('kitchen-order', order);
}

export function emitOrderStatusChanged(restaurantId, fullOrder) {
  if (!io) return;
  const order = withPublicConfig(fullOrder);
  io.to(`restaurant:${restaurantId}`).emit('order-updated', order);
  io.to(`restaurant:${restaurantId}`).emit('order-status-changed', order);
  io.to(`kitchen:${restaurantId}`).emit('kitchen-updated', order);
  if (order?.id) {
    const { id, orderNumber, status, paymentStatus, updatedAt } = order;
    const tracking = { id, orderNumber, status, paymentStatus, updatedAt };
    io.to(`order:${id}`).emit('order-updated', tracking);
    io.to(`order:${id}`).emit('order-status-changed', tracking);
  }
}

export function getIO() {
  return io;
}
