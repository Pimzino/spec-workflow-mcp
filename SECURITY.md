# Security

## Report a vulnerability

Please report it privately: [open a private report](https://github.com/Pimzino/spec-workflow-mcp/security/advisories/new). Do not open a public issue or pull request.

Include the version, the steps to reproduce it and what an attacker could do. One person looks after this project, so there is no guaranteed response time.

Once a fix is released, the report is published and you are credited, unless you prefer not to be.

## Supported versions

Only the newest release on npm and in the extension marketplaces gets security fixes. That includes fixes in the packages that the npm package contains. `npm audit` and scanners of Docker images do not see those packages. `dist/licenses.md` lists them, most with their versions.

## What the dashboard protects against

The dashboard is made for one person or a team that trusts each other. This section describes the newest version.

- It listens on `127.0.0.1` only, unless you change that.
- Without a login, it does not start with an address or a name that others could reach, and it refuses requests that came through a proxy or a tunnel when they can be recognised.
- With a [login](docs/LOGIN.md), everything except the files of the page needs your sign-in. Agents need a token, and a token can never approve. With accounts, each person has a [role](docs/LOGIN.md#roles), and can sign in with the [login of your company](docs/LOGIN.md#company-login) or a [Windows account](docs/LOGIN.md#active-directory).
- Other websites cannot read your data or change anything. Requests for unknown host names are rejected.
- It reads and writes only in the projects in its list (for a git worktree also in the main checkout), in the `.spec-workflow` folder they use, and in its own folder for shared state. You and your agents can add projects.

**The login is off until you turn it on.** Do that before you forward the port in any way: some forwarders leave no trace, and the dashboard then takes a stranger for you. [What a login protects](docs/LOGIN.md#what-a-login-protects-and-what-it-does-not) also says what it cannot prevent.
