# Security

## Report a vulnerability

Please report it privately: [open a private report](https://github.com/Pimzino/spec-workflow-mcp/security/advisories/new). Do not open a public issue or pull request.

Include the version, the steps to reproduce it and what an attacker could do. One person looks after this project, so there is no guaranteed response time.

Once a fix is released, the report is published and you are credited, unless you prefer not to be.

## Supported versions

Only the newest release on npm and in the extension marketplaces gets security fixes.

## What the dashboard protects against

The dashboard is made for one person on their own computer. This section describes version 3.0.0 and newer.

- It listens on `127.0.0.1` only, unless you change that.
- Other websites cannot read your data or change anything. Requests for unknown host names are rejected.
- It reads and writes only in the projects in its list (for a git worktree also in the main checkout), in the `.spec-workflow` folder they use, and in its own folder for shared state. You and your agents can add projects.

**It has no login.** Anybody who can reach its address can read and change your specs and approve requests. Do not open it to a network directly. Put a reverse proxy with a login in front of it. The [configuration guide](docs/CONFIGURATION.md#reverse-proxy) shows how.
