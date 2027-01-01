# Contributing

Thank you for wanting to help. Please read this before you write any code.

## Talk first, then code

1. **Open an issue.** Say what is wrong or missing, and what you would change.
2. **Wait for a reply from the repo owner, [@Pimzino](https://github.com/Pimzino).** Agree on the approach and the scope there.
3. **Then write the code.** Once you have agreed, the owner arranges how your change gets in.

Pull requests are limited to collaborators. A pull request that was not agreed in an issue first is closed without discussion. This keeps the project small enough for one person to look after, and saves you from writing code that cannot be merged.

You can help without code too: a clear bug report, a tested fix idea or a correction to a translation is just as useful.

## Report a security problem

Do not open an issue. Follow [SECURITY.md](SECURITY.md).

## Write a good bug report

- The version in your MCP configuration, such as `@latest` or `@2027.1.0`, and when you installed or last restarted it
- Your operating system, Node.js version and AI tool
- The exact steps, what you expected and what happened
- Any error text, copied as text

## Set up the project

You need Node.js 26 LTS or newer and Git.

```bash
git clone https://github.com/Pimzino/spec-workflow-mcp.git
cd spec-workflow-mcp
npm ci
npm run build
npx vitest run
```

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) explains the code and the development servers.

## Before you hand in a change

- `npx vitest run` and `npm run build` pass.
- New behaviour has a test. A bug fix has a test that fails without the fix.
- One change per pull request, as small as it can be.
- New text in the dashboard is translated in all 11 languages.
- You have read and understood every line, including lines an AI wrote for you.

## Versions

Versions are `YEAR.MONTH.NUMBER`, [as in Home Assistant](https://contributors.home-assistant.io/core/development/versioning/). The month has no leading zero. The number starts at 0 in every month: the first release of January 2027 is `2027.1.0`, the third is `2027.1.2`. The npm package with its Claude Code plugins has one count, the VS Code extension has its own.

This number does not say whether an update breaks something. So the changelog does: what stops working, and what people have to do about it, goes under `### Breaking changes` at the top of the entry, which becomes the release notes. An entry without that heading breaks nothing.

## Licence

This project uses the [GPL-3.0 licence](LICENSE). Your contribution is released under the same licence.
