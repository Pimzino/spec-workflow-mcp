import { authorizationCodeRequest, createAuthorizationURL, validateToken } from 'better-auth/oauth2';
import { isRecord } from '../core/json-file.js';
import { type Connection, PROVIDERS, SignInProblem } from './providers.js';

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  algorithms: string[];
  authentication: 'post' | 'basic';
  scopes: unknown;
  sendsIssuer: boolean;
}

/** Who signed in, as the provider says. */
export interface Identity {
  subject: string;
  /** All that never change, whichever of them this kind of provider goes by. */
  ids: string[];
  name: string;
  /** For people to read. It can change, and two people can have the same. */
  login: string;
  groups: string[];
  /** When this person last proved who they are, in seconds. Some providers do not say. */
  signedInAt?: number;
}

const TIMEOUT_MS = 10_000;
const DISCOVERY_MS = 60_000;
export const CLOCK_SECONDS = 30;
/** Only signatures that nobody can make with the client secret. */
const ALGORITHMS = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512', 'EdDSA', 'Ed25519'];

const isHttps = (url: unknown): url is string => typeof url === 'string' && URL.canParse(url) && new URL(url).protocol === 'https:';
const includes = (list: unknown, value: string): boolean => Array.isArray(list) && list.includes(value);
const toText = (value: unknown): string | undefined => typeof value === 'string' && value.trim() ? value.trim() : undefined;
const withoutSlash = (url: string) => url.replace(/\/$/, '');

/** A redirect could lead the secret to somebody else, so there are none. */
async function fetchJson(url: string, init?: RequestInit): Promise<{ status: number; body: Record<string, unknown> }> {
  const reply = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) }).catch((error: Error) => {
    throw new SignInProblem('down', `${new URL(url).host} does not answer: ${(error.cause as Error | undefined)?.message ?? error.message}`);
  });
  if (reply.status >= 500) throw new SignInProblem('down', `${new URL(url).host} answered with ${reply.status}`);
  const body: unknown = await reply.json().catch(() => undefined);
  // A wrong address often answers with a page for people
  return { status: reply.status, body: isRecord(body) ? body : {} };
}

const discoveries = new Map<string, { at: number; found: Promise<Discovery> }>();

/** What the provider says about itself. Strangers can start a sign-in as often as they like, so this is remembered for a minute. */
export function discover(issuer: string, again = false): Promise<Discovery> {
  const known = discoveries.get(issuer);
  if (known && !again && Date.now() - known.at < DISCOVERY_MS) return known.found;
  const found = readDiscovery(issuer);
  discoveries.set(issuer, { at: Date.now(), found });
  found.catch(() => discoveries.delete(issuer));
  return found;
}

async function readDiscovery(issuer: string): Promise<Discovery> {
  if (!isHttps(issuer)) throw new SignInProblem('issuer', 'The address of the provider must start with https://');
  const { status, body } = await fetchJson(`${withoutSlash(issuer)}/.well-known/openid-configuration`);
  if (status !== 200) throw new SignInProblem('issuer', `${issuer} answered with ${status}`);
  // Otherwise one provider could answer for another
  if (typeof body.issuer !== 'string' || withoutSlash(body.issuer) !== withoutSlash(issuer)) throw new SignInProblem('issuer', `This provider calls itself ${JSON.stringify(body.issuer)?.slice(0, 300)}`);
  const { authorization_endpoint, token_endpoint, jwks_uri, token_endpoint_auth_methods_supported: methods = ['client_secret_basic'] } = body;
  const algorithms = ALGORITHMS.filter(name => includes(body.id_token_signing_alg_values_supported, name));
  const missing = !isHttps(authorization_endpoint) || !isHttps(token_endpoint) || !isHttps(jwks_uri) ? 'addresses with https://'
    : algorithms.length === 0 ? 'signatures with a public key'
    // Entra ID supports it and does not say so
    : body.code_challenge_methods_supported !== undefined && !includes(body.code_challenge_methods_supported, 'S256') ? 'PKCE with S256'
    : !includes(methods, 'client_secret_post') && !includes(methods, 'client_secret_basic') ? 'a client secret'
    : undefined;
  if (missing) throw new SignInProblem('unsuitable', `This provider does not offer ${missing}`);
  return {
    issuer: body.issuer, authorization_endpoint: authorization_endpoint as string, token_endpoint: token_endpoint as string, jwks_uri: jwks_uri as string, algorithms,
    authentication: includes(methods, 'client_secret_post') ? 'post' : 'basic', scopes: body.scopes_supported, sendsIssuer: body.authorization_response_iss_parameter_supported === true
  };
}

/** Whether the keys that sign the answers can be read. */
export async function checkKeys({ jwks_uri }: Discovery): Promise<void> {
  const { status, body } = await fetchJson(jwks_uri);
  if (status !== 200 || !Array.isArray(body.keys) || body.keys.length === 0) throw new SignInProblem('unsuitable', 'The keys of this provider cannot be read');
}

