# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

Spec Workflow è un server MCP che fa scrivere un piano al tuo agente di programmazione IA prima che scriva il codice. Tu controlli ogni parte del piano in una dashboard sul tuo computer, e l'agente continua solo dopo la tua approvazione.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow è gratuito ed è curato da una sola persona.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="Una persona seleziona una frase nei requisiti, la commenta, invia il commento all'agente e approva il documento successivo" width="840">

## Come funziona

1. **Chiedi una specifica.** Per esempio: "Crea una specifica per reimpostare la password via e-mail."
2. **L'agente scrive tre documenti, uno dopo l'altro:** requisiti, design e attività.
3. **Controlli ogni documento nella dashboard.** Approvalo, oppure commentalo e chiedi modifiche. L'agente aspetta la tua decisione prima di continuare.
4. **L'agente svolge le attività.** La dashboard mostra i progressi e un registro di ciò che è stato realizzato.

Tutto viene salvato come Markdown nella cartella `.spec-workflow` del tuo progetto.

## La dashboard

La panoramica mostra che cosa ti aspetta e a che punto è ogni specifica:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="Pagina di panoramica con le revisioni in attesa, i progressi di ogni specifica e l'attività recente" width="840">
</picture>

L'elenco delle attività segue l'agente mentre lavora:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="Tre attività di una specifica vengono completate una dopo l'altra, poi i registri mostrano ciò che è stato realizzato" width="840">

La ricerca trova ogni specifica, documento, attività e revisione con Ctrl+K:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="Una persona apre la ricerca con Ctrl+K, digita alcune lettere e apre un documento, poi un'attività" width="840">

## Installazione

Ti servono [Node.js](https://nodejs.org) 26 o successivo e uno strumento IA che supporta MCP, come Claude Code, Codex o Cursor.

### 1. Avvia la dashboard

Esegui questo comando in un terminale e lascialo aperto:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

Apre http://localhost:5000 nel tuo browser. Una sola dashboard mostra tutti i tuoi progetti. La dashboard è anche il server MCP per tutti.

Per avviarla a ogni accesso, senza terminale, esegui invece questo. [Avvio all'accesso](docs/CONFIGURATION.md#start-at-login) spiega come disattivarlo:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

Se usi VS Code, puoi fare le revisioni anche nell'[estensione Spec Workflow](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp).

### 2. Aggiungi il server al tuo strumento IA

La maggior parte degli strumenti accetta questa configurazione. La aggiungi una sola volta, per tutti i tuoi progetti.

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

**Connetti**, nella dashboard, mostra la configurazione di ogni strumento IA con il tuo indirizzo, pronta da copiare.

[Configurazione per strumento IA](docs/CLIENTS.md) spiega dove inserirla e quali strumenti richiedono un altro formato. Poi riavvia lo strumento IA. La guida mostra anche l'alternativa, in cui lo strumento IA avvia un server per ogni progetto tramite stdio.

### 3. Chiedi la tua prima specifica

Scrivi questo al tuo agente:

```text
Crea una specifica per reimpostare la password via e-mail
```

Quando i requisiti sono pronti, compaiono nella dashboard. La [guida utente](docs/USER-GUIDE.md) ti accompagna da lì fino alle attività completate.

## Guide

Le guide dettagliate sono disponibili solo in inglese.

- [Guida utente](docs/USER-GUIDE.md): dalla prima specifica alle attività completate
- [Configurazione per strumento IA](docs/CLIENTS.md)
- [Login](docs/LOGIN.md): una password, account per un team, single sign-on, Active Directory, accesso da altri dispositivi, Cloudflare Tunnel
- [Configurazione](docs/CONFIGURATION.md): opzioni, variabili d'ambiente, file salvati
- [Riferimento degli strumenti](docs/TOOLS-REFERENCE.md): gli strumenti e i prompt MCP
- [Risoluzione dei problemi](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [Sviluppo](docs/DEVELOPMENT.md)
- [Registro delle modifiche](CHANGELOG.md)

## Contribuire

Apri una issue e concorda la modifica prima di scrivere codice. Le pull request senza una issue concordata vengono chiuse. Leggi prima [CONTRIBUTING.md](CONTRIBUTING.md).

## Sicurezza

La dashboard è raggiungibile solo dal tuo computer e all'inizio non ha un login. Prima di aprirla su altri dispositivi, [attivane uno](docs/LOGIN.md). Per segnalare un problema di sicurezza, segui [SECURITY.md](SECURITY.md).

## Licenza

[GPL-3.0](LICENSE)

## Cronologia delle stelle

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
