# Docker

This runs the dashboard in a container. The MCP server still runs on your computer, started by your AI tool.

You only need this if you do not want to run the dashboard with `npx`. There is no published image: you build it from this repository.

## Start

You need Docker with Compose, and [Node.js](../README.md#install) for the MCP server.

```bash
git clone https://github.com/Pimzino/spec-workflow-mcp.git
cd spec-workflow-mcp/containers
mkdir -p ~/.spec-workflow-mcp
docker compose up --build -d
```

Create the folder `~/.spec-workflow-mcp` yourself, as above. If Docker creates it, it belongs to `root` and the dashboard cannot write to it.

Open http://localhost:5000. Then add the MCP server to your AI tool as described in the [installation](../README.md#1-add-the-server-to-your-ai-tool). Your projects appear when the AI tool starts.

Agents find the dashboard in the container by themselves and send you links to it. There are two exceptions: the port on your computer differs from the port in the container, or `DASHBOARD_HOST` is a single address of your network. The agent then says that no dashboard is running, but its reviews still arrive.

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
| `DASHBOARD_HOST` | `127.0.0.1` | Address on your computer that the port is open on. `0.0.0.0` opens it to your network, without a login |
| `SPEC_WORKFLOW_RATE_LIMIT_ENABLED` | `true` | See [environment variables](../docs/CONFIGURATION.md#environment-variables) |
| `SPEC_WORKFLOW_ALLOWED_HOSTS` | empty | See [environment variables](../docs/CONFIGURATION.md#environment-variables) |

On Windows, set `HOST_PROJECT_ROOT` and `HOME` yourself, for example in `.env`.

The dashboard has no login. Read [network access](../docs/CONFIGURATION.md#network-access) before you change `DASHBOARD_HOST`. For access from outside, use a [reverse proxy](../docs/CONFIGURATION.md#reverse-proxy).

The container runs without root rights. It can write to `~/.spec-workflow-mcp` and to everything in `HOST_PROJECT_ROOT`, which is your whole home directory unless you change it. Set it to the folder with your projects.

## Problems

**A project is missing.** It must be inside `HOST_PROJECT_ROOT`.

**"port is already allocated".** Choose another port: `DASHBOARD_PORT=8080 docker compose up -d`.

**Permission denied.** The container uses the user ID 1000. The folders must be writable for this user.

**The build stops without a clear error.** It needs about 4 GB of memory. If Docker has less, build the application on your computer first. Run this in the root of the repository:

```bash
npm ci && npm run build
docker build -f containers/Dockerfile.prebuilt -t containers-spec-workflow-mcp .
cd containers && docker compose up -d
```

## Test the image

This builds both images and lets a real MCP server on your computer work with the dashboard in the container. Run it in the root of the repository:

```bash
npm ci && npm run build
node containers/test-docker.mjs
```
