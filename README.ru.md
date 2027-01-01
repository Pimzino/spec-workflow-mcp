# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

Spec Workflow — это MCP-сервер, с которым ваш ИИ-агент сначала пишет план, а потом код. Вы проверяете каждую часть плана на панели управления на своём компьютере, и агент продолжает работу только после вашего одобрения.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow бесплатен, его поддерживает один человек.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="Пользователь выделяет фразу в требованиях, комментирует её, отправляет комментарий агенту и одобряет следующий документ" width="840">

## Как это работает

1. **Вы просите создать спецификацию.** Например: «Создай спецификацию для сброса пароля по электронной почте».
2. **Агент пишет три документа, один за другим:** требования, дизайн и задачи.
3. **Вы проверяете каждый документ на панели.** Одобрите его или оставьте комментарии и запросите изменения. Агент ждёт вашего решения, прежде чем продолжить.
4. **Агент выполняет задачи.** Панель показывает ход работы и журнал того, что сделано.

Всё хранится в формате Markdown в папке `.spec-workflow` вашего проекта.

## Панель управления

Обзор показывает, что ждёт вас и насколько продвинулась каждая спецификация:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="Страница обзора: ожидающие проверки, прогресс каждой спецификации и последние события" width="840">
</picture>

Список задач обновляется, пока агент работает:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="Три задачи спецификации завершаются одна за другой, затем журнал показывает, что сделано" width="840">

Поиск по Ctrl+K находит любую спецификацию, документ, задачу и проверку:

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="Пользователь открывает поиск по Ctrl+K, вводит несколько букв и открывает документ, а затем задачу" width="840">

## Установка

Вам нужны [Node.js](https://nodejs.org) 26 или новее и ИИ-инструмент с поддержкой MCP, например Claude Code, Codex или Cursor.

### 1. Запустите панель

Выполните эту команду в терминале и не закрывайте его:

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

Команда откроет http://localhost:5000 в браузере. Одна панель показывает все ваши проекты. Она же служит MCP-сервером для всех проектов.

Чтобы панель запускалась при каждом входе в систему без терминала, выполните вместо этого следующее. Как это выключить, описано в разделе [Запуск при входе в систему](docs/CONFIGURATION.md#start-at-login):

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

Если вы работаете в VS Code, проверять документы можно и в [расширении Spec Workflow](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp).

### 2. Добавьте сервер в свой ИИ-инструмент

Большинство инструментов принимают эту конфигурацию. Её нужно добавить один раз для всех проектов.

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

Страница **Подключение** в панели показывает настройку каждого ИИ-инструмента с вашим адресом, её можно сразу скопировать.

В руководстве [Настройка ИИ-инструментов](docs/CLIENTS.md) описано, куда её добавить и каким инструментам нужен другой формат. После этого перезапустите ИИ-инструмент. Там же описан другой способ, при котором ИИ-инструмент сам запускает сервер для каждого проекта через stdio.

### 3. Попросите создать первую спецификацию

Напишите своему агенту:

```text
Создай спецификацию для сброса пароля по электронной почте
```

Когда требования готовы, они появляются на панели. [Руководство пользователя](docs/USER-GUIDE.md) проведёт вас от этого шага до выполненных задач.

## Руководства

Подробные руководства доступны только на английском языке.

- [Руководство пользователя](docs/USER-GUIDE.md): от первой спецификации до выполненных задач
- [Настройка ИИ-инструментов](docs/CLIENTS.md)
- [Вход](docs/LOGIN.md): пароль, учётные записи для команды, единый вход, Active Directory, доступ с других устройств, Cloudflare Tunnel
- [Конфигурация](docs/CONFIGURATION.md): параметры, переменные окружения, хранение файлов
- [Справочник по инструментам](docs/TOOLS-REFERENCE.md): инструменты и промпты MCP
- [Решение проблем](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [Разработка](docs/DEVELOPMENT.md)
- [История изменений](CHANGELOG.md)

## Участие в проекте

Создайте issue и согласуйте изменение, прежде чем писать код. Pull request без согласованного issue закрывается. Сначала прочитайте [CONTRIBUTING.md](CONTRIBUTING.md).

## Безопасность

Панель доступна только на вашем компьютере, и сначала на ней нет входа по паролю. Прежде чем открывать её на других устройствах, [включите вход](docs/LOGIN.md). Чтобы сообщить о проблеме безопасности, следуйте [SECURITY.md](SECURITY.md).

## Лицензия

[GPL-3.0](LICENSE)

## История звёзд

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
