# Configuration

- [Command](#command)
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

`@latest` gives you the newest version. To stay on one version, write its number instead, such as `@3.0.0`. A range such as `^3.3.0` never gets `2027.1.0` or newer.

## Options

| Option | Default | What it does |
| --- | --- | --- |
| `--dashboard` | off | Starts the dashboard and the MCP server for all projects |
| `--port <number>` | `5000` | Port of the dashboard, from 1024 to 65535 |
| `--no-open` | off | Does not open the browser when the dashboard starts |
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
- **Updates.** It stays on the version that you turned on, until you run `on` again. Do that too after you remove the version of Node.js it uses.
- **If it stops.** On macOS and Linux it starts again after an error, at the latest after 30 seconds. On Windows it starts with the next login.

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
| `SPEC_WORKFLOW_BIND_ADDRESS` | dashboard | `127.0.0.1` | Network address the dashboard listens on |
| `SPEC_WORKFLOW_ALLOW_EXTERNAL_ACCESS` | dashboard | `false` | Must be `true` for any address that is not local |
| `SPEC_WORKFLOW_ALLOWED_HOSTS` | dashboard | empty | Host names you open the dashboard on, separated by commas. `localhost` and IP addresses always work |
| `SPEC_WORKFLOW_RATE_LIMIT_ENABLED` | dashboard | `true` | Limits each client to 120 requests per minute. The files of the page and the calls of agents do not count |
| `SPEC_WORKFLOW_CORS_ENABLED` | dashboard | `true` | Sends CORS headers for the dashboard's own address. Other websites cannot read your data or change anything either way |
| `SPEC_WORKFLOW_HOST_PATH_PREFIX` | both | empty | For Docker: start of the project paths on your computer |
| `SPEC_WORKFLOW_CONTAINER_PATH_PREFIX` | both | empty | For Docker: the same folder inside the container |

The examples on this page set variables in Bash. In PowerShell, write `$env:SPEC_WORKFLOW_HOME = "C:\path"` on its own line first.

Write `true` or `false` for switches. Any other value counts as not set.

The two path variables work only together. The [Docker setup](../containers/README.md) sets them for you.

## Browsers

The dashboard needs Chrome or Edge 114, Firefox 125, Safari 17 or newer. Other browsers based on Chrome need the same version as Chrome.

## Network access

**The dashboard has no login.** It listens only on your own computer unless you change that.

To use it from another computer, put a [reverse proxy with a login](#reverse-proxy) in front of it. Do not open the dashboard itself to a network. Anybody on that network could then:

- read your specs, change them and delete them
- approve requests, and change the tasks and prompts that your agent follows
- add any folder of your computer as a project, create a `.spec-workflow` folder in it, and read the documents in that folder

The connection is not encrypted either.

`SPEC_WORKFLOW_BIND_ADDRESS` and `SPEC_WORKFLOW_ALLOW_EXTERNAL_ACCESS` exist for containers and proxies that cannot reach `127.0.0.1`. If you set them, make sure that only the proxy can reach the port.

## Reverse proxy

A reverse proxy adds HTTPS and a login. Leave the dashboard on `127.0.0.1` and tell it the public host name:

```bash
SPEC_WORKFLOW_ALLOWED_HOSTS=dashboard.example.com npx -y @pimzino/spec-workflow-mcp@latest --dashboard --no-open
```

The proxy must pass on WebSocket connections, or the page does not update by itself. An example for nginx:

```nginx
server {
    listen 443 ssl;
    server_name dashboard.example.com;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    auth_basic "Dashboard";
    auth_basic_user_file /etc/nginx/.htpasswd;

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
```

`/mcp` is behind the proxy too. It works on projects of the computer that runs the dashboard, not on those of the visitor.

Behind a proxy, all visitors share one rate limit, because the dashboard sees only the address of the proxy.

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
| `settings.json` | Automation jobs |
| `job-execution-history.json` | Results of these jobs |
| `audit.log`, `audit-<date>.log` | Requests to the dashboard, one file per day, kept for 30 days. Requests that were rejected for their host name, their origin or the rate limit are not in it |
| `migration.log` | Conversion of implementation logs from older versions |

Theme, language and sound are saved in your browser.
