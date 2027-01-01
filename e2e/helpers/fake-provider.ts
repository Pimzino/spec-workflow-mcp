import { createHash, generateKeyPairSync, randomUUID, sign, type KeyObject } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { SECRET } from './keycloak';

type Claims = Record<string, unknown>;

interface Started {
  nonce: string;
  challenge: string;
  redirectUri: string;
  clientId: string;
}

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const newKey = () => generateKeyPairSync('rsa', { modulusLength: 2048 });

/**
 * Plays a provider that says whatever a test wants: the answers of Entra ID, Okta and Google as their documentation
 * shows them, and answers that somebody forged. It signs in everybody without a question. It is no proof that the real
 * ones work.
 */
export class FakeProvider {
  /** Added to the claims of the next people. */
  claims: Claims = {};
  /** Changes the next token, as an attacker or a broken provider would. */
  forge?: (claims: Claims) => { claims?: Claims; header?: Claims; key?: KeyObject; signature?: string };
  /** What the browser brings back besides the code. */
  extra: Record<string, string> = {};
  /** What the provider says about itself. */
  discovery: Claims = {};
  /** The addresses that browsers were sent to. */
  readonly asked: URLSearchParams[] = [];
  /** How often somebody wanted to exchange a code. */
  exchanges = 0;
  /** How often somebody asked what the provider says about itself. */
  discoveries = 0;
  private readonly started = new Map<string, Started>();
  private readonly key = newKey();

  private constructor(readonly issuer: string, private readonly server: Server) {}

  static async start(issuer: string): Promise<FakeProvider> {
    const server = createServer((request, reply) => {
      let body = '';
      request.setEncoding('utf8').on('data', (chunk) => (body += chunk)).on('end', () => {
        const { status, json, location } = fake.answer(new URL(request.url!, issuer), new URLSearchParams(body));
        reply.writeHead(status, { 'content-type': 'application/json', ...(location && { location }) }).end(JSON.stringify(json ?? {}));
      });
    });
    const fake = new FakeProvider(issuer, server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return fake;
  }

  get port(): number {
    return (this.server.address() as { port: number }).port;
  }

  stop(): Promise<unknown> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(resolve));
  }

  private answer({ pathname, searchParams: query }: URL, form: URLSearchParams): { status: number; json?: unknown; location?: string } {
    const { origin } = new URL(this.issuer);
    if (pathname.endsWith('/.well-known/openid-configuration')) {
      this.discoveries++;
      return { status: 200, json: { issuer: this.issuer, authorization_endpoint: `${origin}/authorize`, token_endpoint: `${origin}/token`, jwks_uri: `${origin}/keys`, id_token_signing_alg_values_supported: ['RS256'], token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'], ...this.discovery } };
    }
    if (pathname === '/keys') return { status: 200, json: { keys: [{ ...this.key.publicKey.export({ format: 'jwk' }), kid: 'one', use: 'sig', alg: 'RS256' }] } };
    if (pathname === '/authorize') {
      this.asked.push(query);
      const code = randomUUID();
      const [redirectUri, clientId] = [query.get('redirect_uri')!, query.get('client_id')!];
      this.started.set(code, { nonce: query.get('nonce')!, challenge: query.get('code_challenge')!, redirectUri, clientId });
      return { status: 302, location: `${redirectUri}?${new URLSearchParams({ code, state: query.get('state')!, ...this.extra })}` };
    }
    if (pathname === '/token') {
      this.exchanges++;
      const started = this.started.get(form.get('code')!);
      if (form.get('client_secret') !== SECRET) return { status: 401, json: { error: 'invalid_client' } };
      const isRight = started && form.get('redirect_uri') === started.redirectUri && createHash('sha256').update(form.get('code_verifier')!).digest('base64url') === started.challenge;
      if (!isRight) return { status: 400, json: { error: 'invalid_grant' } };
      this.started.delete(form.get('code')!);
      return { status: 200, json: { token_type: 'Bearer', access_token: 'not-used', id_token: this.toToken(started) } };
    }
    return { status: 404 };
  }

  private toToken({ nonce, clientId }: Started): string {
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: this.issuer, aud: clientId, iat: now, exp: now + 3600, nonce, ...this.claims };
    const forged = this.forge?.(claims) ?? {};
    const text = `${encode({ alg: 'RS256', typ: 'JWT', kid: 'one', ...forged.header })}.${encode(forged.claims ?? claims)}`;
    return `${text}.${forged.signature ?? sign('sha256', Buffer.from(text), forged.key ?? this.key.privateKey).toString('base64url')}`;
  }
}

export const strangeKey = () => newKey().privateKey;
