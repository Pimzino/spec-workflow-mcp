# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code extension](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)

Spec Workflow is an MCP server that makes your AI coding agent write a plan before it writes code. You review each part of the plan in a dashboard on your computer, and the agent continues only after you approve.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow is free and maintained by one person.

<!-- UI: screenshot slot. View: an open review of a design document with a Mermaid diagram, "Document" view, one comment on selected text, the three decision buttons visible. 1600x1000, light and dark. Save as docs/images/review-light.png and docs/images/review-dark.png and show them with a <picture> element. -->

## How it works

1. **You ask for a spec.** For example: "Create a spec for password reset by email."
2. **The agent writes three documents, one after the other:** requirements, design and tasks.
3. **You review each document in the dashboard.** Approve it, or comment on it and ask for changes. The agent waits for your decision before it goes on.
4. **The agent works through the tasks.** The dashboard shows the progress and a log of what was built.

Everything is stored as Markdown in the `.spec-workflow` folder of your project.

See it in use: [review and approval](https://www.youtube.com/watch?v=C-uEa3mfxd0) and [dashboard and specs](https://www.youtube.com/watch?v=g9qfvjLUWf8) (videos, recorded with an older version).

## Install

You need [Node.js](https://nodejs.org) 26 or newer and an AI tool that supports MCP, such as Claude Code, Codex or Cursor.

### 1. Add the server to your AI tool

Most tools accept this configuration. Replace the path with the full path of your project.

```json
{
  "mcpServers": {
    "spec-workflow": {
      "command": "npx",
      "args": ["-y", "@pimzino/spec-workflow-mcp@latest", "/path/to/your/project"]
    }
  }
}
```

[Setup per AI tool](docs/CLIENTS.md) says where it goes and which tools need another format. Restart the AI tool afterwards.

### 2. Start the dashboard

Run this in a terminal and leave it open:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

It opens http://localhost:5000 in your browser. One dashboard shows all your projects.

If you use VS Code, you can review in the [Spec Workflow extension](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp) instead.

### 3. Ask for your first spec

Write this to your agent:

```text
Create a spec for password reset by email
```

When the requirements are ready, they appear in the dashboard. The [user guide](docs/USER-GUIDE.md) takes you from there to finished tasks.

## Guides

- [User guide](docs/USER-GUIDE.md): from the first spec to finished tasks
- [Setup per AI tool](docs/CLIENTS.md)
- [Configuration](docs/CONFIGURATION.md): options, environment variables, network access, stored files
- [Tools reference](docs/TOOLS-REFERENCE.md): the MCP tools and prompts
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [Development](docs/DEVELOPMENT.md)
- [Changelog](CHANGELOG.md)

## Contributing

Open an issue and agree on the change before you write code. Pull requests without an agreed issue are closed. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## Security

The dashboard has no login and listens only on your own computer. Read [network access](docs/CONFIGURATION.md#network-access) before you change that. To report a security problem, follow [SECURITY.md](SECURITY.md).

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
