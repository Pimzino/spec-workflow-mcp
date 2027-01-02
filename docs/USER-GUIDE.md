# User guide

This guide starts after the [installation](../README.md#install): the server is in your AI tool and the dashboard is running.

- [Write your first spec](#write-your-first-spec)
- [Review a document](#review-a-document)
- [Work through the tasks](#work-through-the-tasks)
- [Find your way around the dashboard](#find-your-way-around-the-dashboard)
- [Change a spec later](#change-a-spec-later)
- [Edit a document yourself](#edit-a-document-yourself)
- [Steering documents](#steering-documents)
- [Several projects](#several-projects)
- [Archive and clean up](#archive-and-clean-up)
- [Custom templates](#custom-templates)
- [Images and diagrams](#images-and-diagrams)
- [Git worktrees](#git-worktrees)
- [Use VS Code instead of the dashboard](#use-vs-code-instead-of-the-dashboard)

## Write your first spec

Ask your agent in your own words. You do not need to know the names of the tools.

```text
Create a spec for password reset by email
```

The more you say, the less you correct later. Name the limits and the parts you care about:

```text
Create a spec called payment-gateway:
- Card payments with Stripe
- Refunds from the admin page
- Webhooks for failed payments
- No card data in our database
```

You can also point to a document you already have:

```text
Create a spec from docs/product-brief.md
```

The agent then writes three documents, and asks for your approval after each one:

| Document | Answers | Contains |
| --- | --- | --- |
| `requirements.md` | What do we build, and for whom? | User stories with testable acceptance criteria |
| `design.md` | How do we build it? | Architecture, components, data, error handling, tests |
| `tasks.md` | In which steps? | Small tasks, each with its files and the requirements it covers |

One spec should cover one feature. If the task list gets very long, ask the agent to split the spec.

## Review a document

When a document is ready, the agent sends you a link to it. You also find it in the dashboard under **Reviews**, next to the number of documents that wait for you.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/review-design-dark.png">
  <img src="images/review-design-light.png" alt="A design document in a review, with a diagram, its details and the buttons Reject, Request changes and Approve">
</picture>

1. Open the review and read the document.
2. Select text to comment on it, or add a general comment.
3. Choose one of three answers:

| Answer | Use it when | What happens |
| --- | --- | --- |
| **Approve** | The document is right | The agent goes on to the next document. Comments are not sent, so the dashboard asks first if you wrote any |
| **Request changes** | Something must change | The agent gets your comments, revises the document and asks for a new review |
| **Reject** | This is the wrong direction | You give a reason. The agent stops and does not go on |

You can take the answer back with **Undo** in the message that appears. The next waiting review opens by itself.

**Your answer counts only for the text you have read.** If the agent changes the document in the meantime, nothing is recorded, and the dashboard shows you the new text.

To answer several reviews at once, select them in the list. A document over 2 MB has to be opened before you can approve it.

Then tell the agent that you have decided, for example "I reviewed it, continue". Some agents check the answer by themselves, many wait for your next message. You can also answer while no agent runs. It then reads the answer the next time.

**Writing "approved" in the chat is not enough.** The agent reads the answer from the dashboard, so that nothing is approved by accident.

After a revision, **Changes** shows what is different from an earlier version.

Each document has a status:

| Status | Meaning |
| --- | --- |
| Not started | The document does not exist yet |
| Draft | It exists, but nobody asked for a review, or it changed after your answer |
| Pending review | It waits for you |
| Changes requested | You asked for changes or rejected it |
| Approved | You approved exactly this text. Ticking off tasks does not change that |

After an update from version 2, a document you approved earlier can show as a draft when you clone, copy or restore the project. [This is why](TROUBLESHOOTING.md#an-approved-document-shows-as-a-draft).

## Work through the tasks

Ask for one task, a few tasks, or all of them:

```text
Implement task 1.2 of the payment-gateway spec
```

```text
Implement the next task of payment-gateway. Write the tests first.
```

```text
Implement all tasks of payment-gateway, one after the other. Stop if a test fails.
```

For a long task list, start a new conversation from time to time. Everything the agent needs is in the spec, so it can continue with "Continue with the payment-gateway spec".

The dashboard shows the progress while the agent works. Open a spec and choose **Tasks**, as a list or as a board. **Tasks** in the sidebar shows the tasks of all specs.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/task-list-dark.png">
  <img src="images/task-list-light.png" alt="The tasks of one spec in a list: three are done, one is in progress, one is blocked">
</picture>

- Click a task to see its files and its prompt. **Copy prompt** copies a complete prompt for your agent.
- Click a status to change it.

The status is stored in `tasks.md`, where the agent sets it too:

| Marker | Status |
| --- | --- |
| `- [ ]` | To do |
| `- [-]` | In progress |
| `- [x]` | Done |
| `- [~]` | Blocked. The reason can be on the line below: `- _Blocked: Waiting for API keys_` |

If you edit `tasks.md` yourself, keep the number after the marker, such as `- [ ] 1.2 Add the refund button`. A task without a number does not appear in the dashboard.

After each task, the agent writes an implementation log: a summary, the changed files, and the endpoints, components and functions it added. Later tasks search these logs, so the agent finds existing code before it writes new code. You find them in the spec under **Logs**, and for all specs under **Implementation logs**.

### Decide on discoveries

Sometimes the work shows that the approved requirements or design are wrong or incomplete. The agent then adds a discovery to its log: what it found, what it affects, the evidence and a proposal.

You can decide in the dashboard or in the [VS Code extension](#use-vs-code-instead-of-the-dashboard). In the dashboard, a yellow dot next to **Implementation logs** counts the new ones. In the extension, the number is on the **Logs** tab, and the list of specs shows where they are. Open a log and choose:

| Choice | Meaning |
| --- | --- |
| **Plan should change** | True, but the requirements or the design still need an update |
| **Only a detail** | True, but the plan can stay as it is |
| **Not right** | The evidence does not support this discovery |

Point at a choice, or move to it with the Tab key, to see its meaning there. In the list, "Plan should change" marks the logs with such a choice. The mark stays until you change your choice.

**Change choice** lets you choose again, and **Cancel** keeps your choice. The **Discoveries** filter finds logs with new ones and with plans that should change. In the extension it searches the logs of the chosen spec. Your choice is only saved in the log. No document changes by itself, and no task waits for you. To change the plan, ask your agent:

```text
Read the discoveries marked plan-change in the logs of user-auth. Update the requirements and ask for a review.
```

## Find your way around the dashboard

Press Ctrl+K, or Cmd+K on a Mac, and type a few letters. The search finds specs, documents, tasks, reviews, projects and pages. It also changes the theme and the language: choose **Change language**, or type the name of a language, such as `Deutsch` or `German`. Press `?` to see all keyboard shortcuts.

| Page | Shows |
| --- | --- |
| **Overview** | Waiting reviews, progress of the specs, recent activity |
| **Reviews** | Documents that wait for your answer |
| **Specs** | All specs, active and archived. A spec has its documents, tasks, logs and history |
| **Tasks** | Tasks of all active specs |
| **Implementation logs** | What was built, with search, and [discoveries](#decide-on-discoveries) |
| **Activity** | Every review, document change and finished task |
| **Steering** | The [steering documents](#steering-documents) |
| **Automation** | [Jobs that clean up](#archive-and-clean-up) |
| **Settings** | Theme, language, sound, version |

## Change a spec later

Say what changed and ask for the tasks to be updated:

```text
We use PostgreSQL instead of MongoDB now. Update the design of payment-gateway and ask for a review. Then refresh the tasks. Keep the finished ones.
```

For a new feature that builds on a finished one, create a new spec and name the old one.

A spec is worth it for work that needs a decision or takes many steps. For a small bug, just ask the agent to fix it.

## Edit a document yourself

Open a spec, choose a document and click **Edit**. You write Markdown on the left and see the result on the right.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/editor-dark.png">
  <img src="images/editor-light.png" alt="The editor with the Markdown text on the left and the finished document on the right">
</picture>

If the agent changes the file while you write, nothing is overwritten. When you save, the dashboard shows both versions and you choose which one to keep.

A document you change after its approval becomes a draft again. Tell the agent what you changed.

## Steering documents

Steering documents describe your whole project. The agent reads them before it writes a spec, so you do not have to repeat yourself. They are optional.

```text
Create steering documents for this project
```

You review them like any other document, and you can edit them under **Steering**. They are stored in `.spec-workflow/steering`:

- `product.md`: goals, users and what matters to them
- `tech.md`: languages, frameworks and technical decisions
- `structure.md`: folders, names and code conventions

Ask the agent to update them when the project changes.

## Several projects

One dashboard shows all projects. A project appears when an agent makes its first call there, or over stdio when your AI tool starts the server. It stays in the list after the agent has closed, until you remove it. Switch projects with the menu at the top left, or with the search: press Ctrl+K, or Cmd+K on a Mac, and type the name of the project. **Switch project** in the search lists all projects with their folders. Type on to filter them by name or folder.

**All projects** in that menu opens a list with the state of each project: whether an agent is connected and how many reviews wait. To take a project off the list, open the menu in its row and choose **Remove from list**. This deletes no files, and the project returns when an agent opens it again.

Over HTTP, an agent counts as connected for ten minutes after its last call, and several agents in one project count as one. An agent that waits longer for your review is shown as not connected. It still reads your answer when it goes on.

Over HTTP, one configuration serves all projects. Over stdio, each project needs its own path in the configuration. [Setup per AI tool](CLIENTS.md) shows how to avoid changing it by hand.

## Archive and clean up

Archive a finished spec to keep the list short. Its documents, logs and approvals move to `.spec-workflow/archive`, and you can restore it at any time. You find **Archive** in the menu of a spec, and archived specs under **Specs > Archived**.

Under **Automation** you can set up jobs that clean up on a schedule:

| Job | What it does |
| --- | --- |
| **Move specs to the archive** | Archives specs without recent changes. You can restore them |
| **Delete archived specs** | Deletes old archived specs and their approvals for good |
| **Delete decided approvals** | Deletes old answered reviews for good |

**A job works on every project in the list, also on those without a running agent.** An enabled job also runs each time the dashboard starts. Reviews that wait for your answer, and their specs, are always kept.

## Custom templates

The agent writes each document from a template. To change one, copy it from `.spec-workflow/templates` to `.spec-workflow/user-templates` and edit the copy:

```bash
cp .spec-workflow/templates/requirements-template.md .spec-workflow/user-templates/
```

Keep the file name. The agent uses your copy when it exists. Do not edit the files in `templates`: the server writes them again at every start.

The six templates are `requirements`, `design`, `tasks`, `product`, `tech` and `structure`, each with `-template.md` at the end. In a tasks template, keep the format of the task lines.

## Images and diagrams

Put images into a folder named `assets` in the spec and link them with a relative path:

```text
.spec-workflow/specs/payment-gateway/
├── design.md
└── assets/
    └── architecture.svg
```

```markdown
![Architecture](assets/architecture.svg)
```

The dashboard shows SVG, PNG, JPEG, GIF and WebP files. Images from other websites are shown as a link.

Mermaid diagrams work too. Put them in a code block with the language `mermaid`.

Very large tables and very long blocks of text are shown as Markdown source, so that the page stays fast. You can still comment on them.

## Git worktrees

All worktrees of a repository share the specs of the main checkout. A spec that an agent writes in one worktree is visible in all of them. In the dashboard, each worktree is a project of its own, named `repository · worktree`.

To give every worktree its own specs over HTTP, start the dashboard with `--no-shared-worktree-specs`. Do the same for agents over stdio, or the dashboard shows the worktree with the specs of whichever agent came last. Over stdio, add it to the configuration of one worktree:

```json
"args": ["-y", "@pimzino/spec-workflow-mcp@latest", "/path/to/worktree", "--no-shared-worktree-specs"]
```

If an agent works in a subfolder of a repository, the specs are stored in the root of the repository.

## Use VS Code instead of the dashboard

The [Spec Workflow extension](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp) lets you review in the editor, without opening the dashboard. The agent still needs the MCP server. Over HTTP that is the dashboard program, so leave it running or let it [start at login](CONFIGURATION.md#start-at-login). You need VS Code 1.99 or newer.

1. Open your project in VS Code and click the Spec Workflow icon in the activity bar.
2. Open **Reviews** and click a document. It opens in the editor.
3. To comment, select text and choose **Add Comment** in the title bar of the editor, or click the plus sign next to a line.
4. Click **Approve**, **Request changes** or **Reject** above the first line. Your comments are sent when you request changes.

The side bar also shows specs, tasks, logs and steering documents. It speaks the same 11 languages as the dashboard and follows the language of VS Code. To choose another one, run **Spec Workflow: Change Language** from the Command Palette. The [README of the extension](../vscode-extension/README.md) lists all settings.
