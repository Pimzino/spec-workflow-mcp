# Login, and access from other devices

The dashboard starts without a login and only answers on your own computer. Turn on a login before you open it on a phone, through a tunnel or in a network.

- [Choose who has to sign in](#choose-who-has-to-sign-in)
- [Turn on a password](#turn-on-a-password)
- [Accounts for a team](#accounts-for-a-team)
- [Company login](#company-login) with Entra ID, Okta, Keycloak or Google
- [Connect your agents](#connect-your-agents)
- [Cloudflare Tunnel](#cloudflare-tunnel)
- [Your own proxy](#your-own-proxy)
- [In your network](#in-your-network)
- [Docker](#docker)
- [A forgotten password](#a-forgotten-password)
- [What a login protects, and what it does not](#what-a-login-protects-and-what-it-does-not)
- [Update from an earlier version](#update-from-an-earlier-version)

## Choose who has to sign in

| `--auth` | For | What happens |
| --- | --- | --- |
| `off` (default) | You, on this computer | Nobody signs in. Requests from outside are refused when they can be recognised |
| `password` | You, from any device | One password for the dashboard. Agents that connect over HTTP need an access token |
| `accounts` | A team | Each person signs in, with a password or with the [login of your company](#company-login), and has a role. Reviews show who decided. Agents need an access token here too |
| `external` | You have a login in front, such as Cloudflare Access | This program has no login of its own. It trusts everybody who gets through |

The choice is remembered, so you give it once. `SPEC_WORKFLOW_AUTH` does the same as `--auth`, for Docker and scripts.

Without a login, the dashboard does not start if its settings name an address that is not your computer. It says why, and ends with exit code 78.

Agents over stdio and the VS Code extension work on files of your computer. A login changes nothing for them. What somebody decides in VS Code has no name in the dashboard.

## Turn on a password

Stop the dashboard and start it like this, once:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard --auth password
```

It prints a link. Open it and set a password. The link works once, for 30 minutes.

Or open **Settings > Login** in the dashboard and choose **Password**. The dashboard locks at once. Then run this on the same computer to get the link:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --auth-link
```

You stay signed in for 7 days on each device. If the dashboard [starts at login](CONFIGURATION.md#start-at-login), the login stays on there too.

To change the password, open **Settings > Login**.

To turn the login off, stop the dashboard and start it once with `--dashboard --auth off`. The page cannot do this. With start at login, run `--start-at-login on --auth off` instead.

## Accounts for a team

Stop the dashboard and start it like this, once:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard --auth accounts
```

1. Open the link that it prints. Choose a name, a username and a password. You are the first admin.
2. Connect a project, if the list is still empty. The settings appear after that.
3. Open **Settings > People** and click **Add person**. Choose a role.
4. Send the link to that person, in any way you like. It works once, for 24 hours. The person sets a password with it and is signed in.

Or choose **Accounts** under **Settings > Login**, and get the link for step 1 with `--auth-link`.

Others must be able to open the dashboard. Give it a [public name](#cloudflare-tunnel) in `SPEC_WORKFLOW_ALLOWED_HOSTS`, and the links contain that name. If you open the dashboard on its public address, they contain that one. Without either, a link works only on the computer with the dashboard, and the page says so.

### Roles

A role counts for all projects.

| | Viewer | Reviewer | Admin |
| --- | --- | --- | --- |
| Read everything: specs, reviews, logs, jobs | Yes | Yes | Yes |
| Decide on reviews and discoveries, edit documents, change tasks, archive specs | | Yes | Yes |
| Have access tokens for agents | | Yes, for projects in the list | Yes, for every folder |
| Add and remove projects, manage cleanup jobs | | | Yes |
| Manage people, and see and revoke everybody's tokens | | | Yes |

Documents tell your agents what to do, and a reviewer can approve their own edit. So give this role only to people you trust with that.

### Change and remove people

- **A new role** counts at once, in open tabs and for agents. The tokens of somebody who becomes a viewer stop working. They work again when the person gets another role.
- **Remove** signs the person out everywhere at once and deletes their tokens. What they decided stays in the history.
- **A lost link or a forgotten password:** open the menu of the person in the list and make a new link. The old link then no longer works.
- **For everything that lets somebody in or concerns an admin,** you need to [confirm that it is you](#confirm-that-it-is-you): adding a person, a new link, a role above viewer, and removing or changing an admin. An open tab alone is not enough. When somebody becomes an admin, an open link for them ends.
- **One admin with a password always stays.** The dashboard refuses to remove the last one or to give them another role.

Everybody can change their own password in the menu with their name, at the bottom of the side bar.

### Who decided

**Activity**, and **History** in each spec, show who asked for a review and who decided. This is in the database of the login, not in the files of the project. So it stays when an agent deletes a review after use, which is normal.

"Not known" means that the dashboard did not see the decision: somebody decided in VS Code, or before accounts were on, or a program changed the file of the review. If a program changes a decision afterwards, you see both: the real one with its name, and the changed one as "Not known".

### From a password to accounts, and back

| From | To | What happens |
| --- | --- | --- |
| `password` | `accounts` | The dashboard prints a link. Choose a name, a username and a new password. Your access tokens stay |
| `accounts` | `password` | **All people except one admin are removed,** and all access tokens. The oldest admin with a password stays. The [company login](#company-login) is turned off and its settings are deleted. The names in the history stay too |
| `accounts` | `off`, then `accounts` again | People and tokens stay. Everybody has to sign in again |

These changes need the command line, such as `--dashboard --auth accounts`. The page can only turn a login on, and it does not replace accounts by a password. Neither does `SPEC_WORKFLOW_AUTH`: with `password` and accounts, the dashboard does not start. Only `--auth password` removes people. [Docker](#docker) has its own steps.

## Company login

People sign in where they sign in for everything else at work (single sign-on, SSO). Your company decides who they are and can ask for a second factor. Groups there decide the role here. It works next to passwords, for one provider at a time.

**You need:**

- [Accounts](#accounts-for-a-team), and to be an admin.
- **A fixed address with `https://`**, from [a tunnel with a name of your own](#with-a-name-of-your-own) or [your own proxy](#your-own-proxy). Set `SPEC_WORKFLOW_ALLOWED_HOSTS` to its full name. A quick tunnel does not work, because its name changes.
- Somebody who can register a program at your provider.

**Steps:**

1. Open the dashboard on its `https://` address, then **Settings > Login > Company login > Set up**.
2. Copy the **redirect URI** from there. It is `https://<your address>/api/auth/callback/sso`.
3. Register the dashboard at your provider: [Entra ID](#microsoft-entra-id), [Okta](#okta), [Keycloak](#keycloak) or [Google](#google-workspace).
4. Enter the address of the provider, the client ID, the client secret and your password, and click **Test**.
5. Choose which group gets which role. **Sign in to try** shows which groups the provider sends about you, and what you would be. It signs nobody in.
6. Enter your password and turn it on. The sign-in page now has a button for it.

### Microsoft Entra ID

In the [Microsoft Entra admin center](https://entra.microsoft.com), under **Entra ID > App registrations**:

1. **New registration.** Choose accounts in this organizational directory only. As redirect URI, choose **Web** and enter the one from the dashboard.
2. From **Overview**, copy the **Application (client) ID** and the **Directory (tenant) ID**. The address of the provider is `https://login.microsoftonline.com/<Directory (tenant) ID>/v2.0`.
3. **Certificates & secrets > New client secret.** Copy the **Value**, not the ID. It ends on a date that you choose, and then nobody gets in until you enter a new one.
4. **App roles > Create app role**, for example `Spec.Admin`, `Spec.Reviewer` and `Spec.Viewer`, for users and groups. In the dashboard, write the **Value** of each.
5. **Token configuration > Add optional claim > ID > `auth_time`.** Without it, people cannot [confirm that it is them](#confirm-that-it-is-you).
6. Under **Enterprise applications**, open the same app. In **Properties**, set [Assignment required](https://learn.microsoft.com/en-us/entra/identity-platform/howto-restrict-your-app-to-a-set-of-users) to **Yes**. In **Users and groups**, give people or groups one of the roles. People in a group inside a group do not get it.

**Why not groups?** You can write `groups` instead of `roles` as the claim, and the object IDs of the groups. But Microsoft [leaves them out](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference#groups-overage-claim) for people with more than 200. The dashboard does not guess then: these people cannot sign in.

### Okta

In the Okta Admin Console, under **Applications > Applications**:

1. **Create App Integration > OIDC > Web Application.** Keep **Authorization Code** and enter the redirect URI under **Sign-in redirect URIs**.
2. Under **Assignments**, choose who may use it.
3. Copy the **Client ID** and the **Client secret**. The address of the provider is that of your organization, such as `https://acme.okta.com`.
4. Open **Sign On**, and edit **OpenID Connect ID Token**. Set the [group claim](https://developer.okta.com/docs/guides/customize-tokens-groups-claim/main/) to **Filter**, with the name `groups` and a filter that fits only the groups you need, such as **Starts with** `Spec`. Okta refuses the sign-in of people with more than 100 fitting groups.

In the dashboard, write the names of the groups.

### Keycloak

In the admin console, in the realm of your company:

1. **Clients > Create client**, with **OpenID Connect**. Turn on **Client authentication** and keep **Standard flow**. Enter the redirect URI under **Valid redirect URIs**.
2. Copy the secret from **Credentials**. The client ID is the name that you chose. The address of the provider is `https://<Keycloak>/realms/<realm>`.
3. **Client scopes >** the one that ends with `-dedicated` **> Configure a new mapper > Group Membership.** Use `groups` as the token claim name, turn **Full group path** off and keep **Add to ID token** on.

In the dashboard, write the names of the groups. With the full path on, write the path, such as `/engineering/developers`.

Keycloak is also the way for an OpenLDAP directory.

### Google Workspace

In the [Google Cloud console](https://console.cloud.google.com/auth/clients), in a project of your organization:

1. Under **Audience**, choose **Internal**.
2. **Clients > Create client > Web application.** Enter the redirect URI under **Authorized redirect URIs**. Copy the client ID and the secret at once, because Google shows the secret only then.
3. In the dashboard, enter the domain of your company, such as `example.com`. Accounts of other domains, and private ones, do not get in.

**Google sends no groups.** After the first sign-in, a person waits in **Settings > People** until an admin chooses a role, and then signs in again.

**Google does not ask people to sign in again,** and [says when they last did](https://developers.google.com/identity/siwg/security-bundle) only to published and verified apps with **Session age claims** turned on. Its guide does not say whether internal apps can have that. Without that, people with this login cannot create access tokens, and admins with it cannot change other admins or the login. Use somebody with a password for that.

### Confirm that it is you

Some things need more than an open tab: an access token, everything that lets somebody in or concerns an admin, and every change of the company login. People with a password enter it. People with the company login click **Confirm with ...** and sign in there again. The dashboard checks that the provider really asked just now and that it is the same person. This counts for one change, for 5 minutes.

### When somebody leaves or changes groups

- **The provider does not tell the dashboard.** Groups are read at each sign-in. Somebody who left has no group any more, or cannot sign in, and is out after 12 hours at the latest. Nothing makes that longer.
- **Access tokens pause** 7 days after the last sign-in of their owner. They work again after the next one.
- **For at once,** remove the person under **Settings > People**. The company login does not let them in again until an admin chooses **Allow again**.
- **Another role for a group** counts at once, also for people who are signed in.

### Good to know

- **People are matched by the ID at the provider,** never by name or email address. Somebody with a password and a company login is two people here. Names from the company login start with `sso:` in the log.
- **One admin with a password always stays.** Admins with the company login do not count, so you get in when the provider is down.
- **Another provider** makes everybody a new person, because nobody can tell who is who. The old ones stay in the list and cannot sign in. Another client ID at the same provider changes nothing, unless the provider gives every program other IDs, as Keycloak can. Then everybody is a new person, also who was removed. If you go back to an earlier provider, people are who they were, and who was removed stays out, also if you choose another kind for it. Choose the same kind as then all the same, or everybody else is a new person.
- **Another public name:** nobody can use the company login until an admin has set it. Sign in with a dashboard password and open **Settings > Login > Company login**. Replace the old redirect URI at the provider with the new one, then test and save. The people stay the same. You can turn the login off there too, also when the provider does not answer.
- **Strangers can hold up this login:** after 100 tries in a minute, others have to wait. Passwords still work, and so do people who are signed in.
- **Turning it off** signs people out and pauses their tokens. Nobody is removed.
- **The client secret** is stored without encryption in `auth.db`, which only your user can read. The page never shows it again.
- **A certificate of your own company** at the provider: set `NODE_EXTRA_CA_CERTS` to its file when you start the dashboard. In Docker, mount the file and add the variable to the Compose file.
- **If it does not work,** the page says what to do, and the output of the dashboard says what exactly was wrong.

SAML is not supported.

## Connect your agents

With a login, every agent that uses `/mcp` needs an access token, also on the same computer. Traffic from a tunnel comes from your computer too, so the dashboard cannot make an exception.

1. Open **Connect** in the dashboard and choose your AI tool.
2. Give the token a name, confirm that it is you, and click **Create token**. The setup on the page now contains it.
3. Copy the setup into your AI tool and restart the tool.

[Setup per AI tool](CLIENTS.md#with-a-login) shows where each format has the token. **Settings > Access tokens** lists them and says when each was last used. Revoke one there if you lose it.

To confirm, enter your password. If you came in with the [company login](#company-login), you sign in there once more in a small window. So nobody can make a token with an open tab or a stolen session alone.

With a token, an agent can read specs, ask for a review and log its work. It cannot approve anything: a token opens only `/mcp`, and decisions need your sign-in.

**What a token opens:** it follows the role of its owner. The token of a [reviewer](#roles) works for projects in the list. That of an admin, or with one password, works for every folder that the dashboard can reach, not only the projects in the list. The first call in a folder creates `.spec-workflow` there and adds it as a project. That is how projects appear by themselves. If the dashboard is reachable through a tunnel, a stolen token can do this from anywhere. So give each agent its own token, keep it secret, and revoke it when you no longer need it.

A Claude Code plugin that starts its own server over stdio needs no token. One that connects to the dashboard over HTTP does.

## Cloudflare Tunnel

[cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) gives the dashboard a public HTTPS address without opening a port.

### Try it with a quick tunnel

A quick tunnel needs no account. It has a new name each time, and Cloudflare [promises no uptime](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/#limitations).

1. Start the dashboard with a password, and allow the names of quick tunnels:

   ```bash
   SPEC_WORKFLOW_ALLOWED_HOSTS=.trycloudflare.com npx -y @pimzino/spec-workflow-mcp@latest --dashboard --auth password
   ```

2. Open the link that it prints and set the password.
3. Start the tunnel in a second terminal:

   ```bash
   cloudflared tunnel --url http://localhost:5000
   ```

4. Open the `https://...trycloudflare.com` address that it prints, and sign in.

Anybody who has the address can see the sign-in page. Choose a long password, and press Ctrl+C in both terminals when you are done.

### With a name of your own

Create a tunnel with a [public hostname](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/) that leads to `http://localhost:5000`. Start the dashboard with that name:

```bash
SPEC_WORKFLOW_ALLOWED_HOSTS=specs.example.com npx -y @pimzino/spec-workflow-mcp@latest --dashboard --auth password
```

### With Cloudflare Access

If Cloudflare Access already asks people to sign in, the dashboard does not have to do it again:

```bash
SPEC_WORKFLOW_ALLOWED_HOSTS=specs.example.com npx -y @pimzino/spec-workflow-mcp@latest --dashboard --auth external
```

- Turn on [Protect with Access](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/configure-tunnels/origin-parameters/#access) for the tunnel. cloudflared then checks the login itself.
- The dashboard listens only on your computer in this mode, so nobody in your network can walk around the login. For a proxy on another computer, use `--auth password`.
- Agents that connect through the public name must get past Access as well.
- Quick tunnels do not work with `external`, because anybody can open them.

## Your own proxy

Leave the dashboard on `127.0.0.1` and tell it the public name:

```bash
SPEC_WORKFLOW_ALLOWED_HOSTS=dashboard.example.com npx -y @pimzino/spec-workflow-mcp@latest --dashboard --no-open --auth password
```

The proxy adds HTTPS. It must pass on WebSocket connections, or the page does not update by itself. An example for nginx:

```nginx
server {
    listen 443 ssl;
    server_name dashboard.example.com;

    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }
}
```

For a team, use `--auth accounts`. If the proxy has a login of its own, such as `auth_basic`, use `--auth external` instead. That login then also counts for `/mcp`.

`/mcp` works on projects of the computer that runs the dashboard, not on those of the visitor.

## In your network

```bash
SPEC_WORKFLOW_BIND_ADDRESS=0.0.0.0 npx -y @pimzino/spec-workflow-mcp@latest --dashboard --auth password
```

This opens the port, for example for a proxy on another computer.

You cannot sign in over plain `http://` from another device, because others in the network could read the password. So you need HTTPS here too, from a proxy or a tunnel. Agents cannot use `http://` with an address of your network either.

## Docker

The [Compose file](../containers/README.md) opens the port only on your computer, so it starts without a login as before. To turn on a login, write this to `containers/.env`, or `accounts` for a team:

```text
SPEC_WORKFLOW_AUTH=password
```

Run `docker compose up -d`. `docker compose logs` shows the link that sets the password or creates the first account. To get a new one:

```bash
docker compose exec spec-workflow-mcp node /app/dist/index.js --auth-link
```

With accounts, add the username at the end once there is somebody.

Always change the login in `.env`, not only for one command. Otherwise the next `docker compose up` brings back the old choice. If `.env` says `password` while there are accounts, the container does not start, so that nobody is removed by accident. To really go [back to one password](#from-a-password-to-accounts-and-back):

1. Run `docker compose down`.
2. Run `docker compose run --rm spec-workflow-mcp node /app/dist/index.js --dashboard --auth password`. When it says that people were removed, press Ctrl+C.
3. Write `SPEC_WORKFLOW_AUTH=password` to `containers/.env` and run `docker compose up -d`.

- **Change `DASHBOARD_HOST`, never the line `ports:`.** The dashboard cannot see who reaches the container. It trusts `DASHBOARD_HOST`.
- **Use Docker 28 or newer.** In [older versions](https://docs.docker.com/engine/network/port-publishing/), others in your network can reach ports that are only open on your computer.
- A plain `docker run` does not start until you choose, such as with `-e SPEC_WORKFLOW_AUTH=password`.
- To turn the login off, set `SPEC_WORKFLOW_AUTH=off`.

## A forgotten password

Run this on the computer with the dashboard, while it runs, and open the link:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --auth-link
```

With accounts, an admin can make a link under **Settings > People**. If no admin can sign in, run the command with a username:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --auth-link priya
```

Without the username, it lists them. A new password signs that person out everywhere else. The tokens stay.

If you use another `SPEC_WORKFLOW_HOME`, set it here as well.

## What a login protects, and what it does not

- **Without a login,** requests with the traces of a proxy or a tunnel are refused. Some forwarders leave no trace, such as `ssh -R` and nginx with only `proxy_pass`. The page then shows a warning, but that does not stop anybody. Turn on a login before you forward the port.
- **Wrong passwords:** after 5 for one person, each try has to wait, up to 5 minutes. The answer is the same for a username that does not exist. Somebody who guesses can hold up a new device in this way, but not one that you signed in with since you last changed the password. A link from `--auth-link` always works.
- **An agent with a terminal can still approve.** It runs as you, so it can edit the files, use your browser or ask for a link. A login stops only the easy way. To prevent it, run the agent as another user or in a container, without access to `.spec-workflow/approvals` and `~/.spec-workflow-mcp`. Browsers send the cookies of `localhost` to every port there, also to a page that an agent serves. So open the dashboard on its public `https://` name, or on `http://127.0.0.1:5000`, and pages of agents on `localhost`.
- **If somebody got hold of your session,** change your password, which ends it. With the company login, ask an admin to remove you and then allow you again. Nobody can make an access token, change an admin or change the company login with a session alone.
- **People and sessions,** and the client secret of the company login, are in `auth.db` in the [shared state](CONFIGURATION.md#shared-state). Only your user can read it. The dashboard does not start if that folder is in a Git repository or in a project of the list. While a login is on, such a folder cannot become a project, also not for an agent over stdio. A container cannot see all of that, so check it yourself there. Never commit or share this file.
- **If a file is damaged or missing,** the dashboard does not start instead of running without the login. Bring the file back, or set up the login again with the `--auth` that the message names. Nobody gets data in between. If `auth.db` is lost, all people and tokens are gone too.

## Update from an earlier version

- **Only on your own computer,** also with the Compose file as it is: nothing changes.
- **With a tunnel, a proxy, an address of your network or a plain `docker run`:** the dashboard does not start until you choose. Use `--auth external` if your proxy has a login, otherwise `--auth password`, or `--auth accounts` for a team.
- **`SPEC_WORKFLOW_ALLOW_EXTERNAL_ACCESS` is gone.** `--auth password` replaces it.
- **Agents over HTTP** need a token once you turn on a login.
