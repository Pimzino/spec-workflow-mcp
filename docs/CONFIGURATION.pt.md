# Guia de Configuração

Este guia cobre todas as opções de configuração para Spec Workflow MCP.

## Opções de Linha de Comando

### Uso Básico

```bash
npx -y @pimzino/spec-workflow-mcp@latest [project-path] [options]
```

### Opções Disponíveis

| Opção | Descrição | Exemplo |
|--------|-------------|---------|
| `--help` | Mostra informações de uso abrangentes | `npx -y @pimzino/spec-workflow-mcp@latest --help` |
| `--dashboard` | Executa apenas o dashboard (porta padrão: 5000) | `npx -y @pimzino/spec-workflow-mcp@latest --dashboard` |
| `--port <number>` | Especifica porta personalizada do dashboard (1024-65535) | `npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080` |

### Notas Importantes

- **Instância Única do Dashboard**: Apenas um dashboard é executado por vez. Todos os servidores MCP se conectam ao mesmo dashboard.
- **Porta Padrão**: O dashboard usa a porta 5000 por padrão. Use `--port` apenas se 5000 não estiver disponível.
- **Dashboard Separado**: Sempre execute o dashboard separadamente dos servidores MCP.

## Exemplos de Uso

### Fluxo de Trabalho Típico

1. **Iniciar o Dashboard** (faça isso primeiro, apenas uma vez):
```bash
# Usa a porta padrão 5000
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

2. **Iniciar Servidores MCP** (um por projeto, em terminais separados):
```bash
# Projeto 1
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app1

# Projeto 2
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app2

# Projeto 3
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app3
```

Todos os projetos aparecerão no dashboard em http://localhost:5000

### Dashboard com Porta Personalizada

Use uma porta personalizada apenas se a porta 5000 não estiver disponível:

```bash
# Inicia o dashboard na porta 8080
npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080
```

## Variáveis de Ambiente

### SPEC_WORKFLOW_HOME

Substitui o diretório de estado global padrão (`~/.spec-workflow-mcp`). Útil para ambientes isolados onde `$HOME` é somente leitura.

| Variável | Padrão | Descrição |
|----------|---------|-------------|
| `SPEC_WORKFLOW_HOME` | `~/.spec-workflow-mcp` | Diretório para arquivos de estado global |

**Arquivos armazenados neste diretório:**
- `activeProjects.json` - Registro de projetos
- `activeSession.json` - Informações de sessão do dashboard
- `settings.json` - Configurações globais
- `job-execution-history.json` - Histórico de execução de trabalhos
- `migration.log` - Rastreamento de migração de logs de implementação

**Exemplos de uso:**

```bash
# Caminho absoluto
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest /workspace

# Caminho relativo (resolvido em relação ao diretório de trabalho atual)
SPEC_WORKFLOW_HOME=./.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest .

# Para modo dashboard
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

**Ambientes isolados (por exemplo, Codex CLI):**

Ao executar em ambientes isolados como Codex CLI com `sandbox_mode=workspace-write`, defina `SPEC_WORKFLOW_HOME` para um local gravável dentro do seu workspace:

```bash
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest /workspace
```

## Gerenciamento de Sessão do Dashboard

O dashboard armazena suas informações de sessão em `~/.spec-workflow-mcp/activeSession.json` (ou `$SPEC_WORKFLOW_HOME/activeSession.json` se definido). Este arquivo:
- Impõe instância única do dashboard
- Permite que servidores MCP descubram o dashboard em execução
- Limpa automaticamente quando o dashboard para

### Imposição de Instância Única

Apenas um dashboard pode ser executado por vez. Se você tentar iniciar um segundo dashboard:

```
Dashboard já está em execução em: http://localhost:5000

Você pode:
  1. Usar o dashboard existente em: http://localhost:5000
  2. Pará-lo primeiro (Ctrl+C ou kill PID), depois iniciar um novo

Nota: Apenas uma instância do dashboard é necessária para todos os seus projetos.
```

## Gerenciamento de Portas

**Porta Padrão**: 5000
**Porta Personalizada**: Use `--port <number>` apenas se a porta 5000 não estiver disponível

### Conflitos de Porta

Se a porta 5000 já estiver em uso por outro serviço:

```bash
Falha ao iniciar dashboard: Porta 5000 já está em uso.

Pode ser outro serviço usando a porta 5000.
Para usar uma porta diferente:
  spec-workflow-mcp --dashboard --port 8080
```

## Configuração de Porta

### Intervalo de Porta Válido

As portas devem estar entre 1024 e 65535.

### Portas Efêmeras

Quando nenhuma porta é especificada, o sistema seleciona automaticamente uma porta efêmera disponível. Recomendado para:
- Ambientes de desenvolvimento
- Múltiplos projetos simultâneos
- Evitar conflitos de porta

### Portas Fixas

Use portas fixas quando precisar:
- URLs consistentes para favoritos
- Integração com outras ferramentas
- Colaboração em equipe com configurações compartilhadas

### Resolução de Conflito de Porta

Se uma porta já estiver em uso:

1. **Verifique o que está usando a porta:**
   - Windows: `netstat -an | findstr :3000`
   - macOS/Linux: `lsof -i :3000`

2. **Soluções:**
   - Use uma porta diferente: `--port 3001`
   - Encerre o processo usando a porta
   - Omita `--port` para usar uma porta efêmera

## Configuração da Extensão VSCode

A extensão VSCode tem suas próprias configurações:

1. Abra Configurações do VSCode (Cmd/Ctrl + ,)
2. Pesquise "Spec Workflow"
3. Configure:
   - Preferência de idioma
   - Notificações sonoras
   - Visibilidade do arquivo
   - Intervalo de atualização automática

## Solução de Problemas de Configuração

### Problemas Comuns

| Problema | Solução |
|-------|----------|
| Porta já em uso | Use porta diferente ou omita para efêmera |

## Melhores Práticas

1. **Documente configurações personalizadas** no README do seu projeto
2. **Use portas efêmeras** em desenvolvimento
3. **Teste mudanças de configuração** antes de implantar

## Documentação Relacionada

- [Guia do Usuário](USER-GUIDE.pt.md) - Usando o servidor configurado
- [Guia de Interfaces](INTERFACES.pt.md) - Configurações do dashboard e extensão
- [Solução de Problemas](TROUBLESHOOTING.pt.md) - Problemas comuns de configuração
