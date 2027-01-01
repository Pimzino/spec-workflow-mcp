import { FastifyInstance } from 'fastify';
import { startsAtLogin } from '../../start-at-login.js';

/** Only says what is set. Turning it on or off needs the command, so a website or a network can never do it. */
export async function startAtLoginRoutes(app: FastifyInstance, { port }: { port: number }) {
  app.get('/api/start-at-login', async () => ({ on: startsAtLogin(), port }));
}
