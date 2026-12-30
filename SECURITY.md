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
- It rejects requests from other websites and for unknown host names.
- It reads and writes only inside the projects you add.

**It has no login.** Anybody who can reach its address can read and change your specs and approve requests. If you open it to a network, put a reverse proxy with a login in front of it. The [Docker guide](containers/README.md#external-access-with-authentication) shows how.
