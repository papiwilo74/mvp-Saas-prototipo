import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const signToken = (user) =>
  jwt.sign(
    { sub: user.id, role: user.role, restaurantId: user.restaurantId },
    env.JWT_SECRET,
    { expiresIn: '15m' }
  );

export const verifyToken = (token) => jwt.verify(token, env.JWT_SECRET);

// El socket se conecta directo al backend, donde la cookie de sesión no siempre llega. Este pase
// corto viaja en el handshake y, al usar otra clave, no sirve como token de la API.
const socketSecret = () => `${env.JWT_SECRET}:socket`;

export const signSocketToken = (user) =>
  jwt.sign(
    { sub: user.id, role: user.role, restaurantId: user.restaurantId },
    socketSecret(),
    { expiresIn: '1m' }
  );

export const verifySocketTicket = (token) => jwt.verify(token, socketSecret());

export const signRefreshToken = (user) =>
  jwt.sign(
    { sub: user.id, version: user.refreshTokenVersion },
    env.JWT_REFRESH_SECRET,
    { expiresIn: env.JWT_REFRESH_EXPIRES_IN }
  );

export const verifyRefreshToken = (token) => jwt.verify(token, env.JWT_REFRESH_SECRET);