# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

O Spec Workflow é um servidor MCP que faz o seu agente de programação com IA escrever um plano antes de escrever código. Você revisa cada parte do plano em um painel no seu computador, e o agente só continua depois da sua aprovação.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

O Spec Workflow é gratuito e mantido por uma única pessoa.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="Uma pessoa seleciona uma frase nos requisitos, comenta, envia o comentário ao agente e aprova o próximo documento" width="840">

## Como funciona

1. **Você pede uma especificação.** Por exemplo: "Crie uma especificação para redefinir a senha por e-mail."
2. **O agente escreve três documentos, um após o outro:** requisitos, design e tarefas.
3. **Você revisa cada documento no painel.** Aprove, ou comente e peça alterações. O agente espera a sua decisão antes de continuar.
4. **O agente executa as tarefas.** O painel mostra o progresso e um registro do que foi construído.

Tudo é salvo como Markdown na pasta `.spec-workflow` do seu projeto.

## O painel

A visão geral mostra o que espera por você e o andamento de cada especificação:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="Página de visão geral com as revisões pendentes, o progresso de cada especificação e a atividade recente" width="840">
</picture>

A lista de tarefas acompanha o agente enquanto ele trabalha:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="Três tarefas de uma especificação são concluídas uma após a outra e depois os registros mostram o que foi construído" width="840">

A busca encontra qualquer especificação, documento, tarefa e revisão com Ctrl+K:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="Uma pessoa abre a busca com Ctrl+K, digita algumas letras e abre um documento e depois uma tarefa" width="840">

## Instalação

Você precisa do [Node.js](https://nodejs.org) 26 ou mais recente e de uma ferramenta de IA compatível com MCP, como Claude Code, Codex ou Cursor.

### 1. Inicie o painel

Execute isto em um terminal e deixe-o aberto:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

Ele abre http://localhost:5000 no seu navegador. Um único painel mostra todos os seus projetos. O painel também é o servidor MCP de todos eles.

Para iniciá-lo sempre que você entrar no computador, sem terminal, execute isto em vez disso. [Iniciar ao entrar](docs/CONFIGURATION.md#start-at-login) explica como desativar:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

Se você usa o VS Code, também pode revisar na [extensão Spec Workflow](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp).

### 2. Adicione o servidor à sua ferramenta de IA

A maioria das ferramentas aceita esta configuração. Você a adiciona uma única vez, para todos os seus projetos.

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

**Conectar**, no painel, mostra a configuração de cada ferramenta de IA com o seu endereço, pronta para copiar.

[Configuração por ferramenta de IA](docs/CLIENTS.md) explica onde colocá-la e quais ferramentas precisam de outro formato. Depois, reinicie a ferramenta de IA. O guia também mostra a alternativa, em que a ferramenta de IA inicia um servidor para cada projeto por stdio.

### 3. Peça a sua primeira especificação

Escreva isto para o seu agente:

```text
Crie uma especificação para redefinir a senha por e-mail
```

Quando os requisitos ficam prontos, eles aparecem no painel. O [guia do usuário](docs/USER-GUIDE.md) leva você daí até as tarefas concluídas.

## Guias

Os guias detalhados estão disponíveis apenas em inglês.

- [Guia do usuário](docs/USER-GUIDE.md): da primeira especificação às tarefas concluídas
- [Configuração por ferramenta de IA](docs/CLIENTS.md)
- [Login](docs/LOGIN.md): uma senha, contas para uma equipe, login único, Active Directory, acesso de outros dispositivos, Cloudflare Tunnel
- [Configuração](docs/CONFIGURATION.md): opções, variáveis de ambiente, arquivos salvos
- [Referência das ferramentas](docs/TOOLS-REFERENCE.md): as ferramentas e os prompts MCP
- [Solução de problemas](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [Desenvolvimento](docs/DEVELOPMENT.md)
- [Registro de alterações](CHANGELOG.md)

## Como contribuir

Abra uma issue e combine a alteração antes de escrever código. Pull requests sem uma issue combinada são fechados. Leia primeiro [CONTRIBUTING.md](CONTRIBUTING.md).

## Segurança

O painel só pode ser acessado no seu próprio computador e, no início, não tem login. Antes de abri-lo em outros dispositivos, [ative um](docs/LOGIN.md). Para relatar um problema de segurança, siga [SECURITY.md](SECURITY.md).

## Licença

[GPL-3.0](LICENSE)

## Histórico de estrelas

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
