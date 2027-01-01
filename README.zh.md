# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

Spec Workflow 是一个 MCP 服务器，它让您的 AI 编程代理先写计划，再写代码。您在自己电脑上的仪表板中审阅计划的每个部分，只有在您批准后，代理才会继续。

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow 是免费的，由一个人维护。

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="用户在需求文档中选中一句话，添加评论，将评论发送给代理，然后批准下一份文档" width="840">

## 工作原理

1. **您提出要一份规范。** 例如："为通过电子邮件重置密码创建一份规范。"
2. **代理依次编写三份文档：** 需求、设计和任务。
3. **您在仪表板中审阅每份文档。** 您可以批准，也可以添加评论并要求修改。代理会等待您的决定，然后再继续。
4. **代理逐个完成任务。** 仪表板会显示进度，以及已完成工作的日志。

所有内容都以 Markdown 格式保存在项目的 `.spec-workflow` 文件夹中。

## 仪表板

概览页面显示等待您处理的内容，以及每份规范的进度：

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="概览页面，显示等待审阅的文档、每份规范的进度和最近的活动" width="840">
</picture>

代理工作时，任务列表会实时更新：

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="一份规范的三个任务依次完成，随后日志显示已完成的工作" width="840">

按 Ctrl+K 可以搜索所有规范、文档、任务和审阅：

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="用户按 Ctrl+K 打开搜索，输入几个字母，打开一份文档，然后打开一个任务" width="840">

## 安装

您需要 [Node.js](https://nodejs.org) 26 或更高版本，以及支持 MCP 的 AI 工具，例如 Claude Code、Codex 或 Cursor。

### 1. 启动仪表板

在终端中运行以下命令，并保持终端打开：

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

它会在浏览器中打开 http://localhost:5000 。一个仪表板即可显示您的所有项目。仪表板同时也是所有项目的 MCP 服务器。

若要在每次登录时自动启动，而不需要终端，请改为运行以下命令。关闭方法见[登录时启动](docs/CONFIGURATION.md#start-at-login)：

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

如果您使用 VS Code，也可以在 [Spec Workflow 扩展](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)中审阅。

### 2. 将服务器添加到 AI 工具

大多数工具都接受此配置。只需添加一次，即可用于所有项目。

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

仪表板中的**连接**页面会用您的地址显示每个 AI 工具的设置，可直接复制。

[各 AI 工具的设置](docs/CLIENTS.md)说明了配置的位置，以及哪些工具需要其他格式。完成后请重新启动 AI 工具。该指南还介绍了另一种方式：由 AI 工具通过 stdio 为每个项目启动服务器。

### 3. 创建第一份规范

将以下内容发给您的代理：

```text
为通过电子邮件重置密码创建一份规范
```

需求文档完成后会显示在仪表板中。[用户指南](docs/USER-GUIDE.md)会带您从这一步走到完成所有任务。

## 指南

详细指南仅提供英文版。

- [用户指南](docs/USER-GUIDE.md)：从第一份规范到完成任务
- [各 AI 工具的设置](docs/CLIENTS.md)
- [登录](docs/LOGIN.md)：密码、团队账户、单点登录、Active Directory、从其他设备访问、Cloudflare Tunnel
- [配置](docs/CONFIGURATION.md)：选项、环境变量、文件存储位置
- [工具参考](docs/TOOLS-REFERENCE.md)：MCP 工具和提示词
- [故障排除](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [开发](docs/DEVELOPMENT.md)
- [更新日志](CHANGELOG.md)

## 参与贡献

在编写代码之前，请先创建 issue 并就改动达成一致。没有事先商定 issue 的拉取请求会被关闭。请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 安全

仪表板只能在您自己的电脑上访问，最初没有登录。在其他设备上打开之前，请先[开启登录](docs/LOGIN.md)。如需报告安全问题，请按照 [SECURITY.md](SECURITY.md) 操作。

## 许可证

[GPL-3.0](LICENSE)

## Star 历史

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
