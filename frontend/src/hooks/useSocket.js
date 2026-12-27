import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { env } from '../config/env';
import { socketAuth } from '../services/socketAuth';

export function useSocket(restaurantId, user) {
  const socketRef = useRef(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const s = io(env.socketUrl, {
      query: { restaurantId: restaurantId || '' },
      withCredentials: true,
      auth: user ? socketAuth : undefined
    });

    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('connect_error', () => setConnected(false));

    socketRef.current = s;

    return () => {
      s.disconnect();
      socketRef.current = null;
    };
  }, [restaurantId, user]);

  return { socketRef, connected };
}
