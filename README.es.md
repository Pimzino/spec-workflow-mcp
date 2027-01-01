# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

Spec Workflow es un servidor MCP que hace que tu agente de programación con IA escriba un plan antes de escribir código. Revisas cada parte del plan en un panel en tu ordenador, y el agente solo continúa cuando la apruebas.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow es gratuito y lo mantiene una sola persona.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="Una persona selecciona una frase en los requisitos, la comenta, envía el comentario al agente y aprueba el siguiente documento" width="840">

## Cómo funciona

1. **Pides una especificación.** Por ejemplo: «Crea una especificación para restablecer la contraseña por correo electrónico».
2. **El agente escribe tres documentos, uno tras otro:** requisitos, diseño y tareas.
3. **Revisas cada documento en el panel.** Apruébalo, o coméntalo y pide cambios. El agente espera tu decisión antes de continuar.
4. **El agente realiza las tareas.** El panel muestra el progreso y un registro de lo que se ha construido.

Todo se guarda como Markdown en la carpeta `.spec-workflow` de tu proyecto.

## El panel

La vista general muestra lo que te espera y el avance de cada especificación:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="Página de vista general con revisiones pendientes, el progreso de cada especificación y la actividad reciente" width="840">
</picture>

La lista de tareas sigue al agente mientras trabaja:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="Tres tareas de una especificación pasan a terminadas una tras otra y después los registros muestran lo construido" width="840">

La búsqueda encuentra cualquier especificación, documento, tarea y revisión con Ctrl+K:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="Una persona abre la búsqueda con Ctrl+K, escribe unas letras y abre un documento y después una tarea" width="840">

## Instalación

Necesitas [Node.js](https://nodejs.org) 26 o posterior y una herramienta de IA compatible con MCP, como Claude Code, Codex o Cursor.

### 1. Inicia el panel

Ejecuta esto en una terminal y déjala abierta:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

Abre http://localhost:5000 en tu navegador. Un solo panel muestra todos tus proyectos. El panel es también el servidor MCP de todos ellos.

Para iniciarlo cada vez que abras sesión, sin terminal, ejecuta esto en su lugar. [Iniciar al abrir sesión](docs/CONFIGURATION.md#start-at-login) explica cómo desactivarlo:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

Si usas VS Code, también puedes revisar en la [extensión Spec Workflow](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp).

### 2. Añade el servidor a tu herramienta de IA

La mayoría de las herramientas aceptan esta configuración. Se añade una sola vez, para todos tus proyectos.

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

**Conectar**, en el panel, muestra la configuración de cada herramienta de IA con tu dirección, lista para copiar.

[Configuración por herramienta de IA](docs/CLIENTS.md) explica dónde va y qué herramientas necesitan otro formato. Después, reinicia la herramienta de IA. La guía también muestra la alternativa, en la que la herramienta de IA inicia un servidor para cada proyecto por stdio.

### 3. Pide tu primera especificación

Escribe esto a tu agente:

```text
Crea una especificación para restablecer la contraseña por correo electrónico
```

Cuando los requisitos están listos, aparecen en el panel. La [guía de usuario](docs/USER-GUIDE.md) te lleva desde ahí hasta las tareas terminadas.

## Guías

Las guías detalladas solo están disponibles en inglés.

- [Guía de usuario](docs/USER-GUIDE.md): de la primera especificación a las tareas terminadas
- [Configuración por herramienta de IA](docs/CLIENTS.md)
- [Inicio de sesión](docs/LOGIN.md): una contraseña, cuentas para un equipo, inicio de sesión único, Active Directory, acceso desde otros dispositivos, Cloudflare Tunnel
- [Configuración](docs/CONFIGURATION.md): opciones, variables de entorno, archivos guardados
- [Referencia de herramientas](docs/TOOLS-REFERENCE.md): las herramientas y los prompts MCP
- [Solución de problemas](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [Desarrollo](docs/DEVELOPMENT.md)
- [Registro de cambios](CHANGELOG.md)

## Contribuir

Abre un issue y acuerda el cambio antes de escribir código. Los pull requests sin un issue acordado se cierran. Lee primero [CONTRIBUTING.md](CONTRIBUTING.md).

## Seguridad

El panel solo escucha en tu propio ordenador y al principio no tiene inicio de sesión. Antes de abrirlo en otros dispositivos, [activa uno](docs/LOGIN.md). Para informar de un problema de seguridad, sigue [SECURITY.md](SECURITY.md).

## Licencia

[GPL-3.0](LICENSE)

## Historial de estrellas

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
