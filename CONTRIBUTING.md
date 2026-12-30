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

- The version: `npm ls -g @pimzino/spec-workflow-mcp`, or the version shown in the dashboard
- Your operating system, Node.js version and AI tool
- The exact steps, what you expected and what happened
- Any error text, copied as text

## Set up the project

You need Node.js 22.12 or newer (26 LTS is best) and Git.

```bash
git clone https://github.com/Pimzino/spec-workflow-mcp.git
cd spec-workflow-mcp
npm ci
npm run build
npm test
```

[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) explains the code and the development servers.

## Before you hand in a change

- `npm test` and `npm run build` pass.
- New behaviour has a test. A bug fix has a test that fails without the fix.
- One change per pull request, as small as it can be.
- New text in the dashboard is translated in all 11 languages. `npm run validate:i18n` checks this.
- You have read and understood every line, including lines an AI wrote for you.

## Licence

This project uses the [GPL-3.0 licence](LICENSE). Your contribution is released under the same licence.
