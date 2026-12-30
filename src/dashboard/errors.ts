import { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { UserError } from '../core/errors.js';

/** Answers every failed request as { error }. Details of unexpected errors go to the log only. */
export function handleError(error: FastifyError | UserError | Error, request: FastifyRequest, reply: FastifyReply): void {
  const statusCode = 'statusCode' in error && error.statusCode ? error.statusCode : 500;
  if (statusCode < 500) {
    reply.code(statusCode).send({ error: error.message });
    return;
  }
  console.error(`${request.method} ${request.routeOptions.url ?? request.url} failed:`, error);
  reply.code(500).send({ error: 'Internal server error' });
}

/** Pages of the UI have real URLs, such as /approvals?id=1. The UI itself decides what to show there. */
export function registerNotFoundHandler(app: FastifyInstance): void {
  app.setNotFoundHandler((request, reply) => {
    const isPage = ['GET', 'HEAD'].includes(request.method) &&
      !/^\/(api|ws)([/?]|$)/.test(request.url) &&
      request.headers.accept?.includes('text/html');
    if (isPage) reply.sendFile('index.html');
    else reply.code(404).send({ error: 'Not found' });
  });
}
