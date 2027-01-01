# Configuration

- [Command](#command)
- [Stay on one version](#stay-on-one-version)
- [Options](#options)
- [Start at login](#start-at-login)
- [Environment variables](#environment-variables)
- [Browsers](#browsers)
- [Network access](#network-access)
- [Reverse proxy](#reverse-proxy)
- [Where files are stored](#where-files-are-stored)

There is no configuration file.

## Command

```bash
npx -y @pimzino/spec-workflow-mcp@latest [path] [options]
```

The command does one of two jobs:

- **Dashboard** (`--dashboard`): shows all projects, and is their MCP server at `/mcp`. You start it once and leave it running. It ignores `path`.
- **MCP server over stdio** (default): works for one project. Your AI tool starts and stops it. `path` is the project. Without it, the server uses the folder it was started in.

[Setup per AI tool](CLIENTS.md) explains both.

## Stay on one version

`@latest` gets every new version as soon as it is out. To decide yourself when to update, write a number instead of `latest`, in the configuration of your AI tool and in the commands you run:

```text
@pimzino/spec-workflow-mcp@2027.1.0
```

To update, read the [release notes](https://github.com/Pimzino/spec-workflow-mcp/releases) and change the number. From 2027.1.0, the package contains all packages it uses, so the number fixes those too.

- **Commands that the dashboard, your agent or the terminal show** contain `@latest`. Write your number there too.
- **You then get no updates by themselves, also no security fixes.** Only the [newest version](../SECURITY.md#supported-versions) gets those.
- **Start at login** always [stays on one version](#start-at-login).
- **Claude Code plugins:** the two over stdio always start `@latest`. To stay on one version, [add the server yourself](CLIENTS.md#claude-code-1) instead. The one over HTTP uses the dashboard that you started, in the version you chose for that.
- **A range** such as `^3.3.0` never gets `2027.1.0` or newer.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `--dashboard` | off | Starts the dashboard and the MCP server for all projects |
| `--port <number>` | `5000` | Port of the dashboard, from 1024 to 65535 |
| `--no-open` | off | Does not open the browser when the dashboard starts |
| `--auth <off\|password\|accounts\|external>` | the saved choice, at first `off` | Who has to [sign in](LOGIN.md). Use it with `--dashboard` or `--start-at-login on` |
| `--auth-link [username]` | | Prints a link that [sets the password](LOGIN.md#a-forgotten-password) of the running dashboard. With accounts, it needs the username once there is somebody |
| `--start-at-login <on\|off\|status>` | | Starts the dashboard [whenever you log in](#start-at-login) |
| `--no-shared-worktree-specs` | off | Gives a [git worktree](USER-GUIDE.md#git-worktrees) its own specs. With `--dashboard`, it counts for every worktree of agents that connect over HTTP |
| `--help` | | Prints the options |

An unknown option stops the command with an error.

For example, start the dashboard on another port without opening the browser:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080 --no-open
```

## Start at login

The dashboard can start by itself when you log in to your computer, without a terminal and without opening the browser. Stop a dashboard that you started yourself first. Then run:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

It starts at once, and you see its address when it answers. If something is in the way, such as another program on the port, you see the reason and nothing is changed. If the dashboard itself cannot start, you see its log and start at login is off.

| To | Run |
| --- | --- |
| see whether it is on and running | `npx -y @pimzino/spec-workflow-mcp@latest --start-at-login status` |
| update it | `npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on` |
| change the port | `npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on --port 8080` |
| stop it and remove everything | `npx -y @pimzino/spec-workflow-mcp@latest --start-at-login off` |

- **Settings.** It keeps the port, `--no-shared-worktree-specs` and the [environment variables](#environment-variables) from the terminal where you ran `on`. When you run `on` again, settings you do not give stay as they are. To start from the defaults, turn it off first.
- **Updates.** It keeps the version that you turned it on with. With `npx`, it makes a copy of the program and starts that, so nothing new runs at login until you run `on` again. Do that too after you remove the version of Node.js it uses.
- **Login.** A [login](LOGIN.md) that you turn on stays on. To choose it here, add `--auth password` or `--auth accounts` to `on`.
- **If it stops.** On macOS and Linux it starts again after an error, at the latest after 30 seconds. On Windows it starts with the next login. If it needs a decision from you, such as about the login, it stays off and the log says why.

| System | What it adds for your user, without administrator rights |
| --- | --- |
| macOS | A file in `~/Library/LaunchAgents`. **System Settings > General > Login Items** shows it |
| Windows | A value in `HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run`. **Settings > Apps > Startup** shows it. A console window can appear for a moment at login |
| Linux | A systemd user unit. It runs while you are logged in. On a server, `loginctl enable-linger` keeps it running without you |

Its settings, its log and, with `npx`, a copy of the program are in `.spec-workflow-mcp-start-at-login` in your home directory. With another `SPEC_WORKFLOW_HOME`, it is a dashboard of its own, so run all commands above with the same value.

In Docker, the [restart policy of the container](../containers/README.md#start) does this.

## Environment variables

For the dashboard, set them in the terminal before you start it. For an MCP server over stdio, set them in the configuration of your AI tool, in most tools with `"env"`:

```json
{
  "mcpServers": {
    "spec-workflow": {
      "command": "npx",
      "args": ["-y", "@pimzino/spec-workflow-mcp@latest", "/path/to/your/project"],
      "env": { "SPEC_WORKFLOW_HOME": "/path/to/folder" }
    }
  }
}
```

"MCP server" in this table means a server over stdio.

| Variable | Used by | Default | What it does |
| --- | --- | --- | --- |
| `SPEC_WORKFLOW_HOME` | both | `~/.spec-workflow-mcp` | Folder for the [shared state](#shared-state). The dashboard and all MCP servers need the same value |
| `SPEC_WORKFLOW_SHARED_ROOT` | both | the project, or the main checkout for a git worktree | Folder that holds `.spec-workflow`. Use it to keep the specs outside the project. If you set it for the dashboard, all projects of agents over HTTP share this one folder |
| `SPEC_WORKFLOW_AUTH` | dashboard | the saved choice | Who has to [sign in](LOGIN.md), like `--auth` |
| `SPEC_WORKFLOW_BIND_ADDRESS` | dashboard | `127.0.0.1` | Network address the dashboard listens on. Any address that is not local needs a [login](LOGIN.md) |
| `SPEC_WORKFLOW_ALLOWED_HOSTS` | dashboard | empty | Host names you open the dashboard on, separated by commas. They need a [login](LOGIN.md). `.example.com` stands for all names below it. `localhost` and IP addresses always work |
| `SPEC_WORKFLOW_PUBLISHED_ADDRESS` | dashboard | empty | For Docker: address of your computer on which the port is open. The Compose file sets it |
| `SPEC_WORKFLOW_RATE_LIMIT_ENABLED` | dashboard | `true` | Limits each client to 120 requests per minute. With a login, each signed-in person is a client. The files of the page and the calls of agents do not count |
| `SPEC_WORKFLOW_CORS_ENABLED` | dashboard | `true` | Sends CORS headers for the dashboard's own address. Other websites cannot read your data or change anything either way |
| `SPEC_WORKFLOW_HOST_PATH_PREFIX` | both | empty | For Docker: start of the project paths on your computer |
| `SPEC_WORKFLOW_CONTAINER_PATH_PREFIX` | both | empty | For Docker: the same folder inside the container |

The examples on this page set variables in Bash. In PowerShell, write `$env:SPEC_WORKFLOW_HOME = "C:\path"` on its own line first.

Write `true` or `false` for switches. Any other value counts as not set.

The two path variables work only together. The [Docker setup](../containers/README.md) sets them for you.

## Browsers

The dashboard needs Chrome or Edge 114, Firefox 125, Safari 17 or newer. Other browsers based on Chrome need the same version as Chrome.

## Network access

The dashboard listens only on your own computer unless you change that. Without a [login](LOGIN.md), it refuses to start with any other address or host name. Anybody who could reach it could then:

- read your specs, change them and delete them
- approve requests, and change the tasks and prompts that your agent follows
- add any folder of your computer as a project, create a `.spec-workflow` folder in it, and read the documents in that folder

[Login, and access from other devices](LOGIN.md) shows how to open it safely: with a password or accounts, through a tunnel, behind a proxy and in Docker.

## Reverse proxy

See [Your own proxy](LOGIN.md#your-own-proxy). It has an example for nginx.

## Where files are stored

### In your project

The server creates `.spec-workflow` in your project when it starts, or over HTTP with the first call of an agent.

| Path in `.spec-workflow` | Contents |
| --- | --- |
| `specs/<name>/` | `requirements.md`, `design.md`, `tasks.md` and the folder `Implementation Logs` |
| `steering/` | `product.md`, `tech.md`, `structure.md` |
| `approvals/` | Review requests, your answers and earlier versions of the documents |
| `archive/` | Archived specs and their approvals |
| `templates/` | Default templates. Written again after every start |
| `user-templates/` | [Your own templates](USER-GUIDE.md#custom-templates) |

You can commit this folder to share the specs with your team. Leave out `approvals/` and `templates/` if you do not want them in your history.

Documents and folders inside `.spec-workflow` cannot be links to places outside the project. To keep the specs elsewhere, make the whole `.spec-workflow` folder a link or set `SPEC_WORKFLOW_SHARED_ROOT`.

### Shared state

These files are in `~/.spec-workflow-mcp`, or in `SPEC_WORKFLOW_HOME` if you set it.

| File | Contents |
| --- | --- |
| `activeProjects.json` | The list of projects |
| `activeSession.json` | Address of the running dashboard |
| `settings.json` | Automation jobs, and who has to sign in |
| `auth.db` | With a [login](LOGIN.md): people, passwords, sessions, access tokens, who decided, and the settings of the company login and Active Directory with their secrets. Only your user can read it. Never commit or share it |
| `job-execution-history.json` | Results of these jobs |
| `audit.log`, `audit-<date>.log` | Requests to the dashboard, one file per day, kept for 30 days. With a login, they name the person and the token, and who was invited, changed or removed. Requests that were rejected for their host name, their origin or the rate limit are not in it |
| `migration.log` | Conversion of implementation logs from older versions |

Theme, language and sound are saved in your browser.
