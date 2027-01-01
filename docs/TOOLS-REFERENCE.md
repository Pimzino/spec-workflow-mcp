# Tools reference

Your agent calls these tools by itself when you ask for a spec. You only need this page if you want to know what happens, or if you build something on top.

**Tools:** [spec-workflow-guide](#spec-workflow-guide), [steering-guide](#steering-guide), [spec-status](#spec-status), [approvals](#approvals), [log-implementation](#log-implementation)

**Prompts:** [seven prompts](#prompts) for tools that offer MCP prompts as commands

There is no tool that creates or lists specs. The agent reads and writes the Markdown files in `.spec-workflow` itself.

Every tool answers with JSON as text:

| Field | Contents |
| --- | --- |
| `success` | `true` or `false` |
| `message` | What happened, in one sentence |
| `data` | The result |
| `nextSteps` | What the agent should do next |
| `projectContext` | Project path, workflow folder and dashboard address |

Fields without a value are left out.

**Over HTTP, every tool and every prompt needs `projectPath`**, also those without arguments below: the full path of the project the agent works in. One server works for all projects, and it never guesses. A missing or relative path, or one that is not a folder, gives an error, and nothing is created. In a [git worktree](USER-GUIDE.md#git-worktrees), it is the path of the worktree. A subfolder counts as its repository.

Over stdio, `projectPath` is optional in the tools that list it. The default is the project the server was started for. The tables and examples below are for stdio.

## Tools

### `spec-workflow-guide`

Returns the instructions for the whole workflow: requirements, design, tasks, implementation. The agent calls it first.

Arguments: none.

```json
{}
```

### `steering-guide`

Returns the instructions for writing [steering documents](USER-GUIDE.md#steering-documents). The agent calls it only when you ask for them.

Arguments: none.

```json
{}
```

### `spec-status`

Returns which documents of a spec exist and how many tasks are done.

| Argument | Required | Description |
| --- | --- | --- |
| `specName` | yes | Folder name of the spec, such as `user-auth` |
| `projectPath` | no | Full path of the project |

```json
{ "specName": "user-auth" }
```

`data.overallStatus` is one of `requirements-needed`, `design-needed`, `tasks-needed`, `ready-for-implementation`, `implementing` and `completed`.

### `approvals`

Asks for a review, reads the answer and removes the request afterwards. The tool cannot approve anything. You do that in the dashboard or in VS Code.

This guides the agent, but it is not a technical barrier. An agent that may run commands on your computer could call the dashboard itself.

| Argument | Required | Description |
| --- | --- | --- |
| `action` | yes | `request`, `status` or `delete` |
| `title` | for `request` | Short title that you see in the dashboard |
| `filePath` | for `request` | The document, relative to the project or as a full path inside it |
| `type` | for `request` | `document` or `action` |
| `category` | for `request` | `spec` or `steering` |
| `categoryName` | for `request` | Name of the spec, or `steering` |
| `approvalId` | for `status` and `delete` | The ID that `request` returned |
| `projectPath` | no | Full path of the project |

Over HTTP, the document must be in `.spec-workflow/specs` or `.spec-workflow/steering`.

Ask for a review:

```json
{
  "action": "request",
  "title": "Requirements for user-auth",
  "filePath": ".spec-workflow/specs/user-auth/requirements.md",
  "type": "document",
  "category": "spec",
  "categoryName": "user-auth"
}
```

The answer contains `data.approvalId` and, if the dashboard runs, a link to the review. Any Markdown is accepted. The tool refuses only a folder, a Markdown file that does not exist, a file whose name starts with a dot or that is in a `.git` folder, the settings files `.cursor/mcp.json`, `.vscode/mcp.json` and `.claude/settings.local.json`, and a `tasks.md` with a wrong format. It then lists each line to fix.

Read the answer:

```json
{ "action": "status", "approvalId": "approval_1798600610801_woismqc71" }
```

`data.status` is `pending`, `approved`, `needs-revision` or `rejected`. Your comments are in `data.comments`.

Remove an answered request, so that the next phase can start:

```json
{ "action": "delete", "approvalId": "approval_1798600610801_woismqc71" }
```

A pending request cannot be deleted.

### `log-implementation`

Saves what was built for a task. The agent calls it before it marks the task as done. Later tasks search these logs for existing code.

| Argument | Required | Description |
| --- | --- | --- |
| `specName` | yes | Folder name of the spec |
| `taskId` | yes | Number of the task, such as `1.2`. It must exist in `tasks.md` |
| `summary` | yes | One or two sentences about the result |
| `filesModified` | yes | List of changed files. Can be empty |
| `filesCreated` | yes | List of new files. Can be empty |
| `statistics` | yes | `linesAdded` and `linesRemoved` |
| `artifacts` | yes | What was built, in lists: `apiEndpoints`, `components`, `functions`, `classes`, `integrations`. Each list is optional |
| `discoveries` | no | Approved requirements or design that are wrong or cannot be met as written, or a decision of yours that the task needed and they do not contain. Each one needs `summary`, `affects`, `evidence` and `proposal` |
| `projectPath` | no | Full path of the project |

```json
{
  "specName": "user-auth",
  "taskId": "1.2",
  "summary": "Added a function that checks password strength.",
  "filesModified": ["src/signup.ts"],
  "filesCreated": ["src/password.ts"],
  "statistics": { "linesAdded": 42, "linesRemoved": 3 },
  "artifacts": {
    "functions": [
      {
        "name": "checkPassword",
        "purpose": "Returns the rules a password breaks",
        "location": "src/password.ts:8",
        "signature": "(password: string) => string[]",
        "isExported": true
      }
    ]
  },
  "discoveries": [
    {
      "summary": "The sign-in service only accepts 64 characters",
      "affects": "Requirements, 2.1",
      "evidence": "A password of 65 characters is refused, see src/signup.test.ts:31",
      "proposal": "Lower the limit in the requirement from 128 to 64"
    }
  ]
}
```

The log is a Markdown file in `.spec-workflow/specs/<name>/Implementation Logs`.

Discoveries wait for you in the [dashboard and the VS Code extension](USER-GUIDE.md#decide-on-discoveries). A decision that an agent sends along is ignored. Your decision is saved in the log file as `plan-change`, `detail` or `not-right`.

## Prompts

Prompts are ready-made instructions. You do not need them: asking in your own words does the same. Some AI tools show them as commands. In Claude Code, for example:

```text
/mcp__spec-workflow__implement-task user-auth 1.2
```

Over HTTP, `projectPath` comes first:

```text
/mcp__spec-workflow__implement-task /path/to/your/project user-auth 1.2
```

| Prompt | Arguments | What it asks the agent to do |
| --- | --- | --- |
| `create-spec` | `specName`, `documentType` (`requirements`, `design` or `tasks`), `description` (optional) | Write one document of a spec |
| `create-steering-doc` | `docType` (`product`, `tech` or `structure`), `scope` (optional) | Write one steering document |
| `implement-task` | `specName`, `taskId` (optional) | Implement a task, or the next open one |
| `refresh-tasks` | `specName`, `changes` (optional) | Update `tasks.md` after the requirements or the design changed, and keep finished work |
| `spec-status` | `specName` (optional), `detailed` (optional) | Report the progress of one spec or all specs |
| `inject-spec-workflow-guide` | none | Load the workflow instructions into the conversation |
| `inject-steering-guide` | none | Load the steering instructions into the conversation |
