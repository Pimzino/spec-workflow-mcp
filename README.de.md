# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

Spec Workflow ist ein MCP-Server, der deinen KI-Coding-Agenten einen Plan schreiben lässt, bevor er Code schreibt. Du prüfst jeden Teil des Plans in einem Dashboard auf deinem Computer. Der Agent macht erst weiter, wenn du zustimmst.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow ist kostenlos und wird von einer Person gepflegt.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="Jemand markiert einen Satz in den Anforderungen, kommentiert ihn, sendet den Kommentar an den Agenten und gibt das nächste Dokument frei" width="840">

## So funktioniert es

1. **Du bittest um eine Spec.** Zum Beispiel: „Erstelle eine Spec für das Zurücksetzen des Passworts per E-Mail.“
2. **Der Agent schreibt nacheinander drei Dokumente:** Anforderungen, Design und Aufgaben.
3. **Du prüfst jedes Dokument im Dashboard.** Gib es frei, oder kommentiere es und bitte um Änderungen. Der Agent wartet auf deine Entscheidung, bevor er weitermacht.
4. **Der Agent arbeitet die Aufgaben ab.** Das Dashboard zeigt den Fortschritt und ein Protokoll dessen, was gebaut wurde.

Alles wird als Markdown im Ordner `.spec-workflow` deines Projekts gespeichert.

## Das Dashboard

Die Übersicht zeigt, was auf dich wartet und wie weit jede Spec ist:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="Übersichtsseite mit wartenden Reviews, dem Fortschritt jeder Spec und den letzten Aktivitäten" width="840">
</picture>

Die Aufgabenliste folgt dem Agenten, während er arbeitet:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="Drei Aufgaben einer Spec werden nacheinander erledigt, danach zeigen die Protokolle, was gebaut wurde" width="840">

Die Suche findet mit Strg+K jede Spec, jedes Dokument, jede Aufgabe und jedes Review:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="Jemand öffnet die Suche mit Strg+K, tippt ein paar Buchstaben und öffnet ein Dokument, dann eine Aufgabe" width="840">

## Installation

Du brauchst [Node.js](https://nodejs.org) 26 oder neuer und ein KI-Tool, das MCP unterstützt, zum Beispiel Claude Code, Codex oder Cursor.

### 1. Das Dashboard starten

Führe das in einem Terminal aus und lass es geöffnet:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

Es öffnet http://localhost:5000 in deinem Browser. Ein Dashboard zeigt alle deine Projekte. Das Dashboard ist zugleich der MCP-Server für alle.

Damit es bei jeder Anmeldung ohne Terminal startet, führe stattdessen das aus. [Start beim Anmelden](docs/CONFIGURATION.md#start-at-login) beschreibt, wie du es ausschaltest:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

Wenn du VS Code nutzt, kannst du stattdessen in der [Spec-Workflow-Erweiterung](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp) prüfen.

### 2. Den Server in deinem KI-Tool eintragen

Die meisten Tools akzeptieren diese Konfiguration. Du trägst sie nur einmal ein, für alle deine Projekte.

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

**Verbinden** im Dashboard zeigt die Einrichtung jedes KI-Tools mit deiner Adresse, fertig zum Kopieren.

[Einrichtung je KI-Tool](docs/CLIENTS.md) beschreibt, wo sie hingehört und welche Tools ein anderes Format brauchen. Starte das KI-Tool danach neu. Dort steht auch die Alternative, bei der dein KI-Tool für jedes Projekt einen eigenen Server über stdio startet.

### 3. Deine erste Spec anfordern

Schreibe das deinem Agenten:

```text
Erstelle eine Spec für das Zurücksetzen des Passworts per E-Mail
```

Sobald die Anforderungen fertig sind, erscheinen sie im Dashboard. Die [Benutzeranleitung](docs/USER-GUIDE.md) führt dich von dort bis zu den fertigen Aufgaben.

## Anleitungen

Die ausführlichen Anleitungen gibt es nur auf Englisch.

- [Benutzeranleitung](docs/USER-GUIDE.md): von der ersten Spec bis zu fertigen Aufgaben
- [Einrichtung je KI-Tool](docs/CLIENTS.md)
- [Anmeldung](docs/LOGIN.md): ein Passwort, Konten für ein Team, Single Sign-on, Active Directory, Zugriff von anderen Geräten, Cloudflare Tunnel
- [Konfiguration](docs/CONFIGURATION.md): Optionen, Umgebungsvariablen, gespeicherte Dateien
- [Tool-Referenz](docs/TOOLS-REFERENCE.md): die MCP-Tools und Prompts
- [Fehlerbehebung](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [Entwicklung](docs/DEVELOPMENT.md)
- [Änderungsprotokoll](CHANGELOG.md)

## Mitwirken

Eröffne ein Issue und stimme die Änderung ab, bevor du Code schreibst. Pull Requests ohne abgestimmtes Issue werden geschlossen. Lies zuerst [CONTRIBUTING.md](CONTRIBUTING.md).

## Sicherheit

Das Dashboard ist nur auf deinem eigenen Computer erreichbar und hat anfangs keine Anmeldung. Bevor du es auf anderen Geräten öffnest, [schalte eine ein](docs/LOGIN.md). Um ein Sicherheitsproblem zu melden, folge [SECURITY.md](SECURITY.md).

## Lizenz

[GPL-3.0](LICENSE)

## Star-Verlauf

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
