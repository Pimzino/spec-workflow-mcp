# Setup per AI tool

There are two ways to connect an AI tool:

- **HTTP** (recommended): you start [one program](../README.md#1-start-the-dashboard), which is the dashboard and the MCP server for all projects. You add its address to your AI tool once.
- **[Stdio](#stdio-the-alternative)**: your AI tool starts a server for each project, and you start the dashboard separately. Setups that already work this way need no change.

Do not use both in the same tool, or the agent sees every tool twice.

## HTTP

The address is `http://localhost:5000/mcp`. Most tools read it from a JSON file in this format, called "generic" below:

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

- If the dashboard has a login, each setup also needs a token. See [with a login](#with-a-login).
- Start the dashboard before the AI tool, and leave it running. Without it, the tools are missing. It can [start at login](CONFIGURATION.md#start-at-login).
- **Connect** in the dashboard shows the HTTP setup of each tool with the address you really use. It reads it from this page.
- If you start it with another `--port`, use the same number in the address.
- The agent gives the full path of its project with every call. The first call creates the `.spec-workflow` folder there and adds the project to the dashboard.
- The dashboard must run on the computer that has your projects, because it reads and writes files there.
- Restart the AI tool after a change.

| Tool | For all projects | Format |
| --- | --- | --- |
| [Claude Code](#claude-code) | `claude mcp add` | Generic |
| [Claude Desktop](#claude-desktop) | | Only [stdio](#stdio-the-alternative) |
| [Codex](#codex) | `~/.codex/config.toml` | TOML |
| [Cursor](#cursor) | `~/.cursor/mcp.json` | Generic |
| [VS Code with Copilot](#vs-code-with-copilot) | `~/.copilot/mcp-config.json` | Generic, with `tools` |
| [OpenCode](#opencode) | `~/.config/opencode/opencode.json` | Own format |
| [Gemini CLI](#gemini-cli) | `~/.gemini/settings.json` | Generic, with `httpUrl` |
| [Devin Desktop](#devin-desktop) | `~/.config/devin/mcp_config.json` | Generic, with `transport` |
| [Cline](#cline) | `cline_mcp_settings.json` | Generic, with another `type` |
| [Continue](#continue) | `.continue/mcpServers/` in each project | YAML |
| [Augment Code](#augment-code) | Settings panel | Generic |
| [Trae](#trae) | Settings | Generic |

Checked against the documentation of each tool in December 2026. If the two differ, follow the documentation of the tool.

### Claude Code

```bash
claude mcp add --scope user --transport http spec-workflow http://localhost:5000/mcp
```

`--scope user` adds it for all your projects. To share the setup with your team instead, commit the generic configuration as `.mcp.json` in the project root. Each person then starts the dashboard on their own computer.

If you started the dashboard after Claude Code, run `/mcp` and choose **Reconnect**.

Or install the plugin, which adds the same address. It needs Claude Code 2.1.207 or newer. `claude update` installs the newest version, which also says why a connection failed:

```bash
claude plugin marketplace add Pimzino/spec-workflow-mcp
claude plugin install spec-workflow@spec-workflow-mcp-marketplace
```

If you started the dashboard on another port, add `--config port=5001` to the second command. The plugin does not start the dashboard. Use either the plugin or the command above, not both.

If your dashboard has a login, create an access token there under **Settings > Access tokens**. Then run this in Claude Code and paste the token:

```text
/plugin configure spec-workflow@spec-workflow-mcp-marketplace
```

Claude Code [keeps the token](https://code.claude.com/docs/en/settings-reference#pluginconfigs) in the macOS Keychain. On other systems, and when the Keychain refuses, for example because it is locked over SSH, it is in `~/.claude/.credentials.json`. That is plain text, and only your user can read it.

If Claude Code asks you to, run `/reload-plugins` afterwards.

If Claude Code says later that the token was rejected or needs "re-authorization", first open the dashboard on the port of the plugin and sign in. That also makes a paused token work again. If the token is not under **Settings > Access tokens** any more, create a new one and run the same command again. Do not give Claude Code a token while the dashboard is not running, because another program could answer on that port.

If you use a proxy, such as with `HTTPS_PROXY`, add `localhost,127.0.0.1` to [`NO_PROXY`](https://code.claude.com/docs/en/network-config#environment-variables). Otherwise Claude Code sends its calls to the proxy, with the token, and they do not reach the dashboard.

The older plugins `spec-workflow-mcp` and `spec-workflow-mcp-with-dashboard` [use stdio](#claude-code-1) and work as before. To change to the new one, first run `claude plugin uninstall` with the name of each one that you have. Otherwise the agent sees every tool twice. The tools get new names with it, so allow them again if you saved permissions for them.

[Claude Code documentation](https://code.claude.com/docs/en/mcp)

### Claude Desktop

Use [stdio](#stdio-the-alternative). Claude Desktop connects to HTTP servers from the internet, so it cannot reach an address on your computer.

[Claude documentation](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp)

### Codex

Add this to `~/.codex/config.toml`:

```toml
[mcp_servers.spec-workflow]
url = "http://localhost:5000/mcp"
```

[Codex documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

### Cursor

Put the generic configuration in `~/.cursor/mcp.json`. The documentation of Cursor now uses the name Grok Build. The file names are the same.

[Cursor documentation](https://cursor.com/docs/context/mcp)

### VS Code with Copilot

Put this in `~/.copilot/mcp-config.json`, or in `.mcp.json` for one project:

```json
{
  "mcpServers": {
    "spec-workflow": {
      "type": "http",
      "url": "http://localhost:5000/mcp",
      "tools": ["*"]
    }
  }
}
```

[VS Code documentation](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration)

### OpenCode

Add this to `~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "spec-workflow": {
        "type": "remote",
        "url": "http://localhost:5000/mcp"
      }
    }
  }
}
```

[OpenCode documentation](https://opencode.ai/docs/mcp-servers/)

### Gemini CLI

Add this to `~/.gemini/settings.json`. With `url` instead of `httpUrl`, Gemini CLI uses an older protocol that this server does not have.

```json
{
  "mcpServers": {
    "spec-workflow": {
      "httpUrl": "http://localhost:5000/mcp"
    }
  }
}
```

[Gemini CLI documentation](https://github.com/google-gemini/gemini-cli/blob/main/docs/tools/mcp-server.md)

### Devin Desktop

The documentation of Windsurf now leads here. Put this in `~/.config/devin/mcp_config.json`. On Windows, the file is `%APPDATA%\devin\mcp_config.json`.

```json
{
  "mcpServers": {
    "spec-workflow": {
      "url": "http://localhost:5000/mcp",
      "transport": "http"
    }
  }
}
```

[Devin documentation](https://docs.devin.ai/cli/extensibility/mcp/configuration)

### Cline

Put this in `cline_mcp_settings.json`. To open it, click the **MCP Servers** icon in the Cline panel, then **Configure > Configure MCP Servers**.

```json
{
  "mcpServers": {
    "spec-workflow": {
      "type": "streamableHttp",
      "url": "http://localhost:5000/mcp"
    }
  }
}
```

[Cline documentation](https://docs.cline.bot/mcp/adding-and-configuring-servers)

### Continue

Save this as `.continue/mcpServers/spec-workflow.yaml` in your project. Continue uses MCP servers only in agent mode.

```yaml
name: Spec Workflow
version: 0.0.1
schema: v1
mcpServers:
  - name: spec-workflow
    type: streamable-http
    url: http://localhost:5000/mcp
```

[Continue documentation](https://docs.continue.dev/customize/deep-dives/mcp)

### Augment Code

Open the settings of the Augment panel. In the MCP section, click **Import from JSON** and paste the generic configuration.

[Augment documentation](https://docs.augmentcode.com/setup-augment/mcp)

### Trae

Go to **Settings > MCP**, click **Add > Create Manually** and paste the generic configuration. For one project only, switch on **Enable Project MCP** and put it in `.trae/mcp.json`.

[Trae documentation](https://docs.trae.ai/ide/add-mcp-servers)

## Stdio, the alternative

Your AI tool starts this command for each project:

```bash
npx -y @pimzino/spec-workflow-mcp@latest /path/to/your/project
```

Most tools read it from the same file as above, in this format:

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

- Use the full path of your project. `~` works too.
- `@latest` gets every new version by itself. You can also [stay on one version](CONFIGURATION.md#stay-on-one-version).
- On Windows, write each backslash twice in JSON: `"C:\\Users\\you\\project"`.
- The first start downloads the package, which can take longer than some tools wait. If it fails, run the command above once in a terminal and try again.
- Put the configuration in a file of the project, because the path belongs to one project. The tools below fill in the path or need another format.

### Claude Code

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

To have the server in every project, install the stdio plugin instead:

```bash
claude plugin marketplace add Pimzino/spec-workflow-mcp
claude plugin install spec-workflow-mcp@spec-workflow-mcp-marketplace
```

The server then creates a `.spec-workflow` folder in every project you open.

### Claude Desktop

Open **Settings > Developer > Edit Config** and add the configuration to `claude_desktop_config.json`. Then quit Claude Desktop completely and start it again.

[Claude Desktop documentation](https://modelcontextprotocol.io/docs/develop/connect-local-servers)

### Codex

Add this to `.codex/config.toml` in a project that you trust:

```toml
[mcp_servers.spec-workflow]
command = "npx"
args = ["-y", "@pimzino/spec-workflow-mcp@latest", "/path/to/your/project"]
startup_timeout_sec = 60
```

Codex waits only 10 seconds by default, which can be too short for the first download.

If the server reports that it cannot create a folder in your home directory, see [read-only home directory](TROUBLESHOOTING.md#failed-to-create-directory).

### Cursor

In `.cursor/mcp.json`, add `"type": "stdio"` and write `${workspaceFolder}` instead of the path. Cursor fills it in.

### VS Code with Copilot

In `.mcp.json`, add `"type": "stdio"` and `"tools": ["*"]`. Claude Code reads the same file. If you use both, keep one entry with the full path. Do not commit it for a team, because the path is only right on your computer.

### OpenCode

In `opencode.json` in your project, write the server like this:

```json
"spec-workflow": {
  "type": "local",
  "command": ["npx", "-y", "@pimzino/spec-workflow-mcp@latest", "/path/to/your/project"]
}
```

### Gemini CLI

Put the configuration in `.gemini/settings.json` in your project. Gemini CLI starts local servers only in folders you trust. It asks when you open the project for the first time.

### Continue

Save the configuration as `.continue/mcpServers/mcp.json` in your project.

### Trae

In `.trae/mcp.json`, you can write `${workspaceFolder}` instead of the path.

## With a login

If the dashboard has a [login](LOGIN.md), agents over HTTP need an access token. **Connect** in the dashboard creates one and puts it into the setup of your tool. Use one token for each agent. Setups over stdio need none.

The token is a header. To add it yourself, write it in the format of your tool:

- **Claude Code:** the plugin [has a setting for it](#claude-code). Without the plugin, add this to the end of the command:

  ```bash
  --header "Authorization: Bearer YOUR_TOKEN"
  ```

- **JSON:** add this next to the address:

  ```json
  "headers": { "Authorization": "Bearer YOUR_TOKEN" }
  ```

- **TOML (Codex):** add this below the address:

  ```toml
  http_headers = { "Authorization" = "Bearer YOUR_TOKEN" }
  ```

- **YAML (Continue):** add this below the address, with the same indentation:

  ```yaml
  requestOptions:
    headers:
      Authorization: Bearer YOUR_TOKEN
  ```

Do not commit a file with a token. For a setup that you share with a team, let each person add their own.

The documentation of Augment Code does not describe headers, and we could not check that of Trae. If yours does not accept them, use [stdio](#stdio-the-alternative).