/** Bound to one browser and one sign-in. */
interface Secrets {
  state: string;
  nonce: string;
  verifier: string;
  redirectUri: string;
}

/** Where to send the browser. With `fresh`, the provider must ask again who it is. */
export async function toSignIn({ kind, issuer, clientId, domain }: Connection, { state, nonce, verifier, redirectUri }: Secrets, fresh: boolean): Promise<string> {
  const { authorization_endpoint, scopes } = await discover(issuer);
  const isGoogle = kind === 'google';
  return String(await createAuthorizationURL({
    id: 'sso', options: { clientId }, authorizationEndpoint: authorization_endpoint, redirectURI: redirectUri, state, nonce, codeVerifier: verifier, hd: domain,
    // Okta sends groups only to those who ask, and others refuse what they do not know
    scopes: ['openid', 'profile', 'email', ...(kind === 'okta' && includes(scopes, 'groups') ? ['groups'] : [])],
    additionalParams: {
      response_mode: 'query',
      // Google cannot be told to ask again. It can only say when somebody last signed in.
      ...(fresh && (isGoogle ? { prompt: 'select_account', claims: '{"id_token":{"auth_time":{"essential":true}}}' } : { prompt: 'login', max_age: '0' }))
    }
  }));
}

/** Exchanges the code of the browser for the identity, and checks who made it, for whom, when and for which sign-in. */
export async function identify(connection: Connection, secret: string, { code, iss }: { code: string; iss?: string }, { nonce, verifier, redirectUri }: Secrets): Promise<Identity> {
  const { kind, clientId } = connection;
  const { issuer, token_endpoint, jwks_uri, algorithms, authentication, sendsIssuer } = await discover(connection.issuer);
  // RFC 9207: another provider must not hand in its code here
  if (iss === undefined ? sendsIssuer : iss !== issuer) throw new SignInProblem('failed', 'The answer is from another provider');

  const { body, headers } = await authorizationCodeRequest({ code, codeVerifier: verifier, redirectURI: redirectUri, options: { clientId, clientSecret: secret }, tokenEndpoint: token_endpoint, authentication });
  const reply = await fetchJson(token_endpoint, { method: 'POST', body, headers });
  if (reply.status !== 200 || typeof reply.body.id_token !== 'string') {
    // Only the code of the error, because the rest is free text
    const error = /^[\w.-]{1,60}$/.exec(String(reply.body.error))?.[0];
    throw new SignInProblem(reply.status === 401 || error === 'invalid_client' || error === 'unauthorized_client' ? 'secret' : 'failed', `The provider refused the code: ${error ?? reply.status}`);
  }
  const { payload: claims } = await validateToken<Record<string, unknown>>(reply.body.id_token, jwks_uri, {
    // Google documents both
    issuer: kind === 'google' ? [issuer, 'accounts.google.com'] : issuer,
    audience: clientId, algorithms, requiredClaims: ['iss', 'sub', 'aud', 'exp', 'iat'], clockTolerance: CLOCK_SECONDS
  }).catch((error: Error) => {
    throw new SignInProblem('failed', `The identity is not valid: ${error.message}`);
  });
  if (claims.nonce !== nonce) throw new SignInProblem('failed', 'The identity is from another sign-in');
  if ([claims.aud].flat().length !== 1 || (claims.azp ?? clientId) !== clientId) throw new SignInProblem('failed', 'The identity is also for another program');
  return readIdentity(connection, claims);
}

function readIdentity({ kind, claim, domain }: Connection, claims: Record<string, unknown>): Identity {
  const subject = toText(claims[PROVIDERS[kind].subject]);
  if (!subject) throw new SignInProblem('failed', `The identity has no ${PROVIDERS[kind].subject}`);
  if (kind === 'google' && toText(claims.hd)?.toLowerCase() !== domain) throw new SignInProblem('no-access', 'This Google account is not one of the company');
  // Entra ID leaves out long lists and only says so. Whoever goes on without them guesses.
  if (claim && (isRecord(claims._claim_names) && claim in claims._claim_names || claim === 'groups' && claims.hasgroups !== undefined)) throw new SignInProblem('too-many-groups');
  const groups = claim === undefined ? [] : [claims[claim] ?? []].flat();
  if (!groups.every(group => typeof group === 'string')) throw new SignInProblem('failed', `"${claim}" in the identity is not a list of names`);
  const login = toText(claims.preferred_username) ?? toText(claims.email) ?? subject;
  return {
    subject, ids: [claims.sub, claims.oid].map(toText).filter(id => id !== undefined), login: login.slice(0, 100), name: (toText(claims.name) ?? login).slice(0, 100), groups,
    signedInAt: typeof claims.auth_time === 'number' ? claims.auth_time : undefined
  };
}
