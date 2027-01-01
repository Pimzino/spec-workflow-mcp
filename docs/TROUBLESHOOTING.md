# Troubleshooting

Find what you see, then do what it says. In the examples, replace `/path/to/your/project` with your project.

**The server does not start**

- ["Connection closed" or "Failed to connect"](#connection-closed-or-failed-to-connect)
- ["Spec Workflow needs Node.js 26 or newer"](#spec-workflow-needs-nodejs-26-or-newer)
- ["Project path does not exist"](#project-path-does-not-exist)
- ["Cannot find package"](#cannot-find-package)
- ["Failed to create directory"](#failed-to-create-directory)
- [Specs end up in the wrong folder](#specs-end-up-in-the-wrong-folder)

**The dashboard**

- ["Port 5000 is already in use", or the page shows "403"](#port-5000-is-already-in-use-or-the-page-shows-403)
- ["Dashboard is already running"](#dashboard-is-already-running)
- [It does not start at login](#it-does-not-start-at-login)
- [My project is missing](#my-project-is-missing)
- [A project I removed is back](#a-project-i-removed-is-back)
- ["The dashboard did not start. People on other devices may be able to open it"](#the-dashboard-did-not-start-people-on-other-devices-may-be-able-to-open-it)
- ["It is not clear whether it has a login"](#it-is-not-clear-whether-it-has-a-login)
- ["This dashboard has no login, so it only answers on the computer it runs on"](#this-dashboard-has-no-login-so-it-only-answers-on-the-computer-it-runs-on)
- [My agent stopped working after I turned on the login](#my-agent-stopped-working-after-i-turned-on-the-login)
- [I cannot sign in](#i-cannot-sign-in)
- ["Host not allowed" or "Origin not allowed"](#host-not-allowed-or-origin-not-allowed)
- ["Too many requests"](#too-many-requests)
- [The page does not update](#the-page-does-not-update)
- [The page stays empty](#the-page-stays-empty)
- ["This page could not load" and "Not found"](#this-page-could-not-load-and-not-found)

**Reviews and tasks**

- [I approved, but the agent does not continue](#i-approved-but-the-agent-does-not-continue)
- [The agent continues without my approval](#the-agent-continues-without-my-approval)
- [No review appears](#no-review-appears)
- ["The document has changed. Read the new version before you decide."](#the-document-has-changed-read-the-new-version-before-you-decide)
- ["There is no document at this path"](#there-is-no-document-at-this-path)
- ["The document cannot be read right now"](#the-document-cannot-be-read-right-now)
- ["Open these to decide"](#open-these-to-decide)
- [An approved document shows as a draft](#an-approved-document-shows-as-a-draft)
- ["This document cannot be shown with its formatting"](#this-document-cannot-be-shown-with-its-formatting)
- ["Image not found"](#image-not-found)
- ["Tasks document has format errors", or tasks are missing](#tasks-document-has-format-errors-or-tasks-are-missing)
- [Finished tasks have no implementation log](#finished-tasks-have-no-implementation-log)
- [A diagram shows an error](#a-diagram-shows-an-error)
- ["Exceeds maximum allowed tokens"](#exceeds-maximum-allowed-tokens)
- [My changes to a template disappear](#my-changes-to-a-template-disappear)
- ["Skipping ... path escapes allowed directories"](#skipping--path-escapes-allowed-directories)

[Report a problem](#report-a-problem)

## The server does not start

### "Connection closed" or "Failed to connect"

**Over HTTP** (the configuration has a `url`), the dashboard does not run, or it runs on another port. [Start it](../README.md#1-start-the-dashboard), compare its address with the one in your configuration, and connect again. In Claude Code, run `/mcp` and choose **Reconnect**.

**Over stdio** (the configuration has a `command`), the server stopped, and your AI tool hides the reason. Start it yourself with the same path:

```bash
npx -y @pimzino/spec-workflow-mcp@latest /path/to/your/project
```

If you see `Project registered`, the server works. Stop it with Ctrl+C, restart your AI tool and compare its configuration with [Setup per AI tool](CLIENTS.md). Otherwise the text tells you what is wrong.

If the command works but the AI tool still fails, the first download may have taken longer than the tool waits. Try again now that the package is there.

### "Spec Workflow needs Node.js 26 or newer"

Install the current LTS version from [nodejs.org](https://nodejs.org) and restart your AI tool. `node --version` shows which version you have.

If the version is right in the terminal but the message stays, your AI tool uses another installation of Node.js. Remove the old one, or write the full path of the new `npx` as `command`.

### "Project path does not exist"

Over HTTP, the agent gave a path that does not exist where the dashboard runs. Tell it the full path of your project. In Docker, the project must be inside [`HOST_PROJECT_ROOT`](../containers/README.md#settings).

Over stdio, the path in your configuration must exist on the computer where the server runs.

- Check it for typing errors. On Windows, write `C:\\Users\\you\\project` in JSON.
- If your AI tool runs in a container, use the path inside that container.

"Access to system directory not allowed" means that the path is in a folder such as `/etc` or `C:\Windows`. Use another folder.

### "Cannot find package"

The download is incomplete. Delete the npx cache and start again:

```bash
npm cache npx rm --force
```

### "Failed to create directory"

The full message names `.spec-workflow-mcp` in your home directory. Your AI tool runs the server in a sandbox that may not write there. This happens with Codex, for example. Choose a folder it may write to and set it in the configuration of your AI tool:

```toml
[mcp_servers.spec-workflow.env]
SPEC_WORKFLOW_HOME = "/path/to/your/project/.spec-workflow-mcp"
```

Start the dashboard with the same folder, or it does not find the project:

```bash
SPEC_WORKFLOW_HOME=/path/to/your/project/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

Add `.spec-workflow-mcp` to your `.gitignore`.

### Specs end up in the wrong folder

- **In the root of the repository instead of a subfolder.** This is intended: a repository has one `.spec-workflow` folder. To use another place, set [`SPEC_WORKFLOW_SHARED_ROOT`](CONFIGURATION.md#environment-variables).
- **In the main checkout instead of the worktree.** Also intended. See [Git worktrees](USER-GUIDE.md#git-worktrees).
- **In the folder where you started the AI tool** (stdio). The path is missing in your configuration. In Claude Code, check that `--` stands before `npx`.

## The dashboard

### "Port 5000 is already in use", or the page shows "403"

Another program uses port 5000. On a Mac this is often AirPlay Receiver, which answers with "403". Use another port:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080
```

Change the port in the address of your AI tool too. Agents over stdio find the new address by themselves.

### "Dashboard is already running"

One dashboard is enough for all projects. Open the address in the message. To start a new one, first stop the old one where it runs: with Ctrl+C in its terminal or with the `kill` command from the message. A dashboard in Docker is stopped with [`docker compose down`](../containers/README.md#start).

### It does not start at login

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login status
```

- **"Start at login is off."** Turn it on with `on` instead of `status`. If you set `SPEC_WORKFLOW_HOME` then, set it for this command too.
- **"The dashboard is not running now."** Open the log it names. The reason is at the end. Then run the command with `on`. This also repairs it when the Node.js it used is gone.
- **The log is empty.** You or your company may have switched it off. Look at **Login Items** on macOS or **Startup** on Windows.

On a Mac, the dashboard may ask for access to folders such as **Documents** the first time. Allow it if your projects are there.

### My project is missing

A project appears when an agent makes its first call, or over stdio when your AI tool starts the server for it.

1. Open the project in your AI tool and check that `spec-workflow` is connected. In Claude Code, `/mcp` shows it.
2. Over HTTP, ask the agent for a spec. Opening the project is not enough.
3. If you use stdio and set `SPEC_WORKFLOW_HOME`, the dashboard and the AI tool need the same value.
4. If the dashboard runs in Docker, the project must be inside [`HOST_PROJECT_ROOT`](../containers/README.md#settings).

### A project I removed is back

A project returns to the list when an agent opens it again. To keep it out, remove the server from the configuration of that project first.

### "The dashboard did not start. People on other devices may be able to open it"

You set an address or a name that is not your own computer, and the dashboard has no login. Choose one with `--auth`, or remove the setting that the message names. See [login](LOGIN.md#choose-who-has-to-sign-in). In a container, do not remove `SPEC_WORKFLOW_BIND_ADDRESS`: [login in Docker](LOGIN.md#docker) says what to do there.

### "It is not clear whether it has a login"

`settings.json` or `auth.db` is missing or damaged. The dashboard does not guess. See [what to do](LOGIN.md#what-a-login-protects-and-what-it-does-not).

### "This dashboard has no login, so it only answers on the computer it runs on"

Your request came from another computer, or through a proxy or a tunnel. Turn on a [login](LOGIN.md). If you are on the same computer, a proxy program or a browser extension may add headers such as `Via`. Switch it off for `localhost`.

### My agent stopped working after I turned on the login

It needs an access token. Open **Connect** in the dashboard, create one and copy the setup again. An agent may say "401", "needs authentication" or "failed to connect".

With [accounts](LOGIN.md#roles), the token of a reviewer works only for projects in the list, and the token of a viewer does not work at all.

"This token is paused" means that its owner has the [company login](LOGIN.md#company-login) and has not signed in for 7 days, or has no role any more. After the next sign-in, it works again. With [Active Directory](LOGIN.md#active-directory), it means that the person has no access any more, or that the domain has not answered for 24 hours.

### I cannot sign in

- **"Too many tries":** wait, or use a device that you signed in with before. A link from [`--auth-link`](LOGIN.md#a-forgotten-password) always works.
- **"This link no longer works":** it was used, a newer one replaced it, or it is too old. Ask an admin for another, or use `--auth-link`.
- **The company login lets nobody in:** the page says what to do. The output of the dashboard has a line that starts with "Company login:" and says what was wrong. Most often, the client secret at the provider has run out, or its groups do not reach the dashboard. **Sign in to try** under **Settings > Login > Company login** shows the groups.
- **Active Directory lets nobody in:** open **Settings > Login > Active Directory**. It says what is wrong right now, and **Connection > Test** goes through everything. The output of the dashboard has a line that starts with "Active Directory:". Most often, the password of the service account was changed, or the certificate of a domain controller has expired.
- **Active Directory lets one person not in:** use **Try a person** on the same page. It says why. See also [wrong passwords and locked accounts](LOGIN.md#wrong-passwords-and-locked-accounts).
- **"This connection is not encrypted":** open the dashboard with `https://`. See [in your network](LOGIN.md#in-your-network).
- **"Origin not allowed":** see below.

### "Host not allowed" or "Origin not allowed"

You open the dashboard on a name it does not know. Start it with this name:

```bash
SPEC_WORKFLOW_ALLOWED_HOSTS=dashboard.example.com npx -y @pimzino/spec-workflow-mcp@latest --dashboard --auth password
```

See [your own proxy](LOGIN.md#your-own-proxy).

### "Too many requests"

The dashboard answers 120 requests per minute for each client. Calls of agents over HTTP do not count. Wait a moment, the page tries again by itself. If this happens often, for example behind a reverse proxy, set [`SPEC_WORKFLOW_RATE_LIMIT_ENABLED=false`](CONFIGURATION.md#environment-variables).

### The page does not update

The page says "Not connected" when it lost the dashboard. Check that the dashboard still runs in its terminal. The page connects again by itself. Behind a reverse proxy, check that it [passes on WebSocket connections](LOGIN.md#your-own-proxy).

### The page stays empty

Your browser may be too old. See [supported browsers](CONFIGURATION.md#browsers).

### "This page could not load" and "Not found"

The dashboard still runs in an older version than its page, because `npx` has replaced its files with an update. Stop the dashboard and start it again. Nothing is lost.

## Reviews and tasks

### I approved, but the agent does not continue

The dashboard cannot send a message to your agent. Write "I reviewed it, continue" in the chat. The agent then reads your answer and your comments.

If the agent asks for the state again and again while you read, tell it: "Wait until I say that I reviewed it."

### The agent continues without my approval

Stop it and write: "Do not continue before the document is approved in the dashboard." Start the dashboard before you ask for a spec. If the agent does this often, try another model: some follow the workflow less strictly.

### No review appears

- Check that the right project is selected in the dashboard.
- The agent may have asked in the chat only. Write: "Request approval in the dashboard for the document you just wrote."

### "The document has changed. Read the new version before you decide."

The agent changed the document while you were reading. Nothing was recorded. The page shows the new text: read it, then decide. Your comments are still there.

### "There is no document at this path"

The agent asked for a review of a file that does not exist, or the file was moved or deleted. Reject the review and give the reason. Then ask the agent to write the document and to request a new review.

### "The document cannot be read right now"

The file exists, but the dashboard may not open it, or another program blocks it. Try again in a moment. If the message stays, check that you may read the file. In Docker, it must be readable for [user ID 1000](../containers/README.md#problems). You can reject the review in any case.

### "Open these to decide"

You selected documents over 2 MB in the list. Open each one and decide there. You can reject them from the list.

### An approved document shows as a draft

- **You or the agent changed the text after the approval.** An approval counts only for the text you read. Ask the agent to request a new review.
- **You approved it before version 3.0, and then cloned, copied or restored the project.** Older approvals do not always say which text they are about, so the dashboard cannot be sure. Ask the agent to request a new review if you want the status back. Otherwise just go on working.

### "This document cannot be shown with its formatting"

The document has a very large table or a very long block of text, so you see its Markdown source. You can comment and decide as usual. To get the formatting back, ask the agent to split the table or the block.

### "Image not found"

The image must be in the `assets` folder of the same spec, and the link must start with `assets/`. See [images](USER-GUIDE.md#images-and-diagrams).

### "Tasks document has format errors", or tasks are missing

Each task needs a hyphen, a marker, a number and a text on one line:

```markdown
- [ ] 1.2 Add the refund button
```

Tasks without a number, with a letter such as `1.a`, or with the text on the next line do not count. Tell the agent: "Fix the format of tasks.md. Use the tasks template."

### Finished tasks have no implementation log

Some agents skip this step. Write: "Log the implementation of task 1.2 with log-implementation."

### A diagram shows an error

Mermaid does not accept brackets in a label without quotes. Write `B["Platform::current()"]` instead of `B[Platform::current()]`, or ask the agent to fix the diagram.

### "Exceeds maximum allowed tokens"

Claude Code limits the size of a tool answer. A review with many comments can be larger. Claude Code then saves the answer to a file, and the agent can read it there. Ask it to do so if it does not.

`MAX_MCP_OUTPUT_TOKENS` raises the limit, but text of more than 50,000 characters always goes to a file.

### My changes to a template disappear

The server writes the files in `templates` again at every start. Put your version in [`user-templates`](USER-GUIDE.md#custom-templates).

### "Skipping ... path escapes allowed directories"

A folder inside `.spec-workflow` is a link to a place outside the project. Link the whole `.spec-workflow` folder instead, or set [`SPEC_WORKFLOW_SHARED_ROOT`](CONFIGURATION.md#environment-variables).

## Report a problem

Search the [existing issues](https://github.com/Pimzino/spec-workflow-mcp/issues) first, then [open a new one](https://github.com/Pimzino/spec-workflow-mcp/issues/new/choose). Include your operating system, your AI tool, the output of `node --version`, and the text you see when you [start the server yourself](#connection-closed-or-failed-to-connect).

Report security problems privately, as described in [SECURITY.md](../SECURITY.md).
