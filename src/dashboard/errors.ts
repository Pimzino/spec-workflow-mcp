import { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { TooManyTries, UserError } from '../core/errors.js';

/** Answers every failed request as { error }. Details of unexpected errors go to the log only. */
export function handleError(error: FastifyError | UserError | Error, request: FastifyRequest, reply: FastifyReply): void {
  const statusCode = 'statusCode' in error && error.statusCode ? error.statusCode : 500;
  if (error instanceof TooManyTries) reply.header('Retry-After', error.seconds);
  if (statusCode < 500 || error instanceof UserError) {
    reply.code(statusCode).send({ error: error.message });
    return;
  }
  // Only the text of the error: what else is in it could be from the request, such as a password
  console.error(`${request.method} ${request.routeOptions.url ?? request.url} failed:`, error.stack);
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
