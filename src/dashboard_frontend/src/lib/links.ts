export const GITHUB_URL = 'https://github.com/Pimzino/spec-workflow-mcp';
export const DOCS_URL = `${GITHUB_URL}#readme`;
const COMMAND = 'npx -y @pimzino/spec-workflow-mcp@latest';
export const AUTH_LINK = `${COMMAND} --auth-link`;
export const AUTH_LINK_DOCKER = 'docker compose exec spec-workflow-mcp node /app/dist/index.js --auth-link';
/** Started by hand, at login, and in Docker. */
export const authCommands = (mode: string) => ({
  terminal: `${COMMAND} --dashboard --auth ${mode}`,
  login: `${COMMAND} --start-at-login on --auth ${mode}`,
  docker: `SPEC_WORKFLOW_AUTH=${mode} docker compose up -d`,
});
export const LOGIN_HELP_URL = `${GITHUB_URL}/blob/main/docs/LOGIN.md`;
export const ISSUES_URL = `${GITHUB_URL}/issues`;
export const NPM_URL = 'https://www.npmjs.com/package/@pimzino/spec-workflow-mcp';
export const SUPPORT_URL = 'https://buymeacoffee.com/pimzino';
