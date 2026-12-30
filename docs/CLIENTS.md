# Setup per AI tool

Every tool starts the same command:

```bash
npx -y @pimzino/spec-workflow-mcp@latest /path/to/your/project
```

Most tools read this from a JSON file in the [generic format](../README.md#1-add-the-server-to-your-ai-tool). This page says where that file is and what is different. The dashboard is always started [separately](../README.md#2-start-the-dashboard).

- Use the full path of your project. `~` works too.
- On Windows, write each backslash twice in JSON: `"C:\\Users\\you\\project"`.
- Restart the tool after a change.
- The first start downloads the package, which can take longer than some tools wait. If it fails, run the command above once in a terminal and try again.

| Tool | Where to put it | Format |
| --- | --- | --- |
| [Claude Code](#claude-code) | `claude mcp add` or `.mcp.json` | Generic |
| [Claude Desktop](#claude-desktop) | `claude_desktop_config.json` | Generic |
| [Codex](#codex) | `~/.codex/config.toml` | TOML |
| [Cursor](#cursor) | `.cursor/mcp.json` | Generic, with `type` |
| [VS Code with Copilot](#vs-code-with-copilot) | `.mcp.json` | Generic, with `type` |
| [OpenCode](#opencode) | `opencode.json` | Own format |
| [Gemini CLI](#gemini-cli) | `.gemini/settings.json` | Generic |
| [Devin Desktop](#devin-desktop) | `.devin/mcp_config.json` | Generic |
| [Cline](#cline) | `cline_mcp_settings.json` | Generic |
| [Continue](#continue) | `.continue/mcpServers/` | Generic or YAML |
| [Augment Code](#augment-code) | Settings panel | Generic |
| [Trae](#trae) | Settings or `.trae/mcp.json` | Generic |

Checked against the documentation of each tool in December 2026. If the two differ, follow the documentation of the tool.

## Claude Code

Run this in your project folder:

```bash
claude mcp add spec-workflow -- npx -y @pimzino/spec-workflow-mcp@latest /path/to/your/project
```

Everything after `--` belongs to the server. Without it, Claude Code reads `-y` as its own option.

To share the setup with your team, commit this as `.mcp.json` in the project root. It works for everybody, because the path comes from Claude Code:

```json
{
  "mcpServers": {
    "spec-workflow": {
      "command": "npx",
      "args": ["-y", "@pimzino/spec-workflow-mcp@latest", "${CLAUDE_PROJECT_DIR:-.}"]
    }
  }
}
```

Claude Code asks each person once before it starts a server from this file.

To have the server in every project, install the plugin instead:

```bash
claude plugin marketplace add Pimzino/spec-workflow-mcp
claude plugin install spec-workflow-mcp@spec-workflow-mcp-marketplace
```

The server then creates a `.spec-workflow` folder in every project you open.

[Claude Code documentation](https://code.claude.com/docs/en/mcp)

## Claude Desktop

Open **Settings > Developer > Edit Config** and add the generic configuration. Then quit Claude Desktop completely and start it again.

[Claude Desktop documentation](https://modelcontextprotocol.io/docs/develop/connect-local-servers)

## Codex

Add this to `~/.codex/config.toml`, or to `.codex/config.toml` in a project that you trust:

```toml
[mcp_servers.spec-workflow]
command = "npx"
args = ["-y", "@pimzino/spec-workflow-mcp@latest", "/path/to/your/project"]
startup_timeout_sec = 60
```

Codex waits only 10 seconds by default, which can be too short for the first download.

If the server reports that it cannot create a folder in your home directory, see [read-only home directory](TROUBLESHOOTING.md#failed-to-create-directory).

[Codex documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

## Cursor

Put this in `.cursor/mcp.json` in your project, or in `~/.cursor/mcp.json` for all projects. Cursor fills in the path:

```json
{
  "mcpServers": {
    "spec-workflow": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@pimzino/spec-workflow-mcp@latest", "${workspaceFolder}"]
    }
  }
}
```

The documentation of Cursor now uses the name Grok Build. The file names are the same.

[Cursor documentation](https://cursor.com/docs/context/mcp)

## VS Code with Copilot

Put this in `.mcp.json` in your project:

```json
{
  "mcpServers": {
    "spec-workflow": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@pimzino/spec-workflow-mcp@latest", "/path/to/your/project"],
      "tools": ["*"]
    }
  }
}
```

Claude Code reads the same file. If you use both, keep one entry with the full path. Do not commit it for a team, because the path is only right on your computer.

For all projects, use `~/.copilot/mcp-config.json`. The older `.vscode/mcp.json` is deprecated.

[VS Code documentation](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration)

## OpenCode

Add this to `opencode.json` in your project:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "spec-workflow": {
        "type": "local",
        "command": ["npx", "-y", "@pimzino/spec-workflow-mcp@latest", "/path/to/your/project"]
      }
    }
  }
}
```

[OpenCode documentation](https://opencode.ai/docs/mcp-servers/)

## Gemini CLI

Put the generic configuration in `.gemini/settings.json` in your project, or in `~/.gemini/settings.json` for all projects. Gemini CLI starts local servers only in folders you trust. It asks when you open the project for the first time.

[Gemini CLI documentation](https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md)

## Devin Desktop

The documentation of Windsurf now leads here. Put the generic configuration in `.devin/mcp_config.json` in your project, or in `~/.config/devin/mcp_config.json` for all projects.

[Devin documentation](https://docs.devin.ai/desktop/cascade/mcp)

## Cline

In the Cline panel, click the **MCP Servers** icon, open **Configure** and click **Configure MCP Servers**. Add the generic configuration to the file that opens.

[Cline documentation](https://docs.cline.bot/mcp/adding-and-configuring-servers)

## Continue

Save the generic configuration as `.continue/mcpServers/mcp.json` in your project. Continue uses MCP servers only in agent mode.

[Continue documentation](https://docs.continue.dev/customize/deep-dives/mcp)

## Augment Code

Open the settings of the Augment panel. In the MCP section, click **Import from JSON** and paste the generic configuration.

[Augment documentation](https://docs.augmentcode.com/setup-augment/mcp)

## Trae

Go to **Settings > MCP**, click **Add > Create Manually** and paste the generic configuration. For one project only, switch on **Enable Project MCP** and put it in `.trae/mcp.json`. There you can write `${workspaceFolder}` instead of the path.

[Trae documentation](https://docs.trae.ai/ide/add-mcp-servers)
