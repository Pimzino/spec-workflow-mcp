# 구성 가이드

이 가이드는 Spec Workflow MCP의 모든 구성 옵션을 다룹니다.

## 명령줄 옵션

### 기본 사용법

```bash
npx -y @pimzino/spec-workflow-mcp@latest [project-path] [options]
```

### 사용 가능한 옵션

| 옵션 | 설명 | 예제 |
|--------|-------------|---------|
| `--help` | 포괄적인 사용 정보 표시 | `npx -y @pimzino/spec-workflow-mcp@latest --help` |
| `--dashboard` | 대시보드 전용 모드 실행 (기본 포트: 5000) | `npx -y @pimzino/spec-workflow-mcp@latest --dashboard` |
| `--port <number>` | 사용자 지정 대시보드 포트 지정 (1024-65535) | `npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080` |

### 중요 참고사항

- **단일 대시보드 인스턴스**: 한 번에 하나의 대시보드만 실행됩니다. 모든 MCP 서버가 동일한 대시보드에 연결됩니다.
- **기본 포트**: 대시보드는 기본적으로 포트 5000을 사용합니다. 5000이 사용 불가능한 경우에만 `--port`를 사용하세요.
- **별도 대시보드**: 항상 MCP 서버와 별도로 대시보드를 실행하세요.

## 사용 예제

### 일반적인 워크플로우

1. **대시보드 시작** (먼저 한 번만 수행):
```bash
# 기본 포트 5000 사용
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

2. **MCP 서버 시작** (프로젝트당 하나, 별도 터미널에서):
```bash
# 프로젝트 1
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app1

# 프로젝트 2
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app2

# 프로젝트 3
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app3
```

모든 프로젝트가 http://localhost:5000 의 대시보드에 표시됩니다.

### 사용자 지정 포트가 있는 대시보드

포트 5000을 사용할 수 없는 경우에만 사용자 지정 포트를 사용하세요:

```bash
# 포트 8080에서 대시보드 시작
npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080
```

## 환경 변수

### SPEC_WORKFLOW_HOME

기본 전역 상태 디렉터리(`~/.spec-workflow-mcp`)를 재정의합니다. `$HOME`이 읽기 전용인 샌드박스 환경에 유용합니다.

| 변수 | 기본값 | 설명 |
|----------|---------|-------------|
| `SPEC_WORKFLOW_HOME` | `~/.spec-workflow-mcp` | 전역 상태 파일을 위한 디렉터리 |

**이 디렉터리에 저장되는 파일:**
- `activeProjects.json` - 프로젝트 레지스트리
- `activeSession.json` - 대시보드 세션 정보
- `settings.json` - 전역 설정
- `job-execution-history.json` - 작업 실행 기록
- `migration.log` - 구현 로그 마이그레이션 추적

**사용 예제:**

```bash
# 절대 경로
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest /workspace

# 상대 경로 (현재 작업 디렉터리에 대해 확인됨)
SPEC_WORKFLOW_HOME=./.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest .

# 대시보드 모드용
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

**샌드박스 환경 (예: Codex CLI):**

`sandbox_mode=workspace-write`가 있는 Codex CLI와 같은 샌드박스 환경에서 실행할 때 `SPEC_WORKFLOW_HOME`을 작업 공간 내의 쓰기 가능한 위치로 설정하세요:

```bash
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest /workspace
```

## 대시보드 세션 관리

대시보드는 세션 정보를 `~/.spec-workflow-mcp/activeSession.json`(또는 설정된 경우 `$SPEC_WORKFLOW_HOME/activeSession.json`)에 저장합니다. 이 파일은:
- 단일 대시보드 인스턴스 강제 적용
- MCP 서버가 실행 중인 대시보드를 찾을 수 있도록 허용
- 대시보드가 중지되면 자동으로 정리

### 단일 인스턴스 강제 적용

한 번에 하나의 대시보드만 실행할 수 있습니다. 두 번째 대시보드를 시작하려고 하면:

```
대시보드가 이미 실행 중입니다: http://localhost:5000

다음을 수행할 수 있습니다:
  1. 기존 대시보드 사용: http://localhost:5000
  2. 먼저 중지한 다음(Ctrl+C 또는 PID 종료) 새 대시보드 시작

참고: 모든 프로젝트에 하나의 대시보드 인스턴스만 필요합니다.
```

## 포트 관리

**기본 포트**: 5000
**사용자 지정 포트**: 포트 5000을 사용할 수 없는 경우에만 `--port <number>` 사용

### 포트 충돌

포트 5000이 다른 서비스에서 이미 사용 중인 경우:

```bash
대시보드 시작 실패: 포트 5000이 이미 사용 중입니다.

포트 5000을 사용하는 다른 서비스일 수 있습니다.
다른 포트를 사용하려면:
  spec-workflow-mcp --dashboard --port 8080
```

## 포트 구성

### 유효한 포트 범위

포트는 1024에서 65535 사이여야 합니다.

### 임시 포트

포트가 지정되지 않은 경우 시스템이 자동으로 사용 가능한 임시 포트를 선택합니다. 다음에 권장됩니다:
- 개발 환경
- 여러 동시 프로젝트
- 포트 충돌 방지

### 고정 포트

다음이 필요할 때 고정 포트 사용:
- 북마크를 위한 일관된 URL
- 다른 도구와의 통합
- 공유 구성을 통한 팀 협업

### 포트 충돌 해결

포트가 이미 사용 중인 경우:

1. **포트를 사용하는 것 확인:**
   - Windows: `netstat -an | findstr :3000`
   - macOS/Linux: `lsof -i :3000`

2. **해결책:**
   - 다른 포트 사용: `--port 3001`
   - 포트를 사용하는 프로세스 종료
   - `--port`를 생략하여 임시 포트 사용

## VSCode 확장 프로그램 구성

VSCode 확장 프로그램에는 자체 설정이 있습니다:

1. VSCode 설정 열기 (Cmd/Ctrl + ,)
2. "Spec Workflow" 검색
3. 구성:
   - 언어 기본 설정
   - 사운드 알림
   - 아카이브 가시성
   - 자동 새로고침 간격

## 구성 문제 해결

### 일반적인 문제

| 문제 | 해결책 |
|-------|----------|
| 포트가 이미 사용 중 | 다른 포트 사용 또는 임시 포트 사용을 위해 생략 |

## 모범 사례

1. 프로젝트 README에 **사용자 지정 설정 문서화**
2. 개발에서 **임시 포트 사용**
3. 배포 전 **구성 변경 사항 테스트**

## 관련 문서

- [사용자 가이드](USER-GUIDE.md) - 구성된 서버 사용
- [인터페이스 가이드](INTERFACES.md) - 대시보드 및 확장 프로그램 설정
- [문제 해결](TROUBLESHOOTING.md) - 일반적인 구성 문제
