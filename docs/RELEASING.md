# Releasing

A release starts with a Git tag. GitHub Actions tests, builds and checks the package, then waits. Nothing is published until the owner approves.

| Tag | Workflow | Published to | Approvals |
| --- | --- | --- | --- |
| `v2027.1.0` | `release-npm.yml` | npm, then a GitHub Release | GitHub, then npmjs.com with 2FA |
| `extension-v2027.1.0` | `release-extension.yml` | VS Code Marketplace and Open VSX, then a GitHub Release | GitHub |

[CONTRIBUTING.md](../CONTRIBUTING.md#versions) has the rules for versions and breaking changes. The workflow stops when a version does not follow them or is not higher than the last release.

Do the [one-time setup](#one-time-setup) before you push the first tag. If an environment does not exist, GitHub creates it without any protection.

## Release the npm package

1. In a pull request, set the version and update the changelog:
   ```bash
   npm version 2027.1.0 --no-git-tag-version
   npm run sync:plugin-version
   ```
   In `CHANGELOG.md`, rename `## [Unreleased]` to `## [2027.1.0] - YYYY-MM-DD`. The date must be in the month of the version. If you approve the release in the next month, it keeps its number.
2. Merge the pull request. Wait until CI is green on `main`.
3. Tag that commit:
   ```bash
   git switch main && git pull
   git tag v2027.1.0 && git push origin v2027.1.0
   ```
4. Open the run in [Actions](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/release-npm.yml). When `build` is green, click **Review deployments**, select `npm-release`, then **Approve and deploy**.
5. Open the [package on npmjs.com](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp), go to **Staged Packages**, check the version and tag, click **Approve** and confirm with 2FA.
6. The run sees the new version on npm and creates the GitHub Release. It waits up to 2 hours. If you approve later, use **Re-run failed jobs**.

A beta has the number of the release it leads to, such as `2027.2.0-beta.0`, and can come out in the month before. It gets the npm tag `next`, never `latest`. Users install it with `@pimzino/spec-workflow-mcp@next`.

Only the newest version gets fixes, as the next number. There are no releases for older versions.

## Release the extension

1. In a pull request, set `version` with `npm version 2027.1.0 --no-git-tag-version` in `vscode-extension/`, and add a matching section to `vscode-extension/CHANGELOG.md`. The Marketplace does not accept versions with a suffix such as `-beta.1`.
2. Merge, wait for CI, then push the tag `extension-v2027.1.0`.
3. Open the run in [Actions](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/release-extension.yml), click **Review deployments**, select `extension-release`, then **Approve and deploy**.

There is no second approval for the extension. Both stores publish as soon as you approve.

## If something fails

- **The build fails.** Nothing was published. Fix it in a pull request and release a new version.
- **One extension store fails.** The other one is not affected. Use **Re-run failed jobs**. A store that already has the version is skipped.
- **npm says it needs login (`ENEEDAUTH`).** The trusted publisher is missing, expired or has a typo. Fix it, then use **Re-run failed jobs**.
- **The staged npm package looks wrong.** Click **Reject** on npmjs.com, cancel the run and release a new version.

Use **Re-run failed jobs**, not **Re-run all jobs**. The second one builds a new file.

## One-time setup

Steps 1 and 2 were done on 30 December 2026 and are listed so they can be checked or repeated. Only the owner can do the others.

### 0. Remove the stored npm token

Do this first. No workflow uses `NPM_TOKEN` any more, but while it exists, anybody who can push a workflow to this repository could publish with it and skip the approvals.

1. In [Settings > Secrets and variables > Actions](https://github.com/Pimzino/spec-workflow-mcp/settings/secrets/actions), delete `NPM_TOKEN` if it is listed.
2. In your npm account, open **Access Tokens** and revoke the token.

### 1. GitHub environments

Open [Settings > Environments](https://github.com/Pimzino/spec-workflow-mcp/settings/environments) and do this for `npm-release` with the tag rule `v*`, then for `extension-release` with the tag rule `extension-v*`:

1. Click **New environment**, enter the name, click **Configure environment**.
2. Select **Required reviewers** and add `Pimzino`. Leave **Prevent self-review** off, or you cannot approve your own tags.
3. Clear **Allow administrators to bypass configured protection rules**.
4. Click **Save protection rules**.
5. Under **Deployment branches and tags**, choose **Selected branches and tags**. Click **Add deployment branch or tag rule**, set **Ref type** to **Tag**, enter the tag rule, click **Add rule**.

### 2. Tag ruleset

1. Open [Settings > Rules > Rulesets](https://github.com/Pimzino/spec-workflow-mcp/settings/rules). Click **New ruleset > New tag ruleset**.
2. Name it `Release tags` and set **Enforcement status** to **Active**. Leave the bypass list empty.
3. Under **Target tags**, add the patterns `v*` and `extension-v*`.
4. Select **Restrict updates** and **Restrict deletions**. Click **Create**.

Release tags can then not be moved or deleted.

### 3. npm trusted publisher

Do this on the day of the release. The setup expires if the first publish is not finished within 2 days.

1. Open the [package settings](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp/access).
2. Under **Trusted Publisher**, choose **GitHub Actions** and enter:
   - Organization or user: `Pimzino`
   - Repository: `spec-workflow-mcp`
   - Workflow filename: `release-npm.yml`
   - Environment name: `npm-release`
   - Allowed actions: only `npm stage publish`. Do not allow `npm publish` or `npm dist-tag`.
3. Save. npm does not check these values until the first release, so read them twice.

### 4. VS Code Marketplace trusted publisher

1. Open the [publisher page](https://marketplace.visualstudio.com/manage/publishers/Pimzino) and select **Trusted Publishing**.
2. Expand **Create** and enter:
   - Policy name: `Release workflow`
   - Repository owner: `Pimzino`
   - Repository: `spec-workflow-mcp`
   - Workflow: `release-extension.yml`
   - Environment: `extension-release`
3. Click **Create**.

### 5. Open VSX trusted publisher

1. Open [Settings > Trusted Publishers](https://open-vsx.org/user-settings/trusted-publishers) and pick the namespace `Pimzino`. You must be an owner of it.
2. Choose **GitHub Actions** for the extension `spec-workflow-mcp` and enter:
   - Organization or user name: `Pimzino`
   - Repository name: `spec-workflow-mcp`
   - Workflow filename: `release-extension.yml`
   - Environment name: `extension-release`
3. Confirm.

### 6. Close the old ways to publish

Do this after the first release of each kind has worked.

1. In the npm [package settings](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp/access), under **Publishing access**, select the option that requires two-factor authentication and disallows tokens. Save.
2. Revoke the [Azure DevOps tokens](https://dev.azure.com/) (**User settings > Personal access tokens**) and [Open VSX tokens](https://open-vsx.org/user-settings/tokens) you used to publish by hand.

Anybody with admin access to this repository can change the environments and the ruleset. npm still asks for your 2FA code then. The extension stores do not, so give admin access only to people and tools you trust with a release.

## Checks you can run locally

```bash
npm ci && npm run build
npm run test:release
npm pack --ignore-scripts
node scripts/release/check-contents.mjs pimzino-spec-workflow-mcp-*.tgz
node scripts/release/smoke-test.mjs pimzino-spec-workflow-mcp-*.tgz
```

If a new kind of file belongs in a package, add it to the allow list in `scripts/release/check-contents.mjs`.

## Security updates of packages inside

The npm package [contains the packages it uses](DEVELOPMENT.md#npm-package). So users get a fix in one of them only with a new version of ours, and `npm audit` on their computer does not see them. When Dependabot or the audit in CI reports one that the server uses, update it and release.

For GitHub, these packages are for development only. In public repositories, it closes [low-impact alerts of such packages](https://docs.github.com/en/code-security/dependabot/dependabot-auto-triage-rules/about-dependabot-auto-triage-rules) by itself, for example about slow requests or [files that others can reach](https://docs.github.com/en/code-security/reference/supply-chain-security/criteria-for-preset-rules). Here they can concern the dashboard, so turn that off: **Settings > Advanced Security**, the gear next to **Dependabot rules**, then the rule under **GitHub presets**.

## References

- npm: [trusted publishers](https://docs.npmjs.com/trusted-publishers/), [staged publishing](https://docs.npmjs.com/staged-publishing/)
- VS Code Marketplace: [publishing extensions](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)
- Open VSX: [trusted publishing](https://github.com/eclipse-openvsx/openvsx/wiki/Trusted-Publishing)
- GitHub: [environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)
