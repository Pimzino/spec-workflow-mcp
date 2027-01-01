// Loaded into a dashboard with NODE_OPTIONS. The names of domain controllers lead to ports of this computer, which the
// file in LDAPS_ROUTES lists. Nothing else changes: the dashboard checks the certificate for the name that it asked for.
import { readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import tls from 'node:tls';

const { connect } = tls;
tls.connect = (...args) => {
  const [port, host, options] = typeof args[0] === 'object' ? [args[0].port, args[0].host, args[0]] : args;
  if (port !== 636) return connect(...args);
  // Nobody listens on port 1
  const to = JSON.parse(readFileSync(process.env.LDAPS_ROUTES, 'utf8'))[host] ?? 1;
  return connect({ ...options, port: to, host: '127.0.0.1' });
};
syncBuiltinESMExports();
