# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).
From 2027, [versions are year, month and number](CONTRIBUTING.md#versions). Up to 3.3.0, they followed [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Switch the project from the search.** Press Ctrl+K, or Cmd+K on a Mac, and type the name of a project, or choose **Switch project** to see all of them with their folders.

### Fixed
- **Undo** now also brings your unsent comments and the reason of a rejection back to a review that you have opened again in the meantime. Before, they only appeared after you reloaded the page, and comments that you had written since were lost.
- **Undo** now takes back only the decision that it belongs to. Before, an old **Undo** could also remove a decision that somebody made after it. Now that one stays, and a message says so.
- **Undo** on a review that is already open again no longer deletes the comments that were written in VS Code, and no longer adds an entry to **History**.
- When **Undo** works only for some of several decisions, the unsent comments of those come back, and the message says how many were not undone and why. If the connection was lost, you can press **Undo** again.
- With accounts, a decision is now saved only together with its entry in **History**. Before, the entry was missing when `auth.db` was in use at that moment. Now the message says that nothing was saved, and you can try again. The same counts for the request of an agent.
- After you changed your password, the dashboard sometimes showed the sign-in page instead of "Password changed". The new password was saved, and now you stay signed in.
- After you close the search with Escape, or choose **Keep editing** when a search result would leave unsaved text, you can type on at once. Before, the editor did not react to the keyboard until you clicked in it.
- Signing out, or signing in as somebody else, now also counts for a password change that is still under way in the same browser.
- A new access token is now shown only to the person who created it, also when several people use the same browser.
- When the dashboard stops while you change your password, it now says that the new password may count already, also on the sign-in page. Before, it only said that it did not work.
- You no longer have to sign in again when you change your password in another tab, or when you sign in while a password change is still under way in the same browser.
- A document that cannot be read no longer looks as if it was not written yet. Now the page says what is wrong, and you can try again. The list of specs says "Cannot be read", and agents that ask for the status of a spec no longer hear that the document is missing.
- **Change password** and the other questions for your password open with the cursor in the password field. Before, the **Close** button had the focus.
- A click next to a dialog, such as the search, now brings you back to where you were, as Escape does. Before, the keyboard did nothing until you clicked somewhere.
- When something fails while a dialog is open, such as **Reject**, the message is now in front of the dimmed page, and you can use its buttons without closing the dialog.
- A second decision no longer replaces the first one. Before, a page that did not know about a decision yet could turn an approval into a rejection. Now it says that the review is decided, and you can still take a decision back with **Undo**.
- When signing out does not work, the page now says so. Before, it showed nothing, and you stayed signed in.
- After you decide about a discovery with the keyboard, the focus goes on to **Change choice**. Before, it was sometimes lost, and Tab started again at the top of the page. When somebody else decided first and your choice was not saved, the page now says so.

## [2027.1.0] - 2027-01-01

### Breaking changes
- **Restart the dashboard after the update.** If your AI tool gets the new version while 3.3.0 still runs, the page of the dashboard only says "The dashboard was updated". Stop the dashboard and start it again. Nothing is lost.
- **If others can reach your dashboard, choose who has to sign in.** This concerns a tunnel, a proxy, an address of your network, a plain `docker run` and a Compose file of your own. Until you choose, the dashboard does not start, or it starts and refuses requests from elsewhere. Start it once with one of these, it remembers the choice:
  - `--auth password` for one password
  - `--auth accounts` for a team
  - `--auth external` if your proxy has a login

  To sign in from another device, you also need an `https://` address from a tunnel or a proxy, and its name in `SPEC_WORKFLOW_ALLOWED_HOSTS`. Plain `http://` with an address of your network is not enough any more. Nothing changes if you open it only on your own computer, also with the Compose file of this project. See [Update from an earlier version](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/LOGIN.md#update-from-an-earlier-version).
- **`SPEC_WORKFLOW_ALLOW_EXTERNAL_ACCESS` has no effect any more.** Remove it, and choose a login as above.
- **A range such as `^3.3.0` in your setup gets no more updates,** because [versions are now year, month and number](https://github.com/Pimzino/spec-workflow-mcp/blob/main/CONTRIBUTING.md#versions). Change it to `@latest`, or [stay on one version](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/CONFIGURATION.md#stay-on-one-version).
- **Files that can hold secrets can no longer be reviewed:** files whose name starts with a dot, such as `.env` or `.gitignore`, files in a `.git` folder, and the settings `.cursor/mcp.json`, `.vscode/mcp.json` and `.claude/settings.local.json`. Everybody who may open the dashboard could read them there. Reject reviews of such files that are still open. Agents over stdio can ask for reviews of source code and of other files in folders such as `.github` as before. Over HTTP, only specs and steering documents can be reviewed.

### Added
- **A login for the dashboard.** With `--auth password`, or under **Settings > Login**, one password protects it. So you can open it on a phone or through a tunnel such as cloudflared. See [Login, and access from other devices](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/LOGIN.md).
- **Accounts for a team.** With `--auth accounts`, each person signs in and has a role: viewers read, reviewers also decide and edit, admins also manage people and projects. **History** and **Activity** show who decided. See [Accounts for a team](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/LOGIN.md#accounts-for-a-team).
- **Company login (single sign-on)** with Microsoft Entra ID, Okta, Keycloak or Google Workspace. Groups there decide the role here, except with Google, which sends none. It needs accounts and a fixed `https://` address. See [Company login](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/LOGIN.md#company-login).
- **Active Directory.** People sign in with their Windows username and password, for a domain in your own network. Groups there decide the role here. It needs accounts and domain controllers with LDAPS. See [Active Directory](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/LOGIN.md#active-directory).
- **What these logins were tested with:** a real Keycloak and a real Samba domain controller. They were not tested with the real Entra ID, Okta or Google, or with a domain controller that runs Windows Server. Try yours with a test account first, and please [report](https://github.com/Pimzino/spec-workflow-mcp/issues) what does not work.
- **Access tokens for agents.** With a login, each agent that connects over HTTP needs one. **Connect** creates it. An agent with a token can ask for a review, but never approve. Agents over stdio and the VS Code extension need none.
- **MCP over HTTP, the recommended way now.** `--dashboard` is also the MCP server for all your projects, at `http://localhost:5000/mcp`. Add this address to your AI tool once, and there is no server per project any more. A project appears with the first call of an agent. Setups where the AI tool starts the server work as before. See [Setup per AI tool](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/CLIENTS.md).
- **Connect** in the dashboard shows the setup of each AI tool with your address, ready to copy.
- **A Claude Code plugin for HTTP.** `spec-workflow` connects Claude Code to the dashboard that you started, for all your projects. It has settings for the port and for an access token. The plugins `spec-workflow-mcp` and `spec-workflow-mcp-with-dashboard` still start a server per project and work as before. See [Claude Code](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/CLIENTS.md#claude-code).
- **Start at login.** `--start-at-login on` starts the dashboard now and whenever you log in to your computer, on macOS, Windows and Linux. `off` removes everything again. See [Start at login](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/CONFIGURATION.md#start-at-login).
- The Docker container is the MCP server too, so you no longer need Node.js on your computer for it.
- `--no-shared-worktree-specs` works together with `--dashboard`, for agents that connect over HTTP.
- `SPEC_WORKFLOW_ALLOWED_HOSTS` accepts `.example.com` for all names below it, such as `.trycloudflare.com`.

### Changed
- **The first start with `npx` is much faster.** On GitHub's machines, with an empty npm cache, it takes about 5 seconds on Windows instead of 46, 1 instead of 4 on macOS, and less than 1 instead of 3 on Linux. Our own download from npm, about 3 MB, comes on top. The package now contains everything it needs, and the licences of the packages inside are in `dist/licenses.md`. `npm audit` on your computer does not see those packages any more, so [their fixes come with our versions](https://github.com/Pimzino/spec-workflow-mcp/blob/main/SECURITY.md#supported-versions).
- Without a login, the dashboard refuses requests that came through a proxy or a tunnel when it can recognise them.
- The folder for the shared state belongs to your user alone. Entries in the audit log are shorter, and the log has a size limit for each day.
- Checks whether the dashboard runs (`/api/test`) do not count for its rate limit.

### Fixed
- After a decision on a discovery, the keyboard sometimes lost its place on the page when the dashboard was slow.
- On macOS, open pages could stop showing new and changed documents and reviews of a project that you added in the dashboard before its first agent started. This lasted until the dashboard restarted. A change in the moment when another project was added or removed could be missed too.
- The dashboard no longer refuses to start after a restart of the computer because another program has the process ID of the last one.
- Projects of a Windows computer are available to a dashboard in Docker.
- A subfolder or a git worktree that you add to a dashboard in Docker is recognised as part of its repository.
- Git and the program that opens your browser are only looked up in the absolute folders of `PATH`, without `node_modules` folders.
- When `specs`, `archive` or `steering` was a link to a place outside the project, the dashboard showed the names and dates of the folders there, and watched them. The contents were not shown. Such a folder now counts as missing. To keep specs elsewhere, [link the whole `.spec-workflow` folder](https://github.com/Pimzino/spec-workflow-mcp/blob/main/docs/CONFIGURATION.md#in-your-project).
- A link in a spec to a very large folder outside the project could slow down or stop the dashboard.
- Restoring a spec could remove empty folders outside the project when `specs` was such a link.
- One live connection could keep the dashboard busy or fill its memory with messages. The dashboard does not read them any more, and closes the connection after one of more than 1 KB. Its own pages never sent any.
- Agents could read and delete archived reviews by using a path as the approval ID.
- A spec or steering document that is a link opens only if the file behind it ends in `.md`, and an image only if it is one.
- The task progress of a spec that cannot be read gave an internal error. Now the answer is the same as for a missing spec.

## [3.3.0] - 2026-12-31

### Added
- The dashboard asks for support now and then, in a small card in the bottom corner. It first shows two weeks after you start using the dashboard, then at most every 60 days, and 180 days after you choose **Buy me a coffee**. **Don't show again** turns it off in that browser. It never blocks the page, and messages stack above it (#286).

## [3.2.0] - 2026-12-31

### Added
- The list of logs marks the ones with a discovery you decided on as "Plan should change", next to the mark for new ones.
- "Plan should change", "Only a detail" and "Not right" explain themselves when you point at them or reach them with the keyboard. Screen readers say it too.
- Change the language from the search with Ctrl+K or Cmd+K. Choose **Change language**, or type the name of a language in that language, in English or in the current language.

### Changed
- **Change** on a discovery is now **Change choice**. It marks your current choice, and **Cancel** keeps it.

### Fixed
- Dialogs in the dashboard no longer get scroll bars when a browser extension, such as a password manager, adds a menu to them. Dragging such a scroll bar closed the dialog and lost what you had typed.
- A decision on a discovery is only saved when its text is still the one on your screen. If an agent changed it in the meantime, nothing is saved, you see the new text and choose again. Before, your decision could be recorded for a text you had not read. Reload dashboard pages that were open during the update before you decide on a discovery.
- When the dashboard and the VS Code extension changed the status of tasks in the same spec at the same moment, one of the two changes could be lost without a message. Now they wait for each other, also for decisions on discoveries. Update both to get this.

## [3.1.0] - 2026-12-31

### Added
- Agents can record discoveries with `log-implementation`: approved requirements or design that are wrong or cannot be met as written, or a decision of yours that the task needed and they do not contain. You see new ones in the dashboard under **Implementation logs** and mark each as "Plan should change", "Only a detail" or "Not right". Documents are never changed automatically. The VS Code extension does not show discoveries yet (#232, thanks @SuhaibAslam).

### Changed
- The dashboard sends `Cross-Origin-Resource-Policy: same-origin`, so browsers do not let other websites load its files.

### Fixed
- Changing the status of a task no longer brings `tasks.md` back when it was deleted at the same moment.
- Implementation logs with Windows line endings are read correctly, so you can filter them by task.

## [3.0.0] - 2026-12-30

Please update: this release includes security fixes. Versions 2.2.6 and 2.2.7 were never published to npm, so this release also brings their changes.

### Before you update
- **Node.js 26 LTS or newer is required.** Docker images use it too. If you start the server with `@latest`, you get this version at the next start. If it cannot run on your Node.js version, it now says so instead of only closing the connection.
- **The dashboard needs a recent browser**: Chrome or Edge 114, Firefox 125, Safari 17, or newer.
- Cleanup jobs with an unusual schedule that older versions accepted stop with "Invalid cron schedule". Examples are `1/2`, `15W` in the minute field, or seven fields. The automation page marks these jobs. Edit the job and set the schedule again.
- The dashboard only answers on `localhost`, IP addresses and names listed in `SPEC_WORKFLOW_ALLOWED_HOSTS`. Set this variable if you use a reverse proxy or a LAN host name.
- Folders and documents inside `.spec-workflow` may no longer be links to a place outside the project. A linked document appears empty. A linked folder directly inside `.spec-workflow`, such as `specs` or `approvals`, is skipped with a message. To share specs, link the whole `.spec-workflow` folder or set `SPEC_WORKFLOW_SHARED_ROOT`.

### Added
- Pages for projects, activity and implementation logs, and one list and board for the tasks of all specs.
- Search for specs, documents, tasks and reviews with Ctrl+K or Cmd+K.
- A Markdown editor with live preview. It warns you instead of overwriting when an agent changed the file in the meantime.
- Support for MCP 2026-07-28. Clients on 2024-11-05 to 2025-11-25 keep working.
- Specs show whether each document is a draft, in review, needs changes or is approved.
- Images stored in a spec folder can be shown in its documents (#229, thanks @Rutvij97).

### Security
- Hardened request and file path validation in the dashboard and at server start. Thanks to @andesyteoss for reporting part of this.
- Upgraded every package with a known vulnerability. `npm audit` now reports none.
- npm releases are built and signed on GitHub, so you can check where a package comes from.

### Changed
- The docs are rewritten, with a new README in 11 languages.
- **The dashboard has a new design**: an overview, sortable tables, reviews next to their document, light and dark themes, phone layouts and full keyboard use, in all 11 languages.
- The dashboard loads nothing from other sites.
- Automation shows archived and deleted items separately, and marks runs that partly failed.
- Links inside Mermaid diagrams can no longer be clicked.
- Spec names read as a sentence everywhere: `order-tracking-events` is shown as "Order tracking events".
- Much smaller install: about 100 packages and 55 MB, down from about 650 packages and 350 MB.
- Tool answers are compact JSON. Tool arguments are checked, and the agent is told what is wrong.
- MCP servers start faster.
- The audit log is in the global folder, with one file per day. You can delete old `audit.log` files from your projects.
- Projects stay in the dashboard after their last agent closes, until you remove them. Approvals can be answered at any time. Removing a project only takes it off the list and never deletes files. A project whose folder is missing stays listed and works again when the folder is back.
- **Cleanup jobs now also run for projects without a running agent**, because those stay in the dashboard. If you use one for specs or archived specs, check its age limit, or remove projects it should not touch from the dashboard.
- **The cleanup job for active specs now moves old specs to the archive instead of deleting them.** You can restore them. Jobs you already have change with the update. Only the job for archived specs deletes for good, and it counts from the day a spec was archived at the earliest.
- Cleanup jobs measure the age of a spec by its newest change and the age of an approval by its decision. They never delete pending approvals, and they leave a spec alone, active or archived, that waits for a review or got an answer recently. When approvals cannot be read, no spec is archived or deleted. Approvals go along with their spec.
- Manual cleanup runs appear in the history.
- The dashboard starts without waiting for npm, shows its own version and stops within two seconds.
- Cleanup jobs with an invalid age, type or schedule are rejected and never run. Weekly jobs made from a template now run every week. Before, they only ran when the dashboard started.
- Schedules that are too long are refused.

### Removed
- The `config.toml` file and `--config` option from the docs. The server never read them.
- The highlight colour picker for comments and the rich text editor.

### Fixed
- Approving can no longer cover a text that nobody read. An approval that names neither the text nor a snapshot of it, such as one made in an older version or in the VS Code extension before 1.2.0, shows its document as a draft again after the project is cloned, copied or restored from a backup.
- A request that names a folder is refused, and a review can be rejected whatever happened to its document.
- A decision on a review applies only to the text you have read. If an agent changes the document in the same moment, nothing is recorded and the new text is shown.
- Agents can send any valid Markdown for approval. Text such as `<5%`, `{x}`, `Promise<T>` or an HTML comment was refused before.
- One damaged approval, log folder or document version no longer hides the others.
- Saving in the editor notices when an agent changed the document a moment before, and never brings back a spec that was archived or removed.
- Text direction in Arabic.
- The server answers every request before it exits when a client closes the connection (#234).
- A missing project path is explained in the tool answer instead of "Connection closed" (#237).
- Agents get full paths, so specs written from a git worktree appear in the dashboard (#228, thanks @Xingxing-Wang).
- Dashboard links in tool answers stay correct when the dashboard starts later.
- The changelog opens in the Docker dashboard.
- Agents find a dashboard that runs in Docker. They no longer delete its address and say that no dashboard is running.
- Archiving works when a name was used before, takes the approvals along and no longer leaves empty specs behind (#236).
- Opening several pages quickly no longer blocks approving and archiving (#236).
- Links and page refreshes in the dashboard no longer end in "not found".
- Several MCP servers can start at once without losing projects, also after one was killed. A damaged state file no longer empties the dashboard.
- Git submodules and bare repositories use the right folder.
- The dashboard works when opened through a LAN IP address with external access enabled. Before, every save and live update failed.
- Projects under `/var`, such as `/var/www` or `/var/home` on Fedora Atomic, are no longer refused.

## [2.2.7] - 2026-05-04

### Added
- **Blocked Task Status** (PR #198) - Added a fourth task status for marking tasks as blocked:
  - New `[~]` checkbox marker in `tasks.md` representing blocked tasks
  - Optional `_Blocked: reason_` metadata for documenting why a task is blocked
  - Blocked reason is automatically removed when task status changes
  - Blocked column in Kanban board with red/ban-icon styling and drag-and-drop support
  - Blocked filter pill in status filters and status dropdown
  - Full support across web dashboard, VS Code extension, and MCP guide
  - All 22 locale files updated (11 dashboard + 11 extension)

### Security
- **Fix Approval Category Path Traversal** (Issue #220) - Prevented writing approval files outside the `.spec-workflow/approvals` directory via crafted `categoryName` values:
  - Added defense-in-depth validation at both the MCP tool handler (`src/tools/approvals.ts`) and the storage layer (`src/dashboard/approval-storage.ts`)
  - Reject `categoryName` containing `..`, `/`, or `\` at the tool boundary with a clear security error
  - Replaced all raw `join(this.approvalsDir, categoryName)` calls with `PathUtils.safeJoin()` which enforces path containment within the approvals directory
  - Hardened `findApprovalPath()` and `getAllApprovals()` to skip directory entries that fail validation instead of crashing
- **Bump simple-git to 3.36.0** (CVE-2026-28292, CVSS 9.8) - Fixed critical RCE vulnerability via case-sensitivity bypass of protocol allowlist checks in `block-unsafe-operations-plugin.ts`. The `[a-z]` regex character class missed uppercase variants (e.g. `PROTOCOL.ALLOW=always`), allowing an attacker to bypass two prior CVE patches and execute arbitrary commands via git operations.
- **Bump fastify to 5.8.5** (CVE-2026-33806) - Fixed body schema validation bypass via leading space character in `Content-Type` header. A regression from CVE-2025-32442 fix that allowed `\x20application/json` to skip `schema.body.content` validation entirely.
- **Bump vite to 7.3.2** (CVE-2026-39365, CVE-2026-39363, CVE-2026-39364) - Fixed path traversal in `.map` file handling, arbitrary file read via WebSocket `fetchModule`, and `server.fs.deny` bypass via query parameters.

## [2.2.6] - 2026-03-07

### Changed
- **Task Logging Workflow Guidance** (PR #200) - Strengthened implementation instructions so AI agents are explicitly directed to record implementation details before marking tasks complete:
  - Updated the `implement-task` prompt to make `log-implementation` a mandatory step before changing tasks from `[-]` to `[x]`
  - Updated the `spec-workflow-guide` implementation phase to reinforce the same ordering and emphasize implementation logs as required workflow context for future agents

## [2.2.5] - 2026-03-02

### Security
- **Upgrade Fastify and Plugins** - Resolved all remaining npm audit vulnerabilities by upgrading from Fastify v4 to v5:
  - `fastify` 4.29.1 -> 5.7.4 (fixes DoS via unbounded memory in sendWebStream, Content-Type header bypass)
  - `@fastify/cors` 9.0.1 -> 11.2.0
  - `@fastify/static` 7.0.4 -> 9.0.0
  - `@fastify/websocket` 8.3.1 -> 11.2.0
  - Updated WebSocket handler to use v11 API (socket-first signature instead of connection wrapper)
  - Also resolved: `@isaacs/brace-expansion`, `@modelcontextprotocol/sdk`, `ajv`, `hono`, `markdown-it`, `minimatch`, `qs`, `rollup` vulnerabilities via `npm audit fix`

## [2.2.4] - 2026-03-02

### Security
- **Fix Arbitrary File Read Vulnerability** (Issue #201) - Prevented reading files outside the project directory via crafted `filePath` values in approval requests:
  - Reject absolute paths and path traversal (`..`) sequences at three defense layers: MCP tool input, approval creation, and file path resolution
  - Replace unsafe `join()` calls with `PathUtils.safeJoin()` which validates resolved paths stay within project bounds
  - Add `PathUtils.validatePathWithinBases()` for verifying resolved paths against allowed directories
  - Previously, an attacker with dashboard access could read arbitrary system files (e.g., `/etc/passwd`) by creating approval requests with absolute or traversal paths

### Fixed
- **Empty Test Suite on Linux** - Case-sensitivity tests in `path-utils.test.ts` used a conditional `if` block that produced an empty `describe` on Linux, causing vitest to error. Replaced with `it.skipIf()` for proper test skipping
- **Missing `@mdx-js/mdx` Dependency** - Restored missing package to fix 4 cascading test suite failures

## [2.2.3] - 2026-02-08

### Added
- **MDX Pre-Render Validation for Approvals** (PR #197) - All markdown files are now validated for MDX compatibility before approval requests are accepted:
  - Approval requests for any `.md` file are blocked if MDX compilation fails, preventing dashboard rendering issues
  - Actionable error messages with line/column references and fix suggestions (e.g., escape `<` as `&lt;` or use inline code)
  - Existing `tasks.md` structural validation still runs after MDX validation
- **`validate:mdx` CLI Script** - New `npm run validate:mdx` command for batch-scanning markdown files:
  - Scans all `.md` files in `.spec-workflow/specs/` and `.spec-workflow/steering/` directories
  - Supports `--spec <name>` to validate a single spec, `--file <path>` for a single file
  - `--json` output mode for CI/automation integration
- **MDX Validator Module** - New `src/core/mdx-validator.ts` using `@mdx-js/mdx` compile for syntax validation with structured error reporting

### Dependencies
- Added `@mdx-js/mdx` (^3.1.1) for MDX compilation-based validation

## [2.2.2] - 2026-02-04

### Fixed
- **NPX Entrypoint Execution** (PR #195) - Fixed CLI silently not executing when invoked via `npx`:
  - Resolved symlinked paths using `realpathSync()` for proper entrypoint detection
  - `process.argv[1]` returns symlink path while `import.meta.url` returns real path, causing comparison to fail
  - Removed `process.stdin.resume()` in dashboard mode which could suspend the process in some shells

### Added
- **Markdown Thematic Breaks** - Added support for horizontal rules (`---`) in the dashboard editor:
  - Enabled `thematicBreakPlugin` in MDX editor
  - Added toolbar button for inserting thematic breaks

## [2.2.1] - 2026-02-04

### Fixed
- **NPX Installation Error** (Issue #196) - Fixed "Cannot find package 'ajv'" error when installing via `npx`:
  - Added `ajv`, `ajv-formats`, and `zod` as direct dependencies to ensure proper ESM module resolution
  - These packages are required by `@modelcontextprotocol/sdk` but npm's dependency hoisting in npx environments could fail to resolve them correctly
  - The fix ensures the MCP SDK's validation modules can always find their dependencies regardless of installation method

## [2.2.0] - 2026-02-03

### Added
- **Git Worktree Support** (PR #194) - Separate worktree identity from shared `.spec-workflow` root:
  - Each git worktree now registers as its own project identity in the dashboard
  - Project labels reflect worktree context with `repo · worktree` naming format
  - `.spec-workflow` remains shared by default across worktrees (existing behavior preserved)
  - Artifact/approval content resolution now prioritizes workspace/worktree paths with workflow root fallback
  - New `--no-shared-worktree-specs` CLI flag to opt-out of sharing and use workspace-local `.spec-workflow`
  - Added `resolveGitWorkspaceRoot()` helper using `git rev-parse --show-toplevel`
  - Backward compatible: legacy registry entries without `workflowRootPath` are normalized automatically

### Added (Testing)
- Comprehensive test coverage for worktree functionality:
  - Unit tests for CLI argument parsing, git-utils, project-registry, and approval-storage path resolution
  - Integration tests for multi-server approval content resolution
  - E2E Playwright tests for no-shared worktree dashboard flow
  - New `test:e2e:worktree` npm script with dedicated Playwright config

## [2.1.12] - 2026-01-29

### Added
- **Approval Deeplinks** (Issue #192) - Approval requests now return direct URLs to specific approvals:
  - Dashboard URL includes approval ID as query parameter: `/approvals?id={approvalId}`
  - Clicking a deeplink auto-scrolls to the specific approval and highlights it with an amber ring
  - Approval is automatically expanded when navigating via deeplink
  - Improves workflow when running multiple AI agents in parallel

## [2.1.11] - 2026-01-27

### Fixed
- **Subdirectory Path Resolution** (Issue #189) - Fixed "Path traversal detected" error when starting the MCP server from a subdirectory within a git repository:
  - `git rev-parse --git-common-dir` returns relative paths (e.g., `../../.git`) when run from subdirectories
  - Updated `resolveGitRoot()` to use `path.resolve()` for converting relative paths to absolute paths
  - Absolute paths (Unix and Windows) are returned unchanged to preserve existing worktree behavior
  - Added test coverage for relative path scenarios

- **Task Prompt Spec Mismatch** (Issue #191) - Fixed copied task prompts using wrong spec name when switching between specs:
  - When selecting a spec without tasks, stale tasks from the previous spec remained displayed
  - Copying the prompt would incorrectly use the new spec name with old task data
  - Now clears task data immediately when switching specs to prevent stale data display

## [2.1.10] - 2026-01-24

### Added
- **Bulk Approval Management** (PR #181) - New batch selection and action system for managing multiple approval requests:
  - **Selection Mode** - Toggle to enable multi-select with visual checkboxes on approval items
  - **Select All / Deselect All** - Quick controls to select or clear all visible approval items
  - **Batch Actions** - Approve All or Reject All selected items in a single operation
  - **Undo Operations** - 30-second undo window with visual progress bar countdown after batch actions
  - **Continue-on-Error** - Batch operations process all items and report individual failures without stopping
  - **Security Controls** - Batch size limit of 100 items, ID validation with alphanumeric regex pattern
  - **Full i18n Support** - Translations for all 11 supported locales

- **Custom Typography System** - Added locally-bundled fonts for improved readability and visual consistency:
  - **Inter** (400, 500, 600, 700 weights) - Modern sans-serif for UI text, designed for screens
  - **JetBrains Mono** (400, 500, 700 weights) - Developer-focused monospace for code and specs
  - Fonts are bundled locally in the build (no CDN dependency)
  - Added `font-display: swap` for optimal loading performance
  - Added `unicode-range` for efficient font subsetting
  - Updated `--font-sans` and `--font-mono` CSS variables with new fonts and fallback stack

### Changed
- **Utility Consolidation** - Eliminated duplicate utility functions across the codebase:
  - Created shared `dateUtils.ts` with `formatDate()` and `formatDistanceToNow()` functions
  - Consolidated 5 duplicate `formatDate` implementations from SpecsPage, TasksPage, LogsPage, ApprovalsPage, and SteeringPage
  - Created shared `colorUtils.ts` for VSCode webview with `isValidHex()` and `hexToRgba()` functions
  - Removed duplicate color validation logic from CommentModal component

- **Design Token Migration** - Replaced hardcoded Tailwind colors with CSS variable design tokens:
  - Updated DashboardStatistics to use `--text-primary`, `--text-secondary`, `--text-muted` tokens
  - Updated SideBySideView to use `--surface-inset`, `--surface-panel`, `--border-default` tokens
  - Updated ProjectDropdown to use design tokens for all gray color variants
  - Improved theming consistency between light and dark modes

- **ApprovalEditorService Refactor** - Extracted hardcoded decoration colors into constants:
  - Created `APPROVAL_STATUS_COLORS` constant for pending, approved, rejected, needs-revision, and commented states
  - Added `DECORATION_BORDER_RADIUS` constant for consistent styling

- **Build Script Improvement** - Updated `build:dashboard` script to automatically run `copy-static`:
  - Ensures dashboard builds are always copied to the correct serving location (`dist/dashboard/public/`)
  - Prevents issues where dashboard changes don't appear after rebuild

### Fixed
- **Changelog Modal Rendering** - Fixed the changelog modal displaying blank content when clicking the version badge:
  - Replaced complex MDXEditor component with lightweight custom markdown renderer
  - Added proper rendering for headers, bullet lists, nested lists, and bold text
  - Uses design token CSS variables for consistent theming in light/dark modes

## [2.1.9] - 2026-01-23

### Added
- **Git Worktree Support** (GitHub Issue #187) - Specs are now shared across git worktrees:
  - Auto-detects git worktrees and stores specs in the main repository's `.spec-workflow/` directory
  - All worktrees of the same repository share the same specs automatically
  - New `SPEC_WORKFLOW_SHARED_ROOT` environment variable to override automatic detection
  - Silent fallback for non-git directories or when git is unavailable
  - Logs "Git worktree detected. Using main repo: <path>" when worktree is detected

- **MCP Tool Annotations** (PR #176) - Added semantic metadata annotations to all 5 tools for improved LLM tool understanding:
  - `readOnlyHint: true` for read-only tools (`spec-workflow-guide`, `steering-guide`, `spec-status`)
  - `destructiveHint: true` for state-modifying tools (`approvals`, `log-implementation`)
  - `title` annotations for human-readable tool display names
  - Enables MCP clients like Claude Code to auto-approve read-only tools and prompt for confirmation on destructive operations

### Changed
- **Design Tokens Refactor** - Replaced hardcoded colors and styles with design tokens for improved consistency:
  - Updated components including App, ApprovalsAnnotator, KanbanBoard, and others
  - New CSS variables for background, text, and border colors
  - Enhanced visual elements such as buttons, modals, and status indicators

### Fixed
- **Comments Section Height** - Improved height and layout of the Comments & Feedback section:
  - Increased height from 50vh to 70vh for better visibility
  - Added minimum height constraints to prevent collapsing to content height
  - Comments section now properly stretches to match the annotations panel height

### Security
- **Dependency Updates** - Fixed 8 vulnerabilities (6 high, 1 moderate, 1 low) via `npm audit fix`:
  - `@modelcontextprotocol/sdk` - ReDoS vulnerability (GHSA-8r9q-7v3j-jr4g)
  - `@remix-run/router` / `react-router` / `react-router-dom` - XSS via Open Redirects (GHSA-2w69-qvjg-hvjx)
  - `diff` - DoS vulnerability in parsePatch/applyPatch (GHSA-73rr-hh4g-fpgx)
  - `hono` - JWT algorithm confusion vulnerabilities (GHSA-3vhc-576x-3qv4, GHSA-f67f-6cw9-8mq4)
  - `lodash-es` - Prototype Pollution in unset/omit functions (GHSA-xxjr-mmjv-4gpg)
  - `qs` - DoS via memory exhaustion in arrayLimit (GHSA-6rw7-vpxm-498p)

## [2.1.8] - 2026-01-22

### Added
- **Side-by-Side Annotation View** (GitHub Issue #179) - New view mode in the Approvals tab that displays source markdown and rendered preview side-by-side:
  - Left panel shows source text with full annotation capability
  - Right panel shows live rendered markdown preview using MDXEditorWrapper
  - Bidirectional scroll synchronization between panels with toggle to enable/disable
  - Full-width layout with comments section stacked below (not sidebar)
  - Responsive design: panels stack vertically on mobile, side-by-side on tablet+
  - New mode button in the Approvals tab mode switcher alongside Preview and Annotate

- **Edit Button on Comment Cards** - Added edit button (pencil icon) to comment cards in the Comments & Feedback section for quick access to edit annotations

### Changed
- **Text Annotation Library Integration** - Replaced manual highlight implementation with `react-text-annotate-blend` library:
  - More reliable text selection and offset calculation
  - Consistent highlighting between Annotate and Side-by-Side modes
  - Handles edge cases (line endings, special characters) automatically
  - Shows annotation tag/ID inline with highlighted text

- **Comment Card Redesign** - Improved comment card layout following design principles:
  - Clean card structure with header (type badge + actions) and body sections
  - Full comment ID displayed on separate line with monospace styling
  - Full highlighted text displayed without truncation (was limited to 80 chars)
  - Full comment text displayed without truncation
  - Better visual hierarchy with proper spacing and typography
  - White card background with subtle border for cleaner appearance

### Fixed
- **Highlight Click Handler** - Fixed clicking on highlights to open the edit modal:
  - Improved mark click detection using background color matching
  - Added fallback text-based matching for edge cases
  - Works reliably in both Annotate and Side-by-Side modes

### Dependencies
- Added `react-text-annotate-blend` (^1.2.0) - React 18 compatible text annotation library

## [2.1.7] - 2025-12-20

### Fixed
- **Missing ws Package Dependency** - Fixed `ERR_MODULE_NOT_FOUND` error when running the package via npx:
  - Added `ws` package (^8.18.0) to dependencies (was missing, only @types/ws was in devDependencies)
  - The ws package is required at runtime by `dashboard/multi-server.ts` for WebSocket functionality
  - Users installing via `npx @pimzino/spec-workflow-mcp@latest` will now have all required dependencies

## [2.1.6] - 2025-12-19

### Fixed
- **Approvals Tool Path Translation Error** (PR #173) - Fixed error when `PathUtils.translatePath` is called with undefined or null values in the approvals tool:
  - Added defensive checks to `safeTranslatePath` helper function to guard against undefined/null input paths
  - Prevents runtime errors when path translation encounters missing or invalid path values
  - Improves stability of the approvals workflow on cross-platform environments

## [2.1.5] - 2025-12-16

### Fixed
- **Codex CLI Transport Closed on Approvals** (PR #171) - Fixed intermittent "Transport closed" errors when using Codex CLI during approval workflows:
  - Changed `console.log` to `console.error` in approval snapshot creation to prevent stdout contamination
  - MCP protocol requires stdout to be reserved exclusively for JSON-RPC communication
  - Diagnostic messages now correctly use stderr, preventing JSON parsing errors in MCP clients

## [2.1.4] - 2025-12-14

### Fixed
- **Dashboard Annotation Word-Level Highlighting** (fixes #169) - Fixed issue where annotating text in the Dashboard Approvals tab would highlight all occurrences of the same text instead of just the specific selection:
  - Added `startOffset` and `endOffset` fields to capture exact character positions when selecting text for annotation
  - Rewrote `renderContentWithAnnotations()` to use position-based highlighting instead of global regex text-matching
  - Updated modal state and comment creation to preserve and pass position data
  - Existing annotations without position data fall back to highlighting the first occurrence only (backward compatible)

## [2.1.3] - 2025-12-10

### Fixed
- **Dashboard Startup Crash for Users with Older Data Files** (fixes #168) - Fixed `Cannot read properties of undefined (reading 'filter')` error that prevented dashboard startup for users upgrading from older versions:
  - Added backward compatibility guard in `project-registry.ts` to ensure `instances` array exists on all registry entries
  - Added backward compatibility guard in `settings-manager.ts` to ensure `automationJobs` array exists in settings
  - Users with older `activeProjects.json` or `settings.json` files from previous versions can now start the dashboard without errors

## [2.1.2] - 2025-12-10

### Fixed
- **Dashboard JS/CSS Loading Fails with Custom Port** (fixes #167) - Fixed issue where the dashboard would fail to load JavaScript and CSS assets when using a custom port (e.g., `--port 5002`):
  - CORS `allowedOrigins` was hardcoded to port 5000, blocking requests from other ports
  - CSP `connect-src` directive was missing WebSocket origins for custom ports
  - Added `generateAllowedOrigins(port)` helper to dynamically generate allowed origins based on the actual port
  - Updated `getSecurityConfig()` to accept port parameter and generate port-aware CORS configuration
  - Updated `createSecurityHeadersMiddleware()` to include dynamic `connect-src` for WebSocket connections
  - Security configuration now correctly displays the actual allowed origins on startup

## [2.1.1] - 2025-12-09

### Added
- **Enterprise Security Features** (PR #165) - Comprehensive security controls for corporate environments:
  - **Localhost Binding** - Dashboard binds to `127.0.0.1` by default, preventing network exposure
  - **Rate Limiting** - 120 requests/minute per client with automatic cleanup to prevent abuse
  - **Audit Logging** - Structured JSON logs with timestamp, actor, action, and result for compliance
  - **Security Headers** - X-Content-Type-Options, X-Frame-Options, X-XSS-Protection, CSP, Referrer-Policy
  - **CORS Protection** - Restricted to localhost origins by default
  - **Network Security Validation** - Explicit opt-in required for non-localhost binding (`SPEC_WORKFLOW_ALLOW_EXTERNAL_ACCESS=true`)

- **Docker Security Hardening** (PR #165) - Enhanced container security:
  - Non-root user execution (`node` user)
  - Read-only root filesystem
  - Dropped all Linux capabilities (`cap_drop: ALL`)
  - No privilege escalation (`no-new-privileges`)
  - Resource limits (CPU/memory) to prevent DoS
  - Proper signal handling with `dumb-init`
  - New `Dockerfile.prebuilt` for environments with limited Docker memory

- **New Configuration Options** - Environment variables for security control:
  - `SPEC_WORKFLOW_BIND_ADDRESS` - IP address to bind to (default: `127.0.0.1`)
  - `SPEC_WORKFLOW_ALLOW_EXTERNAL_ACCESS` - Explicit opt-in for network exposure
  - `SPEC_WORKFLOW_RATE_LIMIT_ENABLED` - Enable/disable rate limiting
  - `SPEC_WORKFLOW_CORS_ENABLED` - Enable/disable CORS protection

- **Health Check Endpoint** - New `/api/test` endpoint for monitoring dashboard availability

- **Docker Test Script** - Comprehensive `containers/test-docker.sh` script to validate security configurations

### Changed
- Docker Compose now defaults to localhost-only port binding (`127.0.0.1:5000:5000`)
- Dashboard displays security configuration status on startup
- Improved error messages for security configuration issues

### Fixed
- **Task Notification System Not Working** - Fixed task completion and in-progress notifications not appearing. The notification system now uses WebSocket event data directly instead of making separate API calls, eliminating race conditions and timing issues that prevented notifications from triggering.

- **Templates Shipped with CRLF Line Endings** (fixes #166) - Fixed issue where template files were shipped with Windows-style CRLF line endings, causing git to detect them as modified on Linux/WSL/macOS systems:
  - Updated `.gitattributes` to enforce LF line endings for markdown files (`*.md text eol=lf`)
  - Modified `scripts/copy-static.cjs` to normalize line endings to LF during the build process
  - Converted all template files in `src/markdown/templates/` from CRLF to LF
  - Templates are now cross-platform compatible and won't trigger spurious git changes

- **Self-Healing Project Registry** (fixes #164) - Fixed rapid project add/remove cycles when Claude Code recycles MCP processes:
  - **Multi-Instance Support** - Projects now track multiple MCP server instances (PIDs) simultaneously, allowing unlimited concurrent sessions per project
  - **Self-Healing Registration** - When an MCP server starts, it automatically cleans up dead PIDs from crashed sessions and reuses the project slot
  - **PID-Specific Cleanup** - MCP servers now only unregister their own instance on shutdown, leaving other active instances intact
  - **Removed Aggressive Cleanup** - Dashboard no longer runs periodic 30-second cleanup; MCP servers manage their own lifecycle
  - **PID Visibility** - Project dropdown now shows PID for single instances or instance count for multiple instances

- **Dashboard Disconnection During Approval Process** (fixes #162) - Fixed critical stability issue where dashboard WebSocket connections would disconnect when AI clients (e.g., Codex CLI) modified documents during the approval workflow:
  - **Approval Storage Debouncing** - Added 500ms debounce for approval file change events to prevent event flooding when approvals are rapidly created/modified
  - **Spec Broadcast Debouncing** - Added 300ms debounce for spec update broadcasts to coalesce rapid file changes into a single UI update
  - **WebSocket Heartbeat Monitoring** - Added ping/pong heartbeat mechanism to detect and clean up stale connections proactively
  - **File Watcher Debouncing** - Implemented 500ms debounce for spec file change events to prevent event flooding during rapid document modifications
  - **File Stability Detection** - Added file size stability checking before processing changes, preventing partial file reads during write operations
  - **Graceful Connection Cleanup** - Improved error handling in broadcast methods with scheduled cleanup to avoid modifying collections during iteration
  - **Exponential Backoff Reconnection** - Frontend WebSocket now uses exponential backoff (1s to 30s) for reconnection attempts instead of fixed 2s intervals
  - **Clean Disconnect Handling** - WebSocket client no longer attempts reconnection on clean close events (codes 1000, 1001)

## [2.1.0] - 2025-12-03

### Fixed
- **Unsaved Changes Modal Translations** - Added missing translations for the unsaved changes confirmation modal in Steering and Spec document editors across all 11 supported languages (Arabic, German, English, Spanish, French, Italian, Japanese, Korean, Portuguese, Russian, Chinese)
- **Improved Diff Visibility in Changes Tab** (fixes #158) - Fixed issue where adding a single line would cause all subsequent text to appear as changed:
  - Replaced naive index-based line comparison with proper `diffLines` algorithm from the `diff` library
  - Now correctly identifies only the actual changed lines, not positional differences
  - Provides accurate visual diff representation matching user expectations

### Added
- **MDX Editor Integration** - Replaced basic markdown textareas with a full-featured rich text editor powered by MDXEditor:
  - **Rich Text Editing** - WYSIWYG editing experience with live preview for markdown content
  - **Toolbar Controls** - Full toolbar with formatting options (bold, italic, underline, headings, lists, links, tables, code blocks)
  - **Source Mode Toggle** - Switch between rich text and raw markdown source editing with a single click
  - **Code Block Support** - Syntax-highlighted code blocks with CodeMirror integration and language selector dropdown
  - **Mermaid Diagram Support** - Render Mermaid diagrams directly in the editor with live preview
  - **Dark Mode Support** - Complete dark theme styling for all editor components including:
    - Editor content area and toolbar
    - Source mode (CodeMirror) with proper syntax highlighting
    - Code blocks with themed gutters, line numbers, and selection
    - Dropdown menus and language selectors (scrollable with custom scrollbars)
    - Popups and dialogs
  - **Keyboard Shortcuts** - Ctrl+S to save, standard text formatting shortcuts
  - **Auto-save Status** - Visual indicators for saving, saved, and unsaved changes states
  - **Character/Line Count** - Real-time statistics in the editor footer
  - Applied to both Steering Documents and Spec Documents editing modals

### Changed
- Steering document modals now show the editor even for empty/new documents, allowing users to create content directly

## [2.0.11] - 2025-11-28

### Changed
- **Flexible Approval Deletion** (PR #119) - Modified approval deletion logic to allow deleting approvals in any non-pending status:
  - Can now delete approvals with status: `approved`, `rejected`, or `needs-revision`
  - Only `pending` approvals are blocked from deletion (still awaiting review)
  - Improves flexibility for cleanup operations while preventing accidental deletion of approvals still awaiting review
  - Updated error messages and next steps guidance to clarify the new behavior
  - Updated documentation in TOOLS-REFERENCE.md and api-reference.md

## [2.0.10] - 2025-11-26

### Added
- **Claude Code Plugin Support** (PR #121) - Added official Claude Code plugin configuration for easy installation from the Claude marketplace:
  - Two plugin variants available: `spec-workflow-mcp` (base) and `spec-workflow-mcp-with-dashboard` (auto-starts dashboard)
  - Plugins use `@latest` tag for automatic updates to newest releases
  - Added `npm run sync:plugin-version` script to keep plugin versions in sync with package.json
  - Added `npm run check:plugin-version` for CI validation of version consistency
- **`--no-open` Flag for Dashboard** (PR #147, fixes #145) - Added new command-line flag to prevent automatic browser opening when starting the dashboard:
  - Use `spec-workflow-mcp --dashboard --no-open` to start the dashboard without launching the browser
  - Useful in restricted Windows environments where firewall or antivirus software blocks browser launches from processes
  - Prevents "failed to start dashboard: spawn EPERM" errors for users without administrator privileges
  - Dashboard URL is still printed to console so users can manually navigate to it
- **Sandbox Environment Support** (fixes #144) - Added `SPEC_WORKFLOW_HOME` environment variable to support sandboxed MCP clients like Codex CLI:
  - Allows overriding the default global state directory (`~/.spec-workflow-mcp`) to a writable location
  - Essential for sandboxed environments where `$HOME` is read-only (e.g., Codex CLI with `sandbox_mode=workspace-write`)
  - Supports both absolute paths and relative paths (resolved against current working directory)
  - Added helpful error messages when permission errors occur, suggesting the `SPEC_WORKFLOW_HOME` workaround
  - Updated Docker configuration to use `SPEC_WORKFLOW_HOME` by default
  - Usage: `SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx spec-workflow-mcp /workspace`

### Fixed
- **Archived Specs Display Content Correctly** (PR #146) - Fixed critical bug where archived specs were not displaying content correctly in the dashboard:
  - Added new API endpoint `/api/projects/:projectId/specs/:name/all/archived` that reads documents from the archive path (`.spec-workflow/archive/specs/{name}/`) instead of the active specs path. This was missed during the multi-project dashboard implementation.
- **Tasks.md Format Validation** (fixes #151) - Added validation to ensure tasks.md follows the required format before approval:
  - New `task-validator.ts` module validates checkbox format (`- [ ]`), task IDs, and metadata delimiters
  - Validation runs automatically when requesting approval for tasks.md files
  - Blocks approval if format errors are found, with detailed error messages and fix suggestions
  - Prevents dashboard from failing to track task status due to malformed task files
  - Warnings for missing underscore delimiters on metadata fields (`_Requirements:_`, `_Leverage:_`, `_Prompt:_`)

## [2.0.9] - 2025-11-19

### Fixed
- **Republished Clean Package** - Version 2.0.8 accidentally included uncommitted frontend changes. This version contains only the committed code from PR #143.

## [2.0.8] - 2025-11-18

### Fixed
- **Dashboard "No Projects Available" Error After Spec Edits** (PR #143, fixes #142) - Fixed critical bug where editing spec documents caused the dashboard to show "No Projects Available" and the MCP client to report "Transport closed" errors:
  - Added error handling to async event handlers in `multi-server.ts` that were causing unhandled promise rejections
  - Added error handlers to all `chokidar` file watchers to prevent watcher crashes
  - Improved error logging with contextual messages for easier debugging
  - System now gracefully handles transient errors during file operations instead of crashing
  - WebSocket connections remain stable during spec document edits
  - No session reload required after editing spec documents
  - Added 7 comprehensive tests to verify watcher error handling and prevent regressions

## [2.0.7] - 2025-11-10

### BREAKING CHANGES
- **Removed `get-implementation-logs` tool** - This tool is no longer available. AI agents should use native tools (grep/ripgrep) and Read to search implementation logs instead.

### Fixed
- **Volume Control Regression** (PR #141) - Fixed critical volume control regression from NotificationProvider context split through 6 progressive commits:
  1. Fixed volume icon always showing as muted by updating VolumeControl component to use both `useNotifications()` (actions) and `useNotificationState()` (state)
  2. Fixed stale closure bug where `handleTaskUpdate` callback had stale reference to `playNotificationSound`, and changed volume/sound settings storage from sessionStorage to localStorage for persistence
  3. Made audio fade-out proportional to volume level instead of fixed value
  4. Fixed Web Audio API gain timing issues with direct value assignment and linear ramping
  5. **Replaced Web Audio API with Howler.js** - After 4 failed attempts to fix volume control with raw Web Audio API, switched to industry-standard Howler.js library (546k weekly downloads, MDN-recommended) for reliable, simple audio playback with real MP3 files
  6. **Fixed sound not playing at all** - Integrated `playNotificationSound()` into `showNotification()` function so all notifications (task completion, status changes, approvals) automatically play sound at user-configured volume level
- **Dashboard Task Status Refresh** (PR #140) - Fixed critical "page reload" issue when updating task status:
  - Removed redundant `reloadAll()` call causing unnecessary full page refreshes
  - **Split ApiProvider context** into ApiDataContext (data) and ApiActionsContext (stable functions) to prevent unnecessary re-renders when data updates
  - Added deep equality checks in websocket handlers before updating state
  - Improved task list comparison from index-based to Map-based for robustness
  - Result: Task status updates are now smooth and instant without scroll position loss or page disruption
- **Docker Implementation** (PR #135) - Fixed Docker build failure and updated configuration:
  - Removed invalid `COPY --from=builder /app/src/locales` command (locales are bundled in dashboard build)
  - Updated Dockerfile to build from local source instead of git clone
  - Fixed docker-compose.yml build context and port mappings (3000 → 5000)
  - Added comprehensive documentation in `containers/README.md` and `containers/DOCKER_USAGE.md`
  - Added `.dockerignore`, `containers/.env.example`, and updated `containers/example.mcp.json`

### Changed
- **Implementation Logs Format Migration** (PRs #136, #137, #138) - Logs are now stored as individual markdown files instead of a single JSON file for improved scalability and direct agent accessibility.
  - Old format: `.spec-workflow/specs/{spec-name}/implementation-log.json`
  - New format: `.spec-workflow/specs/{spec-name}/Implementation Logs/*.md`
- Implementation logs are automatically migrated from JSON to markdown format on server startup.
- Updated all documentation and prompts to guide agents to use grep/ripgrep commands to search implementation logs.
- Updated VSCode extension file watcher to monitor markdown files in Implementation Logs directories.
- Updated dashboard and multi-server API endpoints to work with the new markdown format.
- Added validation for taskId and idValue in markdown log parser to match VSCode extension behavior.

### Added
- **Automatic Migration System** - New `ImplementationLogMigrator` utility class handles automatic conversion of existing JSON logs to markdown format.
- **Migration Logging** - Migration process is logged to `~/.spec-workflow-mcp/migration.log` for debugging and transparency.
- **Howler.js Audio Library** - Added howler@2.2.4 dependency for reliable, cross-browser notification sounds with proper volume control.

### Improved
- **Agent Discovery** - AI agents can now directly grep implementation logs without special tool calls, making discovery faster and more intuitive.
- **Log Readability** - Markdown format is more human-readable and can be directly edited if needed.
- **Scalability** - Individual markdown files prevent performance degradation when dealing with thousands of implementation logs.
- **Dashboard Performance** - Context splitting and deep equality checks prevent unnecessary re-renders, making the dashboard significantly more responsive.
- **Audio Quality** - Notification sounds now use real MP3 files (via Howler.js) instead of synthetic oscillator beeps for better user experience.

## [2.0.6] - 2025-11-08

### Changed
- Removed creation of `config.example.toml` file during workspace initialization as it is no longer needed or used.

## [2.0.5] - 2025-11-08

### Fixed
- Fixed tools not respecting the project directory specified at server startup. Tools now use the server context's `projectPath` by default instead of requiring it as a mandatory argument.
- AI agents no longer need to pass `projectPath` to tools, preventing files from being created in the wrong directory (e.g., current working directory instead of the configured project directory).
- Updated `spec-status`, `get-implementation-logs`, `log-implementation`, and `approvals` tools to use context fallback pattern.
- Made `projectPath` optional in all tool input schemas while maintaining backward compatibility for explicit overrides.

## [2.0.4] - 2025-11-08

### Fixed
- Fixed dashboard startup failure with "Unexpected end of JSON input" error on macOS/Linux when configuration files were empty or corrupted.
- Added proper JSON parsing error handling to catch `SyntaxError` in addition to `ENOENT` errors.
- Implemented automatic initialization of JSON files with valid default content on first use.
- Added automatic backup of corrupted configuration files before overwriting.
- Improved error logging to identify which file is causing parse errors and where backups are stored.

## [2.0.3]

### Changed
- Updated all MCP tool responses to respond in TOON format instead of JSON for token savings and effeciency. (More Info: https://github.com/toon-format/toon)

## [2.0.2] - 2025-11-06

### Changed
- Improved the get-implementation-logs tool description and instructions to help agents understand how to use the tool.
- Removed deprecated --AutoStartDashboard flag
- Removed config.toml support as it is no longer needed.
- Removed some legacy code related to the single project dashboard implementation. (not required anymore)
- Removed Ephemeral port support as it is no longer needed. Dashboard starts on port 5000 by default if a --port is not specified.

## [2.0.1] - 2025-11-06

### Fixed
- Fixed a Critical bug where approval records were not being saved correctly on approval and blocking the full process.
- Fixed a bug with dropdowns in the dashboard causing unecassary horizontal scrollbars.
- Fixed a bug where diff viewer for approvals was not working.

## [2.0.0] - 2025-11-03

### Added
- Added NEW Unified Multi-Project Dashboard Implementation!
- 'ESC' key now closes all dialogs and modals in the dashboard.
- Implementation Log functionality added to the dashboard for each spec, AI Agents will now log detailed information about the implementation of each task. This information is then used by future AI agents to discover existing code and avoid duplication / mistakes when implementing new tasks especially when each task is dependant on the previous task.

### Changed
- Re-designed the dashboard to be more user friendly and intuitive.
  - Added a new sidebar menu for the dashboard instead of header navigation.


### Announcement
- Deprecated the `--AutoStartDashboard` flag as it is no longer needed.

## [1.0.1] - 2025-09-24

### Changed
- Removed references to a headless mode that would confuse confusion for the agent in rare instances where the user would only start the dashboard after beginning the spec workflow.
- Some UI / UX improvements to the dashboard.

### Fixed
- Fixed a bug where users couldnt start multiple instances of the Dashboard within the same project.
- Some UI / UX fixes to the dashboard, mainly around locale and missing translations.

### Added
- Added NEW Diff Viewer to the dashboard for approvals!
- Added NEW Kanban View to the dashboard for tasks!

## [1.0.0] - 2025-09-13

**NOTE: This version brings major architectural changes to the project. However they are non breaking changes.**

### Changes
- Replaced various filesystem binded tools with elaborate instructions and changes to the workflow to allow AI agents to create documents and manage the project without the need for filesystem tools.
  **Its worth noting this change should improve the accuracy of AI agents following the workflow. Its important to also note this has only been tested with Claude Sonnet 4, Claude Opus 4.1 and GPT 5**
- I have added the ability to use custom spec / steering document templates which is aimed at allowing users to customize the documents to their own needs. This is aimed at Power Users but everyone is welcome to use it.
- Added dynamic year to the spec-workflow-guide tool to ensure the agent is using the current year for web search for more up to date information.

**There are no plans to revert back to the previous architecture. We have made this decision to improve the accuracy of AI agents following the workflow as well as improve the maintainability of the project. If you wish to use the old architecture, you can still do so by running an older version of the MCP server however please note that in the event of a change to the MCP working directory structure, the dashboard or VSCode extension will not work as expected.**


## [0.0.33] - 2025-09-10

### Added
- **TOML Configuration File Support** - The MCP server now supports configuration via TOML files
  - Default config location: `<project-dir>/.spec-workflow/config.toml`
  - All command-line parameters can now be configured in the TOML file
  - Supports `projectDir`, `port`, `autoStartDashboard`, `dashboardOnly`, and `lang` settings
  - Example configuration file provided at `.spec-workflow/config.example.toml`
  - Tilde (`~`) expansion for home directory paths in config files

- **Custom Config File Path** - New `--config` CLI flag for specifying custom config file locations
  - Supports both `--config path` and `--config=path` formats
  - Works with both relative and absolute paths
  - Useful for maintaining different configs for different environments (dev, staging, production)
  - Custom config files must exist or server will exit with error

  NOTE: For more information on the configuration file, please refer to the [README.md](README.md) file.

## [0.0.32] - 2025-09-10

### Fixed
- Removed localizations for MCP server tools as I have reason to believe they were causing confusion and issues with agents understanding the tools and their purposes as well as responses.
- Improved get-template-context tool description to include a note about the template structure must be adhered to at all times and the next step to use the template for the specific document.

## [0.0.31] - 2025-09-09

### Fixed
- Fixed "ReferenceError: t is not defined" errors in multiple components:
  - `SearchableSpecDropdown` in TasksPage (Task management dropdown)
  - `CommentModal` in VSCode extension (Comment editing interface)
  - `comment-modal.tsx` wrapper (Modal context provider)
  - `VolumeControl` in Dashboard (Notification volume controls)
  - `AlertModal` in Dashboard (Alert dialog component)
- Added missing translation keys across all 11 supported languages for:
  - Comment modal UI elements (`commentModal.*` keys)
  - Volume control tooltips (`volumeControl.*` keys)
  - Common modal buttons (`common.ok` key)
- Enhanced i18n documentation with comprehensive troubleshooting guide
- Improved error prevention with component template and validation steps

## [0.0.30] - 2025-09-09

### Fixed
- Fixed a bug where some translations were not being loaded correctly (Specifically for Approval / Annotations).
- Fixed a bug where some languages didnt have the correct translation keys.

## [0.0.29] - 2025-09-08

### Improved
- Improved localization support for all components.

### Added
- **Multi-Language Support Expansion** - Added comprehensive translations for 8 new languages
  - Spanish (es) 🇪🇸 translations for all components
  - Portuguese (pt) 🇧🇷 translations for all components
  - German (de) 🇩🇪 translations for all components
  - French (fr) 🇫🇷 translations for all components
  - Russian (ru) 🇷🇺 translations for all components
  - Italian (it) 🇮🇹 translations for all components
  - Korean (ko) 🇰🇷 translations for all components
  - Arabic (ar) 🇸🇦 translations for all components
  - Total of 24 new translation files across MCP server, dashboard, and VSCode extension
  - Updated language selectors in both dashboard and VSCode extension to include all new languages

### Enhanced
- **i18n Infrastructure** - Updated validation and build processes to support 11 total languages
  - Enhanced validation script to check all supported languages for consistency
  - Updated all i18n configurations to register new language resources
  - Added comprehensive i18n structure documentation explaining the three translation contexts

### Technical Changes
- Updated SUPPORTED_LANGUAGES arrays across all three components
- Added flag emoji representations for improved language selection UX
- Maintained backward compatibility with existing English, Japanese, and Chinese translations
- All Mustache template variables validated for consistency across all 11 languages

## [0.0.28] - 2025-09-08

### Added
- **AI Prompt Generation for Tasks** - Enhanced task management with structured AI prompts
  - Added `prompt` field to ParsedTask interface for custom AI guidance
  - Task parser now extracts `_Prompt:` metadata from tasks.md files
  - Updated tasks template with LLM guidance for generating structured prompts
  - Copy functionality in both VSCode extension and dashboard now uses AI prompts when available
  - Graceful fallback to default "work on this task" prompts for backward compatibility
  - Comprehensive localization support (English, Chinese, Japanese) for new prompt features
  - MCP server tools automatically include prompt field in all task responses
  - Added Prompt to UI for previewing the prompt for the task in a collapsible section

### Enhanced
- **Task Template** - Added AI instructions for generating structured prompts with Role | Task | Restrictions | Success format
- **Multi-language Support** - Extended localization with prompt-related keys for better user experience
- **UI/UX Improvements** - Copy buttons now provide context-aware prompts for improved AI agent guidance

### Fixed
- **Volume Slider Alignment** - Fixed misaligned volume slider dot in web dashboard
  - Corrected CSS styling to properly center the 16px slider thumb on the track
  - Reduced track height from 8px to 4px for better visual proportion
  - Added `margin-top: -6px` to webkit slider thumb for proper vertical centering
  - Fixed duplicate border property in Firefox slider styles
  - Ensures consistent alignment across all browsers (Chrome, Safari, Edge, Firefox)
- **Language Selector** - Added missing Chinese language option to web dashboard dropdown
  - Chinese translations were already present but not exposed in the language selector UI
  - Added Chinese option with appropriate flag emoji to SUPPORTED_LANGUAGES array

## [0.0.27] - 2025-09-08

### Added
- **Chinese (zh) Language Support** - Comprehensive Chinese translations for multi-language support
  - Complete Chinese translations for all MCP server tools and messages
  - Chinese translations for dashboard frontend interface
  - Chinese translations for VSCode extension webview components
  - Integration with existing i18n framework supporting dynamic language switching
  - Validation script updates to ensure Chinese translation consistency

## [0.0.26] - 2025-09-08

### Fixed
- **MCP Server Mode** - Prevent stdout contamination that caused JSON parsing errors in MCP clients
  - Replaced console.log with console.error for diagnostic messages
  - Ensures stdout is reserved exclusively for JSON-RPC protocol communication
  - Fixes issue #71 where MCP clients couldn't parse server responses

### Added
- **Tasks UI Filtering and Sorting** - Enhanced task management with advanced filtering and sorting capabilities
  - Status filtering options (All, Pending, In Progress, Completed) with real-time task counts
  - Multiple sorting options (Default Order, By Status, By Task ID, By Description)
  - Ascending/Descending sort order toggle for all sort options
  - Persistent user preferences using localStorage (per-specification basis)
  - Full i18n support with English and Japanese translations
  - Maintains compatibility with real-time WebSocket updates
  - Based on contribution from @qdhenry (PR #54, #74)
- **Docker Container Support** - Full containerization for easy deployment
  - Multi-stage Dockerfile for optimized container size
  - Docker Compose configuration for dashboard deployment
  - Support for both MCP server and dashboard modes
  - Volume mounting for `.spec-workflow` directory persistence
  - Comprehensive container documentation and examples
  - Based on contribution from @heavyengineer (PR #57, #73)
- **Internationalization (i18n) Framework** - Comprehensive multi-language support across all components
  - Backend i18n with async loading and LRU caching for MCP tools
  - Frontend i18n using react-i18next for dashboard interface
  - VSCode extension i18n support for webview components
  - Complete Japanese translations for all tools and UI elements
  - Dynamic import support for optimized bundle sizes
  - Environment variable validation for locale formats (supports en, ja, en-US, pt-BR patterns)
  - Build-time validation script ensuring translation consistency

### Technical Changes
- Implemented Mustache templating for safe string interpolation in translations
- Added LRU cache with 10MB memory limit and 1-hour TTL for performance
- Integrated locale file copying into build process for all components
- Added comprehensive i18n documentation guide with performance comparisons
- Created validation script for JSON syntax and template variable consistency
- Enhanced copy-static script to include locale directories
- Added support for VITE_I18N_DYNAMIC environment variable for lazy loading

### Improved
- Reduced initial bundle size with optional dynamic translation loading
- Better error handling with locale-specific fallback mechanisms
- Production-ready error sanitization to prevent information disclosure

## [0.0.25] - 2025-09-07

### Added
- **MCP Prompts Support** - Implemented full Model Context Protocol prompts capability
  - Added 6 interactive prompts for spec-driven development workflows
  - `create-spec` - Interactive spec document creation with guided workflow
  - `create-steering-doc` - Create AI agent guidance documents
  - `manage-tasks` - Task management with list, complete, reset, and status actions
  - `request-approval` - Initiate formal approval workflows
  - `spec-status` - Get comprehensive project status overviews
  - `workflow-guide` - Interactive workflow guidance with best practices
- **Prompt Discovery** - MCP clients can now discover available prompts via `prompts/list`
- **Argument Support** - All prompts accept typed arguments for customization
- **Context Integration** - Prompts include project context, dashboard URLs, and tool recommendations

### Technical Changes
- Added `src/prompts/` module with prompt definitions and handlers
- Updated server capabilities to declare prompts support with `listChanged` flag
- Added `ListPromptsRequestSchema` and `GetPromptRequestSchema` handlers
- Each prompt generates contextual messages to guide AI assistants through workflows

## [0.0.24] - 2025-09-07

### Fixed
- Fixed get-approval-status tool to include comments in response data, enabling AI tools to access approval comments for better context understanding.

## [0.0.23] - 2025-08-27

### Improved
- Added correct tool definitions to the server capabilities.
- Refined spec-workflow-guide tool instructions condensing instructions by 50% whilst guarenteeing the same effectiveness.
- Added workflow mermaid flowcharts to the spec-workflow-guide tool to help agents visualize the workflow.
- Refined all the tool descriptions to remove ambiguity and make them more concise, additionally adding intrustions to each one to give the agent an idea of when to use the tool.

### Fixed
- Fixed Steering Doc workflow where the agent would attempt to provide all 3 documents in a single approval.
- Removed Steering guide from spec-workflow-guide tool and ensured steering-guide tool is called for steering document creation.
- Added direct support for steering documents in the request-approval tool as there wasnt direct support for it and the agents were just working around it.

### Misc
- Removed MCP resource definition as this was part of the initial developement workflow but was not required in the end.

## [0.0.22] - 2025-08-25

### Improved
- Dashboard browser tab now displays the actual project name (e.g., "spec-workflow-mcp Dashboard") instead of generic "Spec Dashboard (React)"
- Tab title dynamically updates based on the resolved project directory name for better identification when multiple dashboards are open

## [0.0.21] - 2025-08-25

### Fixed
- Fixed dashboard displaying "." as project name when using `--project-dir .` by resolving the path to show actual directory name

## [0.0.20] - 2025-08-22

### Added
- Added `--AutoStartDashboard` flag to automatically start and open dashboard when running MCP server
- Added `--port` parameter support for MCP server mode (previously only worked with `--dashboard` mode)
- Added comprehensive `--help` command with usage examples and parameter documentation
- Added validation for unknown command-line flags with helpful error messages

### Improved
- Enhanced shutdown behavior messaging for MCP server mode
- Removed duplicate console logging when using custom ports
- Updated README with AutoStartDashboard configuration examples for all MCP clients
- Clarified that MCP server lifecycle is controlled by the MCP client (not Ctrl+C)

### Fixed
- Fixed issue where browser would attempt to open twice with AutoStartDashboard
- Fixed duplicate "Using custom port" messages in console output

## [0.0.19] - 2025-08-21

### Fixed
- Fixed MCP server shutdown issues where server process would stay running after MCP client disconnects
- Added proper stdio transport onclose handler to detect client disconnection
- Added stdin monitoring for additional disconnect detection safety
- Enhanced stop() method with better error handling and cleanup sequence

## [0.0.18] - 2025-08-17

### Improvements
- Selected spec on tasks page is now persisted across page refreshes and now allows for deeplinking.

## [0.0.17] - 2025-08-17

### Bug Fixes
- Fixed a bug where request approval tool would fail when starting the MCP server without a projectdir. (wasnt really a bug as projectdir was recommended but I have made this more robust).

## [0.0.16] - 2025-08-15

### Bug Fixes
- Fixed a bug where the dashboard would not automatically update task status when the MCP tool was called and a refresh was required to view new status.

## [0.0.15] - 2025-08-15

### Improvements
- Moved to custom alert & prompt modals rather than window.alert and window.prompt. This should fix issues with dashboard showing prompts in VSCode Simple Browser
- Moved highlight color picker to the comment modal rather than having it in the comments list.

### New Features
- Added Notification Volume Slider.

## [0.0.14] - 2025-08-14

### Added
- Added a new 'refresh-tasks' tool to help align the task list with the current requirements and design. This is particularly useful if you make changes to the requirements / design docs mid integration.

### Misc
- Removed some legacy markdown files that were left over from initial development.

## [0.0.13] - 2025-08-13

### Added
- Added support for relative project paths and the use of tilde (~) in project paths. Below path formats are now supported:
    - npx -y @pimzino/spec-workflow-mcp ~/my-project
    - npx -y @pimzino/spec-workflow-mcp ./relative-path
    - npx -y @pimzino/spec-workflow-mcp /absolute/path

## [0.0.12] - 2025-08-11

### Fixed
- Fixed a bug with prose containers which would limit rendered content from fully displaying in the view modals.
- Fixed a bug with package version not showing in the header / mobile menu.

## [0.0.11] - 2025-08-11

### Fixed
- Page refresh on websocket updates. Pages will no longer reset on websocket updates.
- Dashboard accessibility improvements.

### Added
- Optimized dashboard for tablets.
- Users can now specify a custom port for the dashboard web server using the `--port` parameter. If not specified, an ephemeral port will be used.
- Added the ability to change task status directly from the task page in the dashboard.

## [0.0.10] - 2025-08-10

### Added
- **Initial Multi-Language Framework** - Established foundational support for internationalization
  - Set up i18n infrastructure to support future language translations
  - Implemented framework for dynamic language switching across components
  - Laid groundwork for comprehensive multi-language support later expanded in v0.0.26-0.0.29

### Fixed
- Fixed bug with spec steering page not displaying correctly on smaller screens (mobile devices).

## [0.0.9] - 2025-08-10

### Fixed
- Clipboard API wasnt working in HTTP contexts over LAN. Added fallback method using `document.execCommand('copy')` for browsers without clipboard API access.

### Changed
- Updated copy prompt to only include task id and spec name.
- Improved copy button feedback with visual success/error states and colored indicators.
- Dashboard --> Updated viewport to 80% screen width in desktop and 90% on mobile devices.

### Added
- Spec document editor directly in the dashboard.
- Spec archiving and unarchiving in the dashboard.
- Steering document page for creating, viewing and editing steering documents directly from the dashboard.


## [0.0.8] - 2025-08-09

### Updated
- Rebuilt the web dashboard with a mobile first responsive design bringing you the following improvements:
    - Responsive Design
    - Improved UI / UX
    - Improved Performance
    - Disconnected from MCP server - must be started manually
    - Can now run multiple MCP server instances for the same project on a single dashboard instance


**NOTE: This is a breaking change. The dashboard will no longer auto start and must be manually run. Please review the README for updated instructions.**

## [0.0.7] - 2025-08-08

### Fixed
- Fixed a bug with the task parser / manage-tasks tool refusing to find tasks.

### Updated
- Improved the task parser and created a task parser utility function to be shared across tools and UI.

## [0.0.6] - 2025-08-08

### Updated
- Refined the spec workflow guide to remove any ambiguity, made it more concise.
- Refined manage-tasks tool description.
- Refined request-approval tool description and next steps output.
- Refined create-spec-doc tool next steps output.

### Added
- Imporoved dashboard task parser and task counter to support Parent/Child task relationships otherwise known as subtasks.
    - Parent tasks if only including a name will be parsed as a Task Section Heading in the dashboard.
    - The parser should now be more flexible to handle tasks in various formats as long as they still follow the same checklist, task name, and status format at the very least.

## [0.0.5] - 2025-08-07

### Updated
- Refined spec workflow to include conditional web search for the design phase to ensure the agent is providing the best possible for all phases.

### Fixed
- Improved task progress cards to display all task information in the card.

## [0.0.4] - 2025-08-07

### Fixed
- Fixed clipboard copying functionality in dashboard for HTTP contexts (non-HTTPS environments)
- Added fallback clipboard method using `document.execCommand('copy')` for browsers without clipboard API access
- Improved copy button feedback with visual success/error states and colored indicators
- Enhanced mobile device compatibility for clipboard operations
- Removed development obsolete bug tracking functionality from dashboard frontend

## [0.0.3] - 2025-08-07

### Updated
- Updated README.md with example natural language prompts that will trigger the various tools.
- task-template.md updated to remove atomic task requirements and format guidelines and moved them to the spec workflow guide tool.
- Refined instructions for the agent to output the dashboard URL to the user.
- Removed the Steering Document Compliance section from tasks-template.md for simplification.

### Added
- I have added a session.json in the .spec-workflow directory that stores the dashboard URL and the process ID of the dashboard server. This allows the agent to retrieve the dashboard URL as well as the user if required. Note: This should help users one headless systems where the dashboard us unable to auto load, you can retrieve the session information from the json file.

### Fixed
- Misc fixes cause HEAP out of memory issues on the server causing the server to crash when running more than one instance.

### Added

## [0.0.2] - 2025-08-07

### Updated
- Updated README.md with showcase videos on youtube.
- Removed testing mcp.json file that was left over from initial development.

## [0.0.1] - 2025-08-07

### Added
- MCP server implementation with 13 tools for spec-driven development
- Sequential workflow enforcement (Requirements → Design → Tasks)
- Real-time web dashboard with WebSocket updates
- Document creation and validation tools
- Human-in-the-loop approval system
- Template system for consistent documentation
- Context optimization tools for efficient AI workflows
- Task management and progress tracking
- Cross-platform support (Windows, macOS, Linux)
- Support for major AI development tools (Claude Desktop, Cursor, etc.)
- Automatic project structure generation
- Dark mode dashboard interface
- GitHub issue templates
