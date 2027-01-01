# Spec Workflow MCP

[![npm version](https://img.shields.io/npm/v/@pimzino/spec-workflow-mcp?label=npm&color=blue)](https://www.npmjs.com/package/@pimzino/spec-workflow-mcp)
[![VS Code Marketplace version](https://vsmarketplacebadges.dev/version-short/Pimzino.spec-workflow-mcp.svg?label=VS%20Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)
[![Open VSX version](https://img.shields.io/open-vsx/v/Pimzino/spec-workflow-mcp?label=Open%20VSX&color=blue)](https://open-vsx.org/extension/Pimzino/spec-workflow-mcp)
[![Tests on the main branch](https://img.shields.io/github/actions/workflow/status/Pimzino/spec-workflow-mcp/ci.yml?branch=main&event=push&label=tests)](https://github.com/Pimzino/spec-workflow-mcp/actions/workflows/ci.yml?query=branch%3Amain)
[![Licence](https://img.shields.io/github/license/Pimzino/spec-workflow-mcp?label=licence&color=blue)](LICENSE)

Spec Workflow는 AI 코딩 에이전트가 코드를 쓰기 전에 계획을 먼저 쓰게 하는 MCP 서버입니다. 계획의 각 부분은 내 컴퓨터의 대시보드에서 검토하며, 에이전트는 승인을 받은 후에만 계속 진행합니다.

[English](README.md) | [日本語](README.ja.md) | [中文](README.zh.md) | [Español](README.es.md) | [Português](README.pt.md) | [Deutsch](README.de.md) | [Français](README.fr.md) | [Русский](README.ru.md) | [Italiano](README.it.md) | [한국어](README.ko.md) | [العربية](README.ar.md)

<a href="https://buymeacoffee.com/Pimzino"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" height="50"></a>

Spec Workflow는 무료이며 한 사람이 관리합니다.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/review.gif" alt="요구사항 문서에서 문장을 선택해 댓글을 달고, 에이전트에게 보낸 다음, 다음 문서를 승인하는 모습" width="840">

## 작동 방식

1. **스펙을 요청합니다.** 예: "이메일로 비밀번호를 재설정하는 기능의 스펙을 만들어 줘."
2. **에이전트가 세 가지 문서를 차례로 작성합니다.** 요구사항, 설계, 작업입니다.
3. **대시보드에서 각 문서를 검토합니다.** 승인하거나, 댓글을 달고 변경을 요청합니다. 에이전트는 결정을 기다린 후에 계속합니다.
4. **에이전트가 작업을 진행합니다.** 대시보드에 진행 상황과 구현 내용의 로그가 표시됩니다.

모든 내용은 프로젝트의 `.spec-workflow` 폴더에 Markdown으로 저장됩니다.

## 대시보드

개요 페이지에서 처리할 항목과 각 스펙의 진행 상황을 볼 수 있습니다.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-dark.png">
  <img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/overview-light.png" alt="대기 중인 검토, 각 스펙의 진행 상황, 최근 활동을 보여 주는 개요 페이지" width="840">
</picture>

작업 목록은 에이전트가 일하는 동안 바로 업데이트됩니다.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/tasks.gif" alt="스펙의 작업 세 개가 차례로 완료되고, 로그에 구현 내용이 표시되는 모습" width="840">

Ctrl+K 검색으로 모든 스펙, 문서, 작업, 검토를 찾을 수 있습니다.

<img src="https://raw.githubusercontent.com/Pimzino/spec-workflow-mcp/main/docs/images/search.gif" alt="Ctrl+K로 검색을 열고 몇 글자를 입력해 문서를 연 다음 작업을 여는 모습" width="840">

## 설치

[Node.js](https://nodejs.org) 26 이상과 MCP를 지원하는 AI 도구(예: Claude Code, Codex, Cursor)가 필요합니다.

### 1. 대시보드 시작

터미널에서 다음 명령을 실행하고 터미널을 열어 두세요.

```bash
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

브라우저에서 http://localhost:5000 이 열립니다. 대시보드 하나로 모든 프로젝트를 볼 수 있습니다. 대시보드는 모든 프로젝트의 MCP 서버 역할도 합니다.

로그인할 때마다 터미널 없이 시작하려면 대신 다음을 실행하세요. 끄는 방법은 [로그인 시 시작](docs/CONFIGURATION.md#start-at-login)에 있습니다.

```bash
npx -y @pimzino/spec-workflow-mcp@latest --start-at-login on
```

VS Code를 사용한다면 [Spec Workflow 확장](https://marketplace.visualstudio.com/items?itemName=Pimzino.spec-workflow-mcp)에서 검토할 수도 있습니다.

### 2. AI 도구에 서버 추가

대부분의 도구에서 다음 구성을 사용할 수 있습니다. 한 번만 추가하면 모든 프로젝트에 적용됩니다.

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

대시보드의 **연결** 페이지는 AI 도구별 설정을 내 주소로 보여 주며, 바로 복사할 수 있습니다.

구성을 넣는 위치와 다른 형식이 필요한 도구는 [AI 도구별 설정](docs/CLIENTS.md)에 나와 있습니다. 그런 다음 AI 도구를 다시 시작하세요. AI 도구가 프로젝트마다 stdio로 서버를 시작하는 다른 방법도 나와 있습니다.

### 3. 첫 스펙 요청

에이전트에게 다음과 같이 쓰세요.

```text
이메일로 비밀번호를 재설정하는 기능의 스펙을 만들어 줘
```

요구사항이 준비되면 대시보드에 표시됩니다. 그다음 작업을 완료하기까지의 과정은 [사용자 가이드](docs/USER-GUIDE.md)에 나와 있습니다.

## 가이드

자세한 가이드는 영어로만 제공됩니다.

- [사용자 가이드](docs/USER-GUIDE.md): 첫 스펙부터 작업 완료까지
- [AI 도구별 설정](docs/CLIENTS.md)
- [로그인](docs/LOGIN.md): 비밀번호, 팀 계정, 싱글 사인온, Active Directory, 다른 기기에서 접근, Cloudflare Tunnel
- [구성](docs/CONFIGURATION.md): 옵션, 환경 변수, 저장되는 파일
- [도구 참조](docs/TOOLS-REFERENCE.md): MCP 도구와 프롬프트
- [문제 해결](docs/TROUBLESHOOTING.md)
- [Docker](containers/README.md)
- [개발](docs/DEVELOPMENT.md)
- [변경 기록](CHANGELOG.md)

## 기여

코드를 작성하기 전에 이슈를 열고 변경 내용에 대해 합의하세요. 합의된 이슈가 없는 풀 리퀘스트는 닫힙니다. 먼저 [CONTRIBUTING.md](CONTRIBUTING.md)를 읽어 주세요.

## 보안

대시보드는 내 컴퓨터에서만 접근할 수 있으며 처음에는 로그인이 없습니다. 다른 기기에서 열기 전에 [로그인을 켜 주세요](docs/LOGIN.md). 보안 문제를 신고하려면 [SECURITY.md](SECURITY.md)를 따라 주세요.

## 라이선스

[GPL-3.0](LICENSE)

## 스타 기록

<a href="https://www.star-history.com/#Pimzino/spec-workflow-mcp&Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
   <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=Pimzino/spec-workflow-mcp&type=Date" />
 </picture>
</a>
