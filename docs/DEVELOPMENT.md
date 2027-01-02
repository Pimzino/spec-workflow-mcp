# Development

Agree on a change in an issue before you write code. [CONTRIBUTING.md](../CONTRIBUTING.md) has the rules. [RELEASING.md](RELEASING.md) explains how a version is published.

- [Set up](#set-up)
- [Run it](#run-it)
- [Test](#test)
- [How the code is organised](#how-the-code-is-organised)
- [Add a tool](#add-a-tool)
- [Add a dashboard route](#add-a-dashboard-route)
- [Add or change a translation](#add-or-change-a-translation)
- [Write documentation](#write-documentation)
- [Record the pictures and GIFs](#record-the-pictures-and-gifs)

## Set up

You need Node.js 26 or newer and Git.

```bash
git clone https://github.com/Pimzino/spec-workflow-mcp.git
cd spec-workflow-mcp
npm ci
npm run build
```

## Run it

Use three terminals. The first two keep test data out of your own dashboard, because they use another folder for the shared state.

1. The dashboard server:

   ```bash
   SPEC_WORKFLOW_HOME=/tmp/swm-home npm run dev -- --dashboard --no-open --port 5010
   ```

   It is also the MCP server for all projects, at http://localhost:5010/mcp.

2. An MCP server over stdio, if you want to test that. It stops with Ctrl+C:

   ```bash
   SPEC_WORKFLOW_HOME=/tmp/swm-home npm run dev -- /path/to/a/test/project
   ```

3. The dashboard UI, which reloads when you change it:

   ```bash
   VITE_DASHBOARD_PORT=5010 npm run dev:dashboard
   ```

Open http://localhost:5173. `VITE_DASHBOARD_PORT` tells the UI where the server is. The default is 5000.

The servers do not reload. Restart them after a change.

To try your version in an AI tool over stdio, run `npm run build` and use `node` as `command` with `["/path/to/spec-workflow-mcp/dist/cli.js", "/path/to/a/test/project"]` as `args`.

`stdout` belongs to the MCP protocol. Write log messages with `console.error`.

## Test

| Command | What it does |
| --- | --- |
| `npx vitest run` | Unit and server tests. Add a path to run one file |
| `npx tsc --noEmit` | Type check of the server |
| `npm run typecheck` | Type check of the dashboard UI, the browser tests and the recording script |
| `npm run test:e2e` | Tests the built dashboard in Chromium. Needs `npm run build` first. Set `PACKAGE_DIR` to the folder of an unpacked npm package to test that, as CI does |
| `npm run validate:i18n` | Compares all translations with the English text |
| `npm run check:links` | Checks the links in all Markdown files |
| `npm run test:release` | Checks the contents of the npm package. Needs `npm run build` first |

`e2e/start-at-login.spec.ts` makes a real login entry on your computer, under a name of its own, and removes it again. CI runs it on Linux, Windows and macOS, and `e2e/first-agent.spec.ts` too, because each system reports changed files in its own way.

`e2e/claude-plugin.spec.ts` needs a real Claude Code, and is skipped without one. Set `CLAUDE_PATH` to its full path. It uses a configuration of its own and needs no account. CI runs it with the oldest version that the guide names.

`e2e/company-login.spec.ts` needs a real [Keycloak](https://www.keycloak.org/downloads), and is skipped without one. Unpack it somewhere outside the repository, install Java 17 or newer and openssl, and set `KEYCLOAK_HOME` to its folder. CI downloads it, see `.github/workflows/ci.yml`. The same file imitates the answers of Entra ID, Okta and Google from their documentation. That does not prove that the real ones work.

`e2e/active-directory.spec.ts` needs a real domain controller, and is skipped without one. With Docker on Linux, `e2e/helpers/start-domain-controller.sh /tmp/domain --publish 127.0.0.1:6360:636` starts a Samba one in a container. Then set `AD_TEST_PORT=6360` and `AD_TEST_CA=/tmp/domain/ca.pem`. Without Docker, run `e2e/helpers/domain-controller.sh` in a virtual machine with Debian 13. A domain controller that runs Windows Server needs a restart during its set-up, which the runners of GitHub do not survive, so CI does not test that.

The browser tests start their own dashboards with their own projects. Install the browser once with `npx playwright install chromium`, or set `CHROME_PATH` to a Chrome that you have.

CI runs these on every pull request, see `.github/workflows/ci.yml`. The unit tests run on Linux, Windows and macOS. CI also [tests the Docker image](../containers/README.md#test-the-image).

Sometimes GitHub has no free machine for a job, most often for macOS, and cancels it. The run then counts as failed. On `main`, `.github/workflows/retry-ci.yml` looks for such jobs every hour and starts them again. It never repeats a job that ran and failed.

The [README of the extension](../vscode-extension/README.md#development) says how to build and test the extension.

## How the code is organised

There are four parts. An AI tool reaches the MCP server either in the dashboard, over HTTP, or as a process of its own, over stdio. Otherwise the parts share data only through files in `.spec-workflow` and the [shared state](CONFIGURATION.md#shared-state).

```text
AI tool ──stdio─> MCP server ─┐
                              │
AI tool ──HTTP──┐             ├── files in .spec-workflow
browser ──HTTP──┴> dashboard ─┤
                              │
VS Code ──> extension ────────┘
```

| Part | Folder |
| --- | --- |
| [MCP server](#mcp-server) | `src/server.ts`, `src/tools`, `src/prompts` |
| [Dashboard server](#dashboard-server) | `src/dashboard` |
| [Dashboard UI](#dashboard-ui) | `src/dashboard_frontend` |
| [VS Code extension](#vs-code-extension) | `vscode-extension` |

`src/cli.ts` is the start of the npm package. It loads `src/index.ts`, which reads the options and starts the MCP server or the dashboard. `src/start-at-login.ts` makes the login entry of each system, and `src/login.ts` is what that entry runs. `src/core` holds what both use: paths, Git worktrees, parsing of specs and tasks, the project list. `src/markdown/templates` holds the document templates.

### MCP server

`server.ts` prepares `.spec-workflow`, adds the project to the project list and answers MCP requests. `tools/index.ts` and `prompts/index.ts` list what is available. The tools do not write specs. They return instructions, and the agent writes the files itself.

Over HTTP, `dashboard/routes/mcp.ts` answers with the same tools and prompts. One server works for all projects there, so both `index.ts` files add a required `projectPath` to each of them. It never reaches your handler: the context is already about the right project.

### Dashboard server

| File in `src/dashboard` | Task |
| --- | --- |
| `multi-server.ts` | Starts and stops everything |
| `app.ts` | Puts the HTTP server together: security checks first, then the routes |
| `access.ts` | The role that each route needs, and who asks |
| `auth-choice.ts`, `auth-folder.ts` | Read and save whether there is a login, and keep its file out of projects |
| `accounts.ts`, `sign-in-tries.ts` | People, passwords, sessions, links and tokens in `auth.db`, with better-auth. Opened only with a login. Every change of who may do what goes through `changePeople` |
| `company-login.ts`, `oidc.ts`, `providers.ts` | The company login: its settings and everything on the way to the provider and back, the OpenID Connect part with the functions of better-auth, and what differs between providers. `accounts.ts` decides who gets in |
| `directory-login.ts`, `active-directory.ts` | The login with Active Directory: its settings, limits and regular checks, and the questions to a domain controller over LDAPS, with ldapts. `accounts.ts` decides who gets in |
| `group-roles.ts` | Which role the groups of a person give |
| `review-history.ts` | Who asked for a review and who decided, also in `auth.db` |
| `routes/` | One file per topic: projects, specs, steering, approvals, jobs, changelog, signing in, start at login, and MCP over HTTP |
| `project-manager.ts` | Follows the project list and holds the parser, watcher and approvals of each project |
| `websocket-hub.ts` | Tells open browser tabs what changed |
| `watcher.ts`, `watch-files.ts` | Notice changed files |
| `approval-storage.ts` | Reviews, answers and document versions |
| `job-scheduler.ts` | Cleanup jobs |
| `activity.ts`, `tasks.ts` | Data for the pages Activity and Tasks |

Read and write project files with `project-files.ts`. It refuses paths outside the project.

### Dashboard UI

A React app, built with Vite and Tailwind. It loads nothing from other websites.

| Folder in `src/dashboard_frontend/src` | Contents |
| --- | --- |
| `app/` | Frame of the app: routes, sidebar, search, shortcuts, theme |
| `api/` | Requests to the server, live updates, selected project |
| `pages/` | One folder per page |
| `ui/` | Buttons, fields, dialogs, menus |
| `table/` | Sorting, filters and columns of all tables |
| `markdown/` | Showing documents and marking text for comments |
| `editor/` | Markdown editor |
| `diff/` | Comparison of two versions |
| `notifications/` | Messages and sounds |
| `styles/` | Colours, fonts and base styles |
| `lib/` | Small shared functions |
| `locales/` | Translations |

`npm run build` puts the finished UI into `dist/dashboard/public`, where the dashboard server serves it.

### npm package

`npm run build` packs the server and all packages it uses into a few files in `dist`, with `scripts/vite.server.config.ts`. npm then has nothing else to install. Windows needs more than a minute to unpack the thousands of files otherwise, and AI tools do not wait that long.

- **Packages belong in `devDependencies`,** also those that the server uses. The release check refuses `dependencies`.
- **Files that the server reads** are found with `src/package-files.ts`, because `import.meta.url` of any other file is wrong after packing. `scripts/copy-static.cjs` copies them.
- **The server loads all its code at the start,** because an update with `npx` replaces the files while it runs. The build fails when something is loaded later.
- **Licences:** `scripts/licenses.mjs` writes the texts of all packages inside into `dist/licenses.md`. The build fails when a licence is new or has no text. Some packages contain others: `scripts/nested-packages.ts` finds those that a source map or a comment names.
- **Stack traces:** the code is not minified, so functions keep their names, and a comment such as `// src/dashboard/app.ts` stands above each source file. Get the same version with `npm pack @pimzino/spec-workflow-mcp@<version>`, go to the line and read upwards to that comment.

### VS Code extension

A separate npm project with its own version and changelog. It does not need a running dashboard. It reads and writes files with the same code as the dashboard server, so a change in `src/core` or `src/dashboard` can also change the extension.

| Folder in `vscode-extension` | Contents |
| --- | --- |
| `src/host/` | Runs in VS Code: files, comments and decisions in the editor |
| `src/webview/` | The view in the side bar, a React app |
| `src/shared/` | Messages between the two |
| `src/locales/` | Texts that the dashboard does not have |
| `test/`, `e2e/` | Unit tests, and tests of the packed extension in a real VS Code |

## Add a tool

1. Create `src/tools/my-tool.ts` with a definition and a handler:

   ```typescript
   import type { Tool } from '@modelcontextprotocol/server';
   import { ToolContext, ToolResponse } from '../types.js';
   import { resolveProject } from './project.js';

   export const myTool: Tool = {
     name: 'my-tool',
     description: 'What it does and when the agent should call it.',
     inputSchema: {
       type: 'object',
       properties: {
         specName: { type: 'string', description: 'Name of the specification' }
       },
       required: ['specName']
     },
     annotations: { title: 'My Tool', readOnlyHint: true }
   };

   export async function myToolHandler(args: { specName: string }, context: ToolContext): Promise<ToolResponse> {
     const project = resolveProject(context);
     return { success: true, message: `Found ${args.specName} in ${project.agentPath}` };
   }
   ```

2. Add `[myTool, myToolHandler]` to the list in `src/tools/index.ts`. The arguments are checked against `inputSchema` before your handler runs.
3. Add a test in `src/tools/__tests__`.
4. Describe the tool in [TOOLS-REFERENCE.md](TOOLS-REFERENCE.md). A test fails if you forget it.

Use `project.path` to open files. Use `project.agentPath` in answers, because the agent can see the folder under another path, for example in Docker.

## Add a dashboard route

1. Add the route to the matching file in `src/dashboard/routes`. Routes about one project find it in `request.project`:

   ```typescript
   app.get<{ Params: { name: string } }>('/specs/:name/example', async ({ project, params }) => {
     const spec = await project.parser.getSpec(params.name);
     if (!spec) throw new UserError('Spec not found', 404);
     return { name: spec.name };
   });
   ```

   This one answers at `/api/projects/<projectId>/specs/<name>/example`.
2. Describe the body and the query with a `schema`. Wrong input then gets an answer with the reason.
3. Throw a `UserError` for everything the user can fix. Other errors are logged and answered with "Internal server error". If the VS Code extension uses the same code, name the translated text as well: the third argument is its key and its values.
4. Add the route to `src/dashboard/access.ts` with the role it needs, and to the list in `e2e/login.spec.ts`. The dashboard does not start with a route that has no role.
5. Add a test in `e2e`.
6. Call it from the UI in `src/dashboard_frontend/src/api`.

## Add or change a translation

The dashboard and the extension have 11 languages. The extension uses the texts of the dashboard in `src/dashboard_frontend/src/locales` and adds its own in `vscode-extension/src/locales`. The names of its commands and settings are in `vscode-extension/package.nls.*.json`. The MCP server speaks English only.

**Add a text:** add the key to `en.json`, then to the ten other files. Use it with `t('section.key')`. Keep placeholders such as `{{count}}` unchanged. Then run:

```bash
npm run validate:i18n
```

**Add a language:** copy `en.json` in both folders, translate it, and add the code to the list in `src/dashboard_frontend/src/i18n.ts`, `vscode-extension/src/locales/own.ts`, `dashboard.ts` next to it, and `scripts/validate-i18n.js`.

## Write documentation

The guides are in English only. The README exists in all 11 languages.

- Describe only what you have tried.
- Write each fact in one place and link to it from others.
- The **Connect** page of the dashboard takes the HTTP setups from `CLIENTS.md`: the first code block of a tool, the first file name and the last link. Texts that need a translation are in `connect` in the language files.
- Use short sentences and plain words.

`src/__tests__/docs.test.ts` compares the options, environment variables, tools and prompts in the docs with the code.

## Record the pictures and GIFs

The files in `docs/images` show the real dashboard with demo projects. Record them again when the design changes:

```bash
npm run build
npm run record:media
```

This takes several minutes. To record only some of them, add their names: `npm run record:media review overview`. The names are in `scripts/readme-media/record.ts`, the demo projects in `demo.ts` next to it.

You need the browser from the [browser tests](#test) and [ffmpeg](https://ffmpeg.org). If `ffmpeg` is not in your `PATH`, set `FFMPEG_PATH` to the program.

The README links to the pictures on the `main` branch, because npmjs.com shows the README too. New pictures therefore appear there after the merge.
