# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

Spec Workflow is an MCP server that makes your AI coding agent write a plan before it writes code. You review each part of the plan in a dashboard on your computer, and the agent continues only after you approve.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow is free and maintained by one person.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="A reader selects a sentence in a requirements document, comments on it, sends the comment to the agent and approves the next document" width="840">

## How it works

1. **You ask for a spec.** For example: "Create a spec for password reset by email."
2. **The agent writes three documents, one after the other:** requirements, design and tasks.
3. **You review each document in the dashboard.** Approve it, or comment on it and ask for changes. The agent waits for your decision before it goes on.
4. **The agent works through the tasks.** The dashboard shows the progress and a log of what was built.

Everything is stored as Markdown in the `.spec-workflow` folder of your project.

## The dashboard

The overview shows what waits for you and how far each spec is:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="Overview page with waiting reviews, the progress of each spec and recent activity" width="840">
</picture>

The task list follows the agent while it works:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="Three tasks of a spec change to done one after the other, then the logs show what was built" width="840">

Search finds every spec, document, task and review with Ctrl+K:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="Someone opens the search with Ctrl+K, types a few letters and opens a document, then a task" width="840">

## Install

You need [Node.js](https://nodejs.org) 26 or newer and an AI tool that supports MCP, such as Claude Code, Codex or Cursor.

### 1. Start the dashboard

Run this in a terminal and leave it open:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

It opens http://localhost:5000 in your browser. One dashboard shows all your projects. The dashboard is also the MCP server for all of them.

`@latest` gets every new version by itself. You can also [stay on one version](docs/CONFIGURATION.md#stay-on-one-version).

To start it whenever you log in, without a terminal, run this instead. It keeps its version until you run the command again. [Start at login](docs/CONFIGURATION.md#start-at-login) says how to turn it off:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

If you use VS Code, you can review in the [Spec Workflow extension](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp) instead.

### 2. Add the server to your AI tool

Most tools accept this configuration. You add it once, for all your projects.

```json
{
  "mcpServers": {
    "spec-workflow": {
      "type": "http",
      "url": "http://localhost:5000/mcp"
    }
  }
}
```

**Connect** in the dashboard shows the setup of each AI tool with your address, ready to copy.

[Setup per AI tool](docs/CLIENTS.md) says where it goes and which tools need another format. Restart the AI tool afterwards. The guide also shows the alternative, where your AI tool starts a server for each project over stdio.

### 3. Ask for your first spec

Write this to your agent:

```text
Create a spec for password reset by email
```

When the requirements are ready, they appear in the dashboard. The [user guide](docs/USER-GUIDE.md) takes you from there to finished tasks.

## Guides

- [User guide](docs/USER-GUIDE.md): from the first spec to finished tasks
- [Setup per AI tool](docs/CLIENTS.md)
- [Login](docs/LOGIN.md): a password, accounts for a team, single sign-on, Active Directory, access from other devices, Cloudflare Tunnel
- [Configuration](docs/CONFIGURATION.md): options, environment variables, stored files
- [Tools reference](docs/TOOLS-REFERENCE.md): the MCP tools and prompts
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [Development](docs/DEVELOPMENT.md)
- [Changelog](CHANGELOG.md)

## Contributing

Open an issue and agree on the change before you write code. Pull requests without an agreed issue are closed. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Security

The dashboard listens only on your own computer and has no login at first. Before you open it on other devices, [turn one on](docs/LOGIN.md). To report a security problem, follow [SECURITY.md](SECURITY.md).

## Licence

[GPL-3.0](LICENSE)

## Star history

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
