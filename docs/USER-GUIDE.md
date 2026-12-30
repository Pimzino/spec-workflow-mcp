# User guide

This guide starts after the [installation](../README.md#install): the server is in your AI tool and the dashboard is running.

- [Write your first spec](#write-your-first-spec)
- [Review a document](#review-a-document)
- [Work through the tasks](#work-through-the-tasks)
- [Change a spec later](#change-a-spec-later)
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

When a document is ready, the agent sends you a link to it. You also find it in the dashboard under **Reviews**.

<!-- UI: "Reviews" in the sidebar, number of pending reviews next to it. -->
<!-- UI: screenshot slot. View: "Reviews" list with three pending reviews of different types. Save as docs/images/reviews.png. -->

1. Open the review and read the document.
2. Select text to comment on it, or add a general comment.
3. Choose one of three answers:

| Answer | Use it when | What happens |
| --- | --- | --- |
| **Approve** | The document is right | The agent goes on to the next document. Comments are not sent |
| **Request changes** | Something must change | The agent gets your comments, revises the document and asks for a new review |
| **Reject** | This is the wrong direction | You give a reason. The agent stops and does not go on |

<!-- UI: names and order of the three decision buttons, and that a comment is added by selecting text. -->

Then tell the agent that you have decided, for example "I reviewed it, continue". Some agents check the answer by themselves, many wait for your next message.

**Writing "approved" in the chat is not enough.** The agent reads the answer from the dashboard, so that nothing is approved by accident.

After a revision, **Changes** shows what is different from the version you saw before.
<!-- UI: view "Changes" in a review. -->

Each document has a status:

| Status | Meaning |
| --- | --- |
| Not started | The document does not exist yet |
| Draft | It exists, but nobody asked for a review, or it changed after your answer |
| Pending review | It waits for you |
| Changes requested | You asked for changes or rejected it |
| Approved | You approved exactly this text. Ticking off tasks does not change that |

<!-- UI: names of the five document statuses. -->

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

In the dashboard, **Copy Prompt** next to a task copies a complete prompt for it.
<!-- UI: "Copy Prompt" button on the tasks of one spec. That page still has the old design. -->

The agent marks each task in `tasks.md`. You can change a status in the dashboard too.
<!-- UI: changing a task status on the tasks page of one spec. -->

| Marker | Status |
| --- | --- |
| `- [ ]` | To do |
| `- [-]` | In progress |
| `- [x]` | Done |
| `- [~]` | Blocked. The reason can be on the line below: `- _Blocked: Waiting for API keys_` |

If you edit `tasks.md` yourself, keep the number after the marker, such as `- [ ] 1.2 Add the refund button`. A task without a number does not appear in the dashboard.

After each task, the agent writes an implementation log: a summary, the changed files, and the endpoints, components and functions it added. Later tasks search these logs, so the agent finds existing code before it writes new code. You find them under **Implementation logs**.
<!-- UI: "Implementation logs" in the sidebar. -->

## Change a spec later

Say what changed and ask for the tasks to be updated:

```text
We use PostgreSQL instead of MongoDB now. Update the design of payment-gateway and ask for a review. Then refresh the tasks. Keep the finished ones.
```

For a new feature that builds on a finished one, create a new spec and name the old one.

A spec is worth it for work that needs a decision or takes many steps. For a small bug, just ask the agent to fix it.

## Steering documents

Steering documents describe your whole project. The agent reads them before it writes a spec, so you do not have to repeat yourself. They are optional.

```text
Create steering documents for this project
```

You review them like any other document. They are stored in `.spec-workflow/steering`:

- `product.md`: goals, users and what matters to them
- `tech.md`: languages, frameworks and technical decisions
- `structure.md`: folders, names and code conventions

Ask the agent to update them when the project changes.

## Several projects

One dashboard shows all projects. A project appears when your AI tool starts the server for it. It stays in the list after the agent has closed, until you remove it, and the dashboard shows whether an agent is connected.
<!-- UI: project switcher and "Projects" page, "connected" state of a project, and how to remove one. Not built yet when this was written. -->

Each project needs its own path in the configuration. [Setup per AI tool](CLIENTS.md) shows how to avoid changing it by hand.

## Archive and clean up

Archive a finished spec to keep the list short. Its documents, logs and approvals move to `.spec-workflow/archive`, and you can restore it at any time.
<!-- UI: "Archive" on the Specs page, "Archived" tab with "Restore". -->

Under **Automation** you can set up jobs that delete old approvals, specs or archived specs on a schedule.
<!-- UI: "Automation" in the sidebar. That page still has the old design. -->

**These jobs delete files for good, in all projects of the dashboard.** An enabled job also runs each time the dashboard starts. A job keeps pending approvals and specs that wait for a review.

## Custom templates

The agent writes each document from a template. To change one, copy it from `.spec-workflow/templates` to `.spec-workflow/user-templates` and edit the copy:

```bash
cp .spec-workflow/templates/requirements-template.md .spec-workflow/user-templates/
```

Keep the file name. The agent uses your copy when it exists. Do not edit the files in `templates`: the server writes them again at every start.

The six templates are `requirements`, `design`, `tasks`, `product`, `tech` and `structure`, each with `-template.md` at the end. In a tasks template, keep the format of the task lines.

## Images and diagrams

Put images into the folder of the spec and link them with a relative path:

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

## Git worktrees

All worktrees of a repository share the specs of the main checkout. A spec that an agent writes in one worktree is visible in all of them. In the dashboard, each worktree is a project of its own, named `repository · worktree`.

To give a worktree its own specs, add `--no-shared-worktree-specs` to its configuration:

```json
"args": ["-y", "@pimzino/spec-workflow-mcp@latest", "/path/to/worktree", "--no-shared-worktree-specs"]
```

If you start the server in a subfolder of a repository, the specs are stored in the root of the repository.

## Use VS Code instead of the dashboard

The [Spec Workflow extension](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp) shows the specs, tasks and reviews of the open workspace in the sidebar. You can review there without running the dashboard. The MCP server is still needed for the agent.
