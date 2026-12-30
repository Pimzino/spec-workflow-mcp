# 配置指南

本指南涵盖 Spec Workflow MCP 的所有配置选项。

## 命令行选项

### 基本用法

```bash
npx -y @pimzino/spec-workflow-mcp@latest [project-path] [options]
```

### 可用选项

| 选项 | 描述 | 示例 |
|--------|-------------|---------|
| `--help` | 显示详细使用信息 | `npx -y @pimzino/spec-workflow-mcp@latest --help` |
| `--dashboard` | 运行纯仪表板模式（默认端口：5000） | `npx -y @pimzino/spec-workflow-mcp@latest --dashboard` |
| `--port <number>` | 指定自定义仪表板端口（1024-65535） | `npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080` |

### 重要说明

- **单一仪表板实例**：同时只运行一个仪表板。所有 MCP 服务器连接到同一个仪表板。
- **默认端口**：仪表板默认使用端口 5000。仅在 5000 不可用时使用 `--port`。
- **独立仪表板**：始终将仪表板与 MCP 服务器分开运行。

## 使用示例

### 典型工作流程

1. **启动仪表板**（首先执行此操作，仅一次）：
```bash
# 使用默认端口 5000
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

2. **启动 MCP 服务器**（每个项目一个，在单独的终端中）：
```bash
# 项目 1
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app1

# 项目 2
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app2

# 项目 3
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app3
```

所有项目将出现在 http://localhost:5000 的仪表板中

### 使用自定义端口的仪表板

仅在端口 5000 不可用时使用自定义端口：

```bash
# 在端口 8080 上启动仪表板
npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080
```

## 环境变量

### SPEC_WORKFLOW_HOME

覆盖默认的全局状态目录（`~/.spec-workflow-mcp`）。这对于 `$HOME` 为只读的沙盒环境很有用。

| 变量 | 默认值 | 描述 |
|----------|---------|-------------|
| `SPEC_WORKFLOW_HOME` | `~/.spec-workflow-mcp` | 全局状态文件的目录 |

**存储在此目录中的文件：**
- `activeProjects.json` - 项目注册表
- `activeSession.json` - 仪表板会话信息
- `settings.json` - 全局设置
- `job-execution-history.json` - 作业执行历史
- `migration.log` - 实现日志迁移跟踪

**使用示例：**

```bash
# 绝对路径
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest /workspace

# 相对路径（相对于当前工作目录解析）
SPEC_WORKFLOW_HOME=./.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest .

# 对于仪表板模式
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

**沙盒环境（例如，Codex CLI）：**

在使用 `sandbox_mode=workspace-write` 的 Codex CLI 等沙盒环境中运行时，将 `SPEC_WORKFLOW_HOME` 设置为工作区内的可写位置：

```bash
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest /workspace
```

## 仪表板会话管理

仪表板将其会话信息存储在 `~/.spec-workflow-mcp/activeSession.json`（如果设置了 `$SPEC_WORKFLOW_HOME`，则为 `$SPEC_WORKFLOW_HOME/activeSession.json`）中。此文件：
- 强制实施单一仪表板实例
- 允许 MCP 服务器发现正在运行的仪表板
- 在仪表板停止时自动清理

### 单一实例强制

同时只能运行一个仪表板。如果尝试启动第二个仪表板：

```
Dashboard is already running at: http://localhost:5000

You can:
  1. Use the existing dashboard at: http://localhost:5000
  2. Stop it first (Ctrl+C or kill PID), then start a new one

Note: Only one dashboard instance is needed for all your projects.
```

## 端口管理

**默认端口**：5000
**自定义端口**：仅在端口 5000 不可用时使用 `--port <number>`

### 端口冲突

如果端口 5000 已被其他服务使用：

```bash
Failed to start dashboard: Port 5000 is already in use.

This might be another service using port 5000.
To use a different port:
  spec-workflow-mcp --dashboard --port 8080
```

## 端口配置

### 有效端口范围

端口必须在 1024 到 65535 之间。

### 临时端口

当未指定端口时，系统会自动选择可用的临时端口。建议用于：
- 开发环境
- 多个同时项目
- 避免端口冲突

### 固定端口

在以下情况下使用固定端口：
- 需要一致的 URL 以便书签
- 与其他工具集成
- 使用共享配置的团队协作

### 端口冲突解决

如果端口已被使用：

1. **检查正在使用端口的进程：**
   - Windows：`netstat -an | findstr :3000`
   - macOS/Linux：`lsof -i :3000`

2. **解决方案：**
   - 使用不同端口：`--port 3001`
   - 终止使用该端口的进程
   - 省略 `--port` 以使用临时端口

## VSCode 扩展配置

VSCode 扩展有自己的设置：

1. 打开 VSCode 设置（Cmd/Ctrl + ,）
2. 搜索 "Spec Workflow"
3. 配置：
   - 语言偏好
   - 声音通知
   - 归档可见性
   - 自动刷新间隔

## 配置故障排除

### 常见问题

| 问题 | 解决方案 |
|-------|----------|
| 端口已被使用 | 使用不同端口或省略以使用临时端口 |

## 最佳实践

1. **在项目 README 中记录**自定义设置
2. **在开发中使用临时端口**
3. **在部署前测试**配置更改

## 相关文档

- [用户指南](USER-GUIDE.zh.md) - 使用已配置的服务器
- [界面指南](INTERFACES.zh.md) - 仪表板和扩展设置
- [故障排除](TROUBLESHOOTING.zh.md) - 常见配置问题
