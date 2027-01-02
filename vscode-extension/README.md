# Spec Workflow MCP

Review specs, follow tasks and comment on documents from your coding agent, without leaving VS Code.

This extension belongs to the [Spec Workflow MCP server](https://github.com/Pimzino/spec-workflow-mcp). Your agent writes requirements, designs and tasks into a `.spec-workflow` folder, and waits for your decision. Here you make it.

## Start

1. Set up the [MCP server](https://github.com/Pimzino/spec-workflow-mcp#readme) for your coding agent. **Spec Workflow: Connect an AI Tool** in the Command Palette opens the setup of each tool.
2. Open your project in VS Code 1.99 or newer.
3. Click the Spec Workflow icon in the activity bar.

Specs appear as soon as your agent writes the first one. The extension reads the files directly, so you do not have to open the web dashboard. If your agent connects over HTTP, leave the dashboard program running, because it is the MCP server. It can [start at login](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/CONFIGURATION.md#start-at-login).

## Review a document

1. Open **Reviews** and click a document. It opens in the editor.
2. Select text and choose **Add Comment** in the title bar of the editor, or click the plus sign next to a line.
3. Click **Approve**, **Request changes** or **Reject** above the first line. **Review Actions** in the title bar offers the same. Your comments are sent when you request changes.

You can also decide with the icons in the list. **Select** decides several reviews at once. Every decision can be undone from the message that follows it.

## What else is there

| Tab | Shows |
|---|---|
| Overview | Pending reviews, progress and the project folder |
| Reviews | Documents that wait for you, oldest first |
| Specs | Active and archived specs with their documents |
| Tasks | Tasks of a spec. Change a status, or copy the prompt for your agent |
| Logs | What your agent did for each task, and the [discoveries](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/USER-GUIDE.md#decide-on-discoveries) that wait for your decision |
| Steering | The documents about your product, technology and structure |

## Settings

| Setting | Default | |
|---|---|---|
| `specWorkflow.language` | `auto` | Language of the extension. `auto` follows VS Code. 11 languages are available. You can also change it with **Spec Workflow: Change Language** in the Command Palette. |
| `specWorkflow.workflowRoot` | empty | Folder that contains `.spec-workflow`, if it is not the first folder of your workspace. You can also change it with **Spec Workflow: Choose Project Folder** and **Spec Workflow: Use Workspace Folder** in the Command Palette. |
| `specWorkflow.notifications.sounds.enabled` | `true` | Play sounds. The Spec Workflow view has to be open. |
| `specWorkflow.notifications.sounds.volume` | `0.5` | Volume, from 0 to 1. |
| `specWorkflow.notifications.sounds.approvalSound` | `true` | Sound when a review arrives. |
| `specWorkflow.notifications.sounds.taskCompletionSound` | `true` | Sound when a task is done. |

The colour behind commented text is `specWorkflow.commentedText`. Change it with `workbench.colorCustomizations`.

## Development

The extension uses the file code of the server, so install both:

```bash
npm ci --ignore-scripts
cd vscode-extension
npm ci --ignore-scripts
npm run build          # or: npm run watch
npm run test:unit
```

`npm run test:e2e` starts a real VS Code with the packed extension. Pack it first and set `VSIX` to the file:

```bash
npx @vscode/vsce package --no-dependencies --out extension.vsix
VSIX=$PWD/extension.vsix npm run test:e2e
```

## Support

[Report a problem](https://github.com/Pimzino/spec-workflow-mcp/issues) or [buy the author a coffee](https://buymeacoffee.com/pimzino).

GPL-3.0
