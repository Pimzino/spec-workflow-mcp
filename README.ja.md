# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

Spec Workflow は、AI コーディングエージェントがコードを書く前に計画を書くようにする MCP サーバーです。計画の各部分は、自分のコンピューター上のダッシュボードでレビューします。エージェントは、あなたが承認するまで先に進みません。

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow は無料で、1 人で保守されています。

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="要件文書の一文を選択してコメントを付け、エージェントに送信し、次の文書を承認する様子" width="840">

## 仕組み

1. **仕様書を頼みます。** 例：「メールによるパスワード再設定の仕様書を作成して」
2. **エージェントが 3 つの文書を順番に書きます。** 要件、設計、タスクです。
3. **ダッシュボードで各文書をレビューします。** 承認するか、コメントを付けて変更を依頼します。エージェントは、あなたの判断を待ってから先に進みます。
4. **エージェントがタスクを進めます。** ダッシュボードには、進み具合と作成内容のログが表示されます。

すべてのデータは、プロジェクトの `.spec-workflow` フォルダーに Markdown で保存されます。

## ダッシュボード

概要ページでは、あなたの対応を待っているものと、各仕様書の進み具合がわかります。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="レビュー待ちの文書、各仕様書の進み具合、最近のアクティビティを表示する概要ページ" width="840">
</picture>

タスク一覧は、エージェントの作業に合わせて更新されます。

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="仕様書の 3 つのタスクが順番に完了し、作成内容のログが表示される様子" width="840">

Ctrl+K の検索で、すべての仕様書、文書、タスク、レビューが見つかります。

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="Ctrl+K で検索を開き、数文字入力して文書を開き、続けてタスクを開く様子" width="840">

## インストール

[Node.js](https://nodejs.org) 26 以降と、MCP に対応した AI ツール（Claude Code、Codex、Cursor など）が必要です。

### 1. ダッシュボードを起動する

ターミナルで次のコマンドを実行し、開いたままにします。

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

ブラウザーで http://localhost:5000 が開きます。1 つのダッシュボードに、すべてのプロジェクトが表示されます。ダッシュボードは、すべてのプロジェクトの MCP サーバーも兼ねています。

ログインのたびにターミナルなしで起動するには、代わりに次を実行します。オフにする方法は[ログイン時に起動](docs/CONFIGURATION.md#start-at-login)にあります。

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

VS Code を使っている場合は、代わりに [Spec Workflow 拡張機能](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)でレビューできます。

### 2. AI ツールにサーバーを追加する

ほとんどのツールで次の設定が使えます。追加するのは一度だけで、すべてのプロジェクトに使えます。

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

ダッシュボードの**接続**には、AI ツールごとの設定があなたのアドレスで表示され、そのままコピーできます。

設定の場所と、別の形式が必要なツールは、[AI ツール別の設定](docs/CLIENTS.md)で説明しています。設定したら、AI ツールを再起動してください。AI ツールがプロジェクトごとに stdio でサーバーを起動する、別の方法も載せています。

### 3. 最初の仕様書を頼む

エージェントに次のように書きます。

```text
メールによるパスワード再設定の仕様書を作成して
```

要件ができると、ダッシュボードに表示されます。そこからタスクの完了までは、[ユーザーガイド](docs/USER-GUIDE.md)で説明しています。

## ガイド

詳しいガイドは英語のみです。

- [ユーザーガイド](docs/USER-GUIDE.md)：最初の仕様書からタスクの完了まで
- [AI ツール別の設定](docs/CLIENTS.md)
- [ログイン](docs/LOGIN.md)：パスワード、チーム用のアカウント、シングルサインオン、Active Directory、他の端末からのアクセス、Cloudflare Tunnel
- [設定](docs/CONFIGURATION.md)：オプション、環境変数、保存されるファイル
- [ツールリファレンス](docs/TOOLS-REFERENCE.md)：MCP のツールとプロンプト
- [トラブルシューティング](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [開発](docs/DEVELOPMENT.md)
- [変更履歴](CHANGELOG.md)

## 貢献

コードを書く前に issue を作成し、変更内容について合意してください。合意した issue のないプルリクエストは閉じられます。まず [CONTRIBUTING.md](CONTRIBUTING.md) をお読みください。

## セキュリティ

ダッシュボードには自分のコンピューターからのみアクセスでき、最初はログインがありません。他の端末で開く前に、[ログインを有効にしてください](docs/LOGIN.md)。セキュリティの問題を報告するときは、[SECURITY.md](SECURITY.md) に従ってください。

## ライセンス

[GPL-3.0](LICENSE)

## スター履歴

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
