# Change Log

All notable changes to the "spec-workflow-mcp" extension will be documented in this file. After 1.3.0, [versions are year, month and number](https://github.com/Pimzino/spec-workflow-mcp/blob/main/CONTRIBUTING.md#versions).

Check [Keep a Changelog](http://keepachangelog.com/) for recommendations on how to structure this file.

## [Unreleased]

### Added
- **Choose Project Folder** and **Use Workspace Folder** in the Command Palette. They do the same as the buttons under **Folder** on the **Overview** view.

### Fixed
- A decision that another program saves at the last moment is no longer replaced. The message then says that the review has a decision.
- After **Undo**, the text you sent is back: the reason of a rejection in its field, the note of a change request as a comment. The field also keeps what you typed when you close it without sending, as in the web dashboard.
- Messages about reviews, specs, tasks and discoveries that could not be opened or changed are in your language. They were in English.
- After a change of the language, the links above an open document and its comments change too. The title of a comment is now a noun in every language, such as "Kommentar" instead of "Kommentieren".
- A document that cannot be read, of a spec or for steering, no longer looks as if it was not written yet. It now says "Cannot be read", and so does the list of tasks.

## [2027.1.0] - 2027-01-01

### Breaking changes
- **Files that can hold secrets can no longer be reviewed:** files whose name starts with a dot, such as `.env` or `.gitignore`, files in a `.git` folder, and the settings `.cursor/mcp.json`, `.vscode/mcp.json` and `.claude/settings.local.json`. Reject reviews of such files that are still open.

### Added
- **Connect an AI Tool** in the Command Palette, and on the view of a folder without specs. It opens the setup guide for each AI tool.

### Fixed
- When `specs` or `archive` was a link to a place outside the project, the view listed the folders there without their documents. Such a folder now counts as missing. To keep specs elsewhere, link the whole `.spec-workflow` folder.
- Restoring a spec could remove empty folders outside the project when `specs` was such a link.
- A spec or steering document that is a link opens only if the file behind it ends in `.md`.

## [1.3.0] - 2026-12-31

### Added
- Discoveries on the **Logs** view, as in the web dashboard: approved requirements or design that are wrong or cannot be met as written, or a decision of yours that the task needed and they do not contain. The tab counts the new ones of all active specs. Mark each as "Plan should change", "Only a detail" or "Not right", change that later, and filter the logs by it. The list marks the logs with a plan that should change, and each choice explains itself when you point at it or reach it with the keyboard. Agents record discoveries with version 3.1.0 of the MCP server or newer.
- **Change Language** in the Command Palette. It lists all 11 languages by their own name and by their name in the current language.

### Fixed
- When the extension and the web dashboard changed the status of tasks in the same spec at the same moment, one of the two changes could be lost without a message. Now they wait for each other. Update both to get this.
- Implementation logs with Windows line endings are read correctly. Before, details such as the purpose and location of a function were missing, and the filter could list a task twice.
- Changing the status of a task is much less likely to bring `tasks.md` back when it was deleted at the same moment.

## [1.2.0] - 2026-12-30

Version 1.1.8 was never published. This version includes its changes.

### Please note
- **Comments reach your agent now.** Comments written in the editor were saved in a form that agents could not read, so they arrived as "undefined". Comments you already wrote are repaired when you send them.
- Approving from the side bar asks first when the document has not been on screen in its current version.

### Changed
- New look that follows your VS Code theme, also in high contrast, with the same words as the web dashboard.
- Comments sit next to the text, in VS Code's own comment view. The separate comment window and its colour picker are gone.
- Decisions, blocked tasks and archiving use VS Code's own dialogs and messages. Every decision and every archiving can be undone from its message.
- The activity bar shows how many reviews are waiting.
- **Open Spec** opens the current document of the spec here, instead of its folder in a new window.
- The commands for a review only appear for files that are under review.
- Reading and writing files follows exactly the rules of the MCP server. Links that lead out of the project are not followed.
- Every decision stores which version of the document it is about, so the web dashboard shows the right status.
- A review can be rejected even when its document is missing or cannot be read.
- Texts from documents, reviews and comments are shown as plain text.
- The language, sound and support buttons moved to the settings and to the menu of the view.

### Added
- **Approve**, **Request changes** and **Reject** as links above the first line of a document under review.
- Search on the **Specs** view.
- **Tasks** opens at the blocked task, or at the one in progress.
- When your agent changes a document while you write a comment, the comment keeps the text it is about. If that text is gone, or several lines are possible, the extension tells you or asks.
- All 11 languages in the settings, and translated commands and settings.
- Approving or requesting changes for a document with unsaved changes saves it first, after a question. The decision is about exactly the saved text.
- The **Reviews** view names the project folder when it is not the open one.
- A message when a document changed while you were deciding. Nothing is sent then.
- Tasks without details can be changed, and count in the progress.

### Fixed
- **Refresh** did nothing.
- New reviews only showed up after you closed the message about them.
- Logs and "open in editor" ignored a custom workflow folder.
- Adding a comment to a file without a review said that it worked, but saved nothing.
- Archiving moves the reviews of a spec along with it.
- The description of `specWorkflow.workflowRoot`: it is the folder that contains `.spec-workflow`. The path of `.spec-workflow` itself works as well.

### Removed
- The message at the first start.
- Specs directly in `.spec-workflow/<name>`, and approvals directly in `.spec-workflow/approvals`. The MCP server does not read them.

### Security
- Stricter content policy for the view, and checks on everything it sends to the extension.
- No known vulnerabilities in the packages used to build it. There were 25.

## [1.1.8] - 2026-05-04

### Added
- **Blocked Task Status** (PR #198) - Support for marking tasks as blocked:
  - Blocked option in task status dropdown with red styling
  - Blocked reason modal (input field + Skip/Set Blocked buttons)
  - Blocked reason displayed on task cards with ban icon
  - Full message chain: Webview → vscode-api → SidebarProvider → SpecWorkflowService → core parser
  - All 11 locale files updated with blocked status translations

### Security
- **Bump vite to 6.4.2** (CVE-2026-39365, CVE-2026-39363) - Fixed path traversal in `.map` file handling and arbitrary file read via WebSocket `fetchModule` in the Vite dev server. Dev-only dependencies, exploitable only when dev server is exposed to the network with `--host`.

## [1.1.7] - 2026-01-28

### Added
- **Configurable Workflow Root** (Issue #193) - Support for custom `.spec-workflow` folder location:
  - New VSCode setting `specWorkflow.workflowRoot` for specifying custom path
  - **Workflow Location** card in Overview tab with current path display
  - **Browse** button to select folder via native file picker
  - **Reset** button to restore default workspace root behavior
  - Ideal for multi-root workspaces where `.spec-workflow` needs to be at a higher directory level
  - Full i18n support for all 11 locales

## [1.1.6] - 2026-01-24

### Added
- **Bulk Approval Management** (PR #181) - New batch selection and action system for managing multiple approval requests:
  - **Selection Mode** - Toggle to enable multi-select with visual checkboxes on approval items
  - **Select All / Deselect All** - Quick controls to select or clear all visible approval items
  - **Batch Actions** - Approve All or Reject All selected items in a single operation
  - **Undo Operations** - 30-second undo window with visual progress bar countdown after batch actions
  - **Continue-on-Error** - Batch operations process all items and report individual failures without stopping
  - **Full i18n Support** - Translations for all 11 supported locales

## [1.1.5] - 2026-01-24

### Added
- **Custom Typography System** - Added locally-bundled fonts for improved readability and visual consistency:
  - **Inter** (400, 500, 600, 700 weights) - Modern sans-serif for UI text
  - **JetBrains Mono** (400, 500, 700 weights) - Developer-focused monospace for code
  - Fonts are bundled locally in the extension (no CDN dependency)
  - Updated Content Security Policy to allow font loading
  - Updated Vite config to copy font assets during build

## [1.1.4] - 2026-01-23

### Security
- **Dependency Updates** - Fixed 6 vulnerabilities (3 high, 2 moderate, 1 low) via `npm audit fix`:
  - `diff` - DoS vulnerability in parsePatch/applyPatch (GHSA-73rr-hh4g-fpgx)
  - `glob` - Command injection via -c/--cmd (GHSA-5j98-mcp5-4vw2)
  - `js-yaml` - Prototype pollution in merge (GHSA-mh29-5h37-fv8m)
  - `preact` - JSON VNode Injection (GHSA-36hm-qxxp-pg3m)
  - `tar` - Arbitrary file overwrite and symlink poisoning (GHSA-8qq5-rm4j-mr97, GHSA-r6q2-hw4h-h46w)
  - `vite` - Multiple server.fs bypass vulnerabilities (GHSA-g4jq-h2w9-997c, GHSA-jqfw-vq24-v9c3, GHSA-93m4-6634-74q7)

## [1.1.3] - 2025-12-10

### Fixed
- **Task Parser Alignment** - Aligned VSCode extension task parser with dashboard parser for consistent task parsing behavior

## [1.1.2] - 2025-11-10

### Fixed
- **Task Status Update Bug** (PR #139) - Fixed task status updates failing in VSCode extension:
  - Removed race condition from redundant `sendTasks()` call that competed with file watcher auto-refresh
  - Synced extension's taskParser regex with core parser (removed `$` anchor, fixed capture groups)
  - Changed validation to allow no-op updates instead of throwing errors
  - Added debug logging for better diagnostics
  - Result: Task status updates now work reliably in VSCode extension sidebar

### Changed
- **Implementation Logs Format** - Updated to support new markdown-based implementation logs (migrated from JSON format)

## [1.1.0]

### Added
- Added Integration Log page to the extension. This aligns the extension with the new MCP Server functionality.

## [1.0.0]

### Updated
- Updated task parser to support the new structured prompt format.

**NOTE: Extension version is now in sync with MCP server version and out of beta.**

## [0.0.11]

### Fixed
- Fixed "ReferenceError: t is not defined" errors in multiple components:
  - `CommentModal` in VSCode extension (Comment editing interface)
  - `comment-modal.tsx` wrapper (Modal context provider)

## [0.0.10]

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

## [0.0.9]

### Added
- **AI Prompt Generation for Tasks** - Enhanced task management with intelligent prompt generation
  - Copy task button now uses custom AI prompts when available in tasks.md
  - Added support for parsing `_Prompt:` metadata fields from task definitions
  - Structured prompts follow Role | Task | Restrictions | Success format for better AI guidance
  - Graceful fallback to default prompts for backward compatibility with existing workflows
  - New localization keys for prompt-related UI elements in English, Chinese, and Japanese
  - Added Prompt to UI for previewing the prompt for the task in a collapsible section

### Enhanced
- **Task Parsing** - Extended task parser to extract and utilize custom AI prompts
- **User Experience** - Context-aware prompts provide more specific guidance to AI agents
- **Multi-language Support** - Added prompt-related translations for all supported languages

### Added
- **Manual Language Selector** - Added dropdown for manual language selection in VSCode extension webview
  - Implemented Radix UI dropdown menu component with proper styling
  - Added language selector to extension header with support for English, Japanese, and Chinese
  - Integrated with existing i18n framework for dynamic language switching
  - Includes message handling between webview and extension for language preference persistence

## [0.0.8]

### Added
- **Chinese (zh) Language Support** - Comprehensive Chinese translations for the VSCode extension webview
  - Complete Chinese translations for all UI elements in the webview interface
  - Integration with react-i18next for dynamic language switching
  - Consistent terminology and UI text aligned with the main MCP server translations

## [0.0.6]

### Added
- **Copy Instructions for Steering Documents** - Added "Copy Instructions" button to steering documents section
  - Single button in steering documents card header provides comprehensive instructions for all three steering documents
  - Covers product.md, tech.md, and structure.md with clear guidance for each document type
  - Includes visual feedback ("Copied!" state) and robust clipboard handling with fallback support
  - Follows existing UI patterns and integrates seamlessly with current extension functionality

## [0.0.5]

### Fixed
- Improved text contrast in task card leverage sections for better readability in both light and dark themes
- Fixed navigation bar visibility in light mode by adding subtle border and shadow

## [0.0.4]

### Changed
- Branding update.

**No functional changes.**

## [0.0.3]

### Changed
- Updated Approval View to support steering documents properly.
- Updated Specification dropdown to "Document" instead.

## [0.0.2]

### Fixed
- Long file paths in task cards now display with horizontal scrollbars instead of being cut off

## [0.0.1]

### Initial Release

- Feature parity with web based dashboard!