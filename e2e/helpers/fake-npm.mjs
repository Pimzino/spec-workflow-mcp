// Loaded into a dashboard with NODE_OPTIONS. npm then has the newest version that the test says.
const original = globalThis.fetch;
globalThis.fetch = (url, options) =>
  String(url).startsWith('https://registry.npmjs.org/') ? Promise.resolve(Response.json({ version: process.env.NPM_LATEST })) : original(url, options);
