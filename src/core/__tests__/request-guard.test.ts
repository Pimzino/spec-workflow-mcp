import { describe, expect, it } from 'vitest';
import { getAllowedHostsFromEnv, isAllowedHost, isAllowedOrigin } from '../request-guard.js';

describe('isAllowedHost', () => {
  it.each(['localhost', 'localhost:5000', 'LOCALHOST:5000', '127.0.0.1:5000', '[::1]:5000', '192.168.1.20:5000'])(
    'allows %s', host => expect(isAllowedHost(host)).toBe(true)
  );

  it.each([undefined, '', 'evil.example', 'evil.example:5000', 'localhost.evil.example', '127.0.0.1.evil.example', 'localhost@evil.example', 'localhost/evil'])(
    'rejects %s', host => expect(isAllowedHost(host)).toBe(false)
  );

  it('allows configured names on any port', () => {
    const extra = getAllowedHostsFromEnv(' Dash.Internal , other.example,');
    expect(extra).toEqual(['dash.internal', 'other.example']);
    expect(isAllowedHost('dash.internal:8443', extra)).toBe(true);
    expect(isAllowedHost('sub.dash.internal', extra)).toBe(false);
  });
});

describe('isAllowedOrigin', () => {
  const allowed = ['http://localhost:5000'];

  it('allows no origin, listed origins and the same host', () => {
    expect(isAllowedOrigin(undefined, 'localhost:5000', allowed)).toBe(true);
    expect(isAllowedOrigin('http://localhost:5000', '127.0.0.1:5000', allowed)).toBe(true);
    expect(isAllowedOrigin('http://192.168.1.20:5000', '192.168.1.20:5000', allowed)).toBe(true);
  });

  it('allows a configured name behind a proxy, whatever Host the proxy sends', () => {
    for (const host of ['127.0.0.1:5000', 'dash.example', 'dash.example:443']) {
      expect(isAllowedOrigin('https://dash.example', host, allowed, ['dash.example'])).toBe(true);
      expect(isAllowedOrigin('https://evil.example', host, allowed, ['dash.example'])).toBe(false);
    }
  });

  it.each(['null', '', 'https://evil.example', 'http://localhost:3000', 'http://localhost:5000.evil.example'])(
    'rejects %s', origin => expect(isAllowedOrigin(origin, 'localhost:5000', allowed)).toBe(false)
  );
});
