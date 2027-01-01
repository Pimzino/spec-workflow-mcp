# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

Spec Workflow est un serveur MCP qui fait écrire un plan à votre agent de programmation IA avant qu'il écrive du code. Vous relisez chaque partie du plan dans un tableau de bord sur votre ordinateur, et l'agent ne continue qu'après votre approbation.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow est gratuit et maintenu par une seule personne.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="Une personne sélectionne une phrase dans les exigences, la commente, envoie le commentaire à l'agent et approuve le document suivant" width="840">

## Comment ça marche

1. **Vous demandez une spécification.** Par exemple : « Crée une spécification pour réinitialiser le mot de passe par e-mail. »
2. **L'agent écrit trois documents, l'un après l'autre :** exigences, conception et tâches.
3. **Vous relisez chaque document dans le tableau de bord.** Approuvez-le, ou commentez-le et demandez des modifications. L'agent attend votre décision avant de continuer.
4. **L'agent réalise les tâches.** Le tableau de bord montre l'avancement et un journal de ce qui a été construit.

Tout est enregistré en Markdown dans le dossier `.spec-workflow` de votre projet.

## Le tableau de bord

La vue d'ensemble montre ce qui vous attend et où en est chaque spécification :

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="Vue d'ensemble avec les relectures en attente, l'avancement de chaque spécification et l'activité récente" width="840">
</picture>

La liste des tâches suit l'agent pendant qu'il travaille :

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="Trois tâches d'une spécification passent à l'état terminé l'une après l'autre, puis les journaux montrent ce qui a été construit" width="840">

La recherche trouve toutes les spécifications, tous les documents, toutes les tâches et toutes les relectures avec Ctrl+K :

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="Une personne ouvre la recherche avec Ctrl+K, tape quelques lettres et ouvre un document, puis une tâche" width="840">

## Installation

Il vous faut [Node.js](https://nodejs.org) 26 ou plus récent et un outil d'IA compatible avec MCP, comme Claude Code, Codex ou Cursor.

### 1. Démarrez le tableau de bord

Exécutez ceci dans un terminal et laissez-le ouvert :

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

Il ouvre http://localhost:5000 dans votre navigateur. Un seul tableau de bord montre tous vos projets. Il est aussi le serveur MCP de tous ces projets.

Pour le démarrer à chaque ouverture de session, sans terminal, exécutez plutôt ceci. [Démarrage à l'ouverture de session](docs/CONFIGURATION.md#start-at-login) explique comment le désactiver :

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

Si vous utilisez VS Code, vous pouvez aussi relire dans l'[extension Spec Workflow](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp).

### 2. Ajoutez le serveur à votre outil d'IA

La plupart des outils acceptent cette configuration. Vous l'ajoutez une seule fois, pour tous vos projets.

```json
{
  "mcpServers": {
    "spec-workflow": {
      "type": "http",
      "url": "http://localhost:5000/mcp"
    }
  }
}
```

**Connecter**, dans le tableau de bord, montre la configuration de chaque outil d'IA avec votre adresse, prête à copier.

[Configuration par outil d'IA](docs/CLIENTS.md) indique où la placer et quels outils demandent un autre format. Redémarrez ensuite l'outil d'IA. Le guide présente aussi l'autre méthode, où l'outil d'IA démarre un serveur par projet via stdio.

### 3. Demandez votre première spécification

Écrivez ceci à votre agent :

```text
Crée une spécification pour réinitialiser le mot de passe par e-mail
```

Quand les exigences sont prêtes, elles apparaissent dans le tableau de bord. Le [guide d'utilisation](docs/USER-GUIDE.md) vous mène de là jusqu'aux tâches terminées.

## Guides

Les guides détaillés sont disponibles uniquement en anglais.

- [Guide d'utilisation](docs/USER-GUIDE.md) : de la première spécification aux tâches terminées
- [Configuration par outil d'IA](docs/CLIENTS.md)
- [Connexion](docs/LOGIN.md) : un mot de passe, des comptes pour une équipe, l'authentification unique, Active Directory, l'accès depuis d'autres appareils, Cloudflare Tunnel
- [Configuration](docs/CONFIGURATION.md) : options, variables d'environnement, fichiers enregistrés
- [Référence des outils](docs/TOOLS-REFERENCE.md) : les outils et les prompts MCP
- [Dépannage](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [Développement](docs/DEVELOPMENT.md)
- [Journal des modifications](CHANGELOG.md)

## Contribuer

Ouvrez une issue et mettez-vous d'accord sur la modification avant d'écrire du code. Les pull requests sans issue convenue sont fermées. Lisez d'abord [CONTRIBUTING.md](CONTRIBUTING.md).

## Sécurité

Le tableau de bord n'écoute que sur votre propre ordinateur et n'a pas de connexion par mot de passe au départ. Avant de l'ouvrir sur d'autres appareils, [activez-en une](docs/LOGIN.md). Pour signaler un problème de sécurité, suivez [SECURITY.md](SECURITY.md).

## Licence

[GPL-3.0](LICENSE)

## Historique des étoiles

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
