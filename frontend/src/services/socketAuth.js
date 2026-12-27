import { api } from './api';

// Socket.IO llama esta función en cada conexión y reconexión, así el pase siempre es reciente.
export const socketAuth = (send) => {
  api
    .get('/auth/socket-token')
    .then(({ data }) => send({ token: data.token }))
    .catch(() => send({}));
};
