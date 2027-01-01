// Loaded also without a login, so nothing here needs the login library
/** Where people of a company sign in. */
export interface Connection {
  kind: ProviderKind;
  /** As the provider writes it in its answers. */
  issuer: string;
  clientId: string;
  /** What people call it, such as "Acme login". */
  name: string;
  /** Which part of the answer has the groups. Google sends none. */
  claim?: string;
  /** Only for Google: everybody has an account there, so the company is this domain. */
  domain?: string;
}

interface Provider {
  /** The part of the answer that names a person and never changes. */
  subject: 'sub' | 'oid';
  /** Google sends no groups, so an admin gives each person a role. */
  rolesByHand?: true;
}

/** What is different between them. Anything else is the same standard, OpenID Connect. */
export const PROVIDERS = {
  // "sub" is different for each app there, so another client ID would make everybody a new person
  entra: { subject: 'oid' },
  okta: { subject: 'sub' },
  keycloak: { subject: 'sub' },
  google: { subject: 'sub', rolesByHand: true }
} satisfies Record<string, Provider>;
/** Also those of the national clouds. */
export const ENTRA_HOSTS = ['login.microsoftonline.com', 'login.microsoftonline.us', 'login.partner.microsoftonline.cn'];
export type ProviderKind = keyof typeof PROVIDERS;
export const rolesByHand = ({ kind }: Pick<Connection, 'kind'>): boolean => 'rolesByHand' in PROVIDERS[kind];

/** The page has a text for each. Anything more goes to the log of the server. */
export type Problem = 'down' | 'moved' | 'issuer' | 'unsuitable' | 'secret' | 'failed' | 'cancelled' | 'expired' | 'too-many-groups' | 'no-access' | 'waiting' | 'not-fresh' | 'other-person';

export class SignInProblem extends Error {
  constructor(readonly problem: Problem, detail: string = problem) {
    super(detail);
  }
}

/** Why somebody goes to the provider: to get in, to prove who they are before a change, or to see whether the settings work. */
export type Purpose = 'sign-in' | 'confirm' | 'test';

export const CALLBACK_PATH = '/api/auth/callback/sso';
