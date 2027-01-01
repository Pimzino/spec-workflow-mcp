# Docker

This runs the dashboard in a container, with the MCP server for all your projects.

You only need this if you do not want to run it with `npx`. There is no published image: you build it from this repository.

## Start

You need Docker with Compose.

```bash
git clone https://github.com/Pimzino/spec-workflow-mcp.git
cd spec-workflow-mcp/containers
mkdir -p ~/.spec-workflow-mcp
docker compose up --build -d
```

Create the folder `~/.spec-workflow-mcp` yourself, as above. If Docker creates it, it belongs to `root` and the dashboard cannot write to it.

The container starts again by itself after an error and whenever Docker starts, until you stop it. So you do not need [start at login](../docs/CONFIGURATION.md#start-at-login) here. Docker Desktop itself has the setting **Start Docker Desktop when you sign in to your computer**.

Open http://localhost:5000. Then add `http://localhost:5000/mcp` to your AI tool as described in the [installation](../README.md#2-add-the-server-to-your-ai-tool). Your projects appear when an agent makes its first call. Agents use the normal paths of your computer. The container translates them.

If your AI tool starts the server itself [over stdio](../docs/CLIENTS.md#stdio-the-alternative), you also need [Node.js](../README.md#install). These agents find the dashboard in the container by themselves and send you links to it. There are two exceptions: the port on your computer differs from the port in the container, or `DASHBOARD_HOST` is a single address of your network. The agent then says that no dashboard is running, but its reviews still arrive.

| To | Run in `containers` |
| --- | --- |
| see the log | `docker compose logs -f` |
| stop the dashboard | `docker compose down` |
| update it | `git pull && docker compose up --build -d` |

## Settings

Set these in the terminal before `docker compose up`, or copy `.env.example` to `.env` and change them there.

| Variable | Default | What it does |
| --- | --- | --- |
| `HOST_PROJECT_ROOT` | your home directory | Folder that contains all your projects. The container can read and write everything in it |
| `DASHBOARD_PORT` | `5000` | Port of the dashboard |
| `DASHBOARD_HOST` | `127.0.0.1` | Address on your computer that the port is open on. `0.0.0.0` opens it to your network, which needs a [login](../docs/LOGIN.md#docker) |
| `SPEC_WORKFLOW_AUTH` | the saved choice, at first `off` | Who has to sign in, see [login](../docs/LOGIN.md#docker) |
| `SPEC_WORKFLOW_RATE_LIMIT_ENABLED` | `true` | See [environment variables](../docs/CONFIGURATION.md#environment-variables) |
| `SPEC_WORKFLOW_ALLOWED_HOSTS` | empty | See [environment variables](../docs/CONFIGURATION.md#environment-variables) |

On Windows, set `HOST_PROJECT_ROOT` and `HOME` yourself, for example in `.env`.

Without a login, the dashboard starts only when the port is open on your computer alone. Read [login in Docker](../docs/LOGIN.md#docker) before you change `DASHBOARD_HOST`, and never change the line `ports:`. To sign in with Windows accounts, the container has to [find your domain controllers](../docs/LOGIN.md#active-directory-in-docker).

The container runs without root rights. It can write to `~/.spec-workflow-mcp` and to everything in `HOST_PROJECT_ROOT`, which is your whole home directory unless you change it. Set it to the folder with your projects.

## Problems

**A project is missing, or its path "does not exist".** It must be inside `HOST_PROJECT_ROOT`. For a git worktree, the main checkout must be inside it too.

**"port is already allocated".** Choose another port: `DASHBOARD_PORT=8080 docker compose up -d`.

**The container starts again and again.** `docker compose logs` shows why. Most likely the dashboard waits for you to choose a [login](../docs/LOGIN.md#docker).

**Permission denied.** The container uses the user ID 1000. The folders must be writable for this user.

**The build stops without a clear error.** It needs about 4 GB of memory. If Docker has less, build the application on your computer first. Run this in the root of the repository:

```bash
npm ci && npm run build
docker build -f containers/Dockerfile.prebuilt -t containers-spec-workflow-mcp .
cd containers && docker compose up -d
```

## Test the image

This builds both images and lets real agents on your computer work with the container, over HTTP and stdio. With Docker Desktop, [turn on host networking](https://docs.docker.com/engine/network/drivers/host/#docker-desktop) first. Run it in the root of the repository:

```bash
npm ci && npm run build
node containers/test-docker.mjs
```
