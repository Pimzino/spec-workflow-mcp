# Guía de Configuración

Esta guía cubre todas las opciones de configuración para Spec Workflow MCP.

## Opciones de Línea de Comandos

### Uso Básico

```bash
npx -y @pimzino/spec-workflow-mcp@latest [ruta-proyecto] [opciones]
```

### Opciones Disponibles

| Opción | Descripción | Ejemplo |
|--------|-------------|---------|
| `--help` | Mostrar información completa de uso | `npx -y @pimzino/spec-workflow-mcp@latest --help` |
| `--dashboard` | Ejecutar en modo solo panel de control (puerto predeterminado: 5000) | `npx -y @pimzino/spec-workflow-mcp@latest --dashboard` |
| `--port <número>` | Especificar puerto personalizado del panel (1024-65535) | `npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080` |

### Notas Importantes

- **Una Sola Instancia del Panel**: Solo se ejecuta un panel de control a la vez. Todos los servidores MCP se conectan al mismo panel.
- **Puerto Predeterminado**: El panel usa el puerto 5000 por defecto. Usa `--port` solo si 5000 no está disponible.
- **Panel Separado**: Siempre ejecuta el panel de control por separado de los servidores MCP.

## Ejemplos de Uso

### Flujo de Trabajo Típico

1. **Iniciar el Panel de Control** (hazlo primero, solo una vez):
```bash
# Usa el puerto predeterminado 5000
npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

2. **Iniciar Servidores MCP** (uno por proyecto, en terminales separados):
```bash
# Proyecto 1
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app1

# Proyecto 2
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app2

# Proyecto 3
npx -y @pimzino/spec-workflow-mcp@latest ~/projects/app3
```

Todos los proyectos aparecerán en el panel de control en http://localhost:5000

### Panel de Control con Puerto Personalizado

Solo usa un puerto personalizado si el puerto 5000 no está disponible:

```bash
# Iniciar el panel en el puerto 8080
npx -y @pimzino/spec-workflow-mcp@latest --dashboard --port 8080
```

## Variables de Entorno

### SPEC_WORKFLOW_HOME

Sobrescribir el directorio de estado global predeterminado (`~/.spec-workflow-mcp`). Esto es útil para entornos en sandbox donde `$HOME` es de solo lectura.

| Variable | Predeterminado | Descripción |
|----------|---------|-------------|
| `SPEC_WORKFLOW_HOME` | `~/.spec-workflow-mcp` | Directorio para archivos de estado global |

**Archivos almacenados en este directorio:**
- `activeProjects.json` - Registro de proyectos
- `activeSession.json` - Información de sesión del panel
- `settings.json` - Configuración global
- `job-execution-history.json` - Historial de ejecución de trabajos
- `migration.log` - Registro de migración de implementación

**Ejemplos de uso:**

```bash
# Ruta absoluta
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest /workspace

# Ruta relativa (resuelta contra el directorio de trabajo actual)
SPEC_WORKFLOW_HOME=./.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest .

# Para modo panel de control
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest --dashboard
```

**Entornos en sandbox (por ejemplo, Codex CLI):**

Al ejecutar en entornos en sandbox como Codex CLI con `sandbox_mode=workspace-write`, establece `SPEC_WORKFLOW_HOME` en una ubicación con permisos de escritura dentro de tu espacio de trabajo:

```bash
SPEC_WORKFLOW_HOME=/workspace/.spec-workflow-mcp npx -y @pimzino/spec-workflow-mcp@latest /workspace
```

## Gestión de Sesión del Panel de Control

El panel de control almacena su información de sesión en `~/.spec-workflow-mcp/activeSession.json` (o `$SPEC_WORKFLOW_HOME/activeSession.json` si está configurado). Este archivo:
- Fuerza una sola instancia del panel
- Permite a los servidores MCP descubrir el panel en ejecución
- Se limpia automáticamente cuando el panel se detiene

### Aplicación de Instancia Única

Solo un panel de control puede ejecutarse en cualquier momento. Si intentas iniciar un segundo panel:

```
El panel de control ya se está ejecutando en: http://localhost:5000

Puedes:
  1. Usar el panel existente en: http://localhost:5000
  2. Detenerlo primero (Ctrl+C o kill PID), luego iniciar uno nuevo

Nota: Solo se necesita una instancia del panel para todos tus proyectos.
```

## Gestión de Puertos

**Puerto Predeterminado**: 5000
**Puerto Personalizado**: Usa `--port <número>` solo si el puerto 5000 no está disponible

### Conflictos de Puertos

Si el puerto 5000 ya está en uso por otro servicio:

```bash
Error al iniciar el panel: El puerto 5000 ya está en uso.

Esto podría ser otro servicio usando el puerto 5000.
Para usar un puerto diferente:
  spec-workflow-mcp --dashboard --port 8080
```

## Configuración de Puerto

### Rango de Puerto Válido

Los puertos deben estar entre 1024 y 65535.

### Puertos Efímeros

Cuando no se especifica un puerto, el sistema selecciona automáticamente un puerto efímero disponible. Esto se recomienda para:
- Entornos de desarrollo
- Múltiples proyectos simultáneos
- Evitar conflictos de puertos

### Puertos Fijos

Usa puertos fijos cuando necesites:
- URLs consistentes para marcadores
- Integración con otras herramientas
- Colaboración en equipo con configuraciones compartidas

### Resolución de Conflictos de Puerto

Si un puerto ya está en uso:

1. **Verifica qué está usando el puerto:**
   - Windows: `netstat -an | findstr :3000`
   - macOS/Linux: `lsof -i :3000`

2. **Soluciones:**
   - Usar un puerto diferente: `--port 3001`
   - Terminar el proceso que usa el puerto
   - Omitir `--port` para usar un puerto efímero

## Configuración de la Extensión para VSCode

La extensión para VSCode tiene su propia configuración:

1. Abrir Configuración de VSCode (Cmd/Ctrl + ,)
2. Buscar "Spec Workflow"
3. Configurar:
   - Preferencia de idioma
   - Notificaciones de sonido
   - Visibilidad del archivo
   - Intervalo de auto-actualización

## Solución de Problemas de Configuración

### Problemas Comunes

| Problema | Solución |
|-------|----------|
| Puerto ya en uso | Usar puerto diferente u omitir para efímero |

## Mejores Prácticas

1. **Documentar configuraciones personalizadas** en tu README del proyecto
2. **Usar puertos efímeros** en desarrollo
3. **Probar cambios de configuración** antes de desplegar

## Documentación Relacionada

- [Guía del Usuario](USER-GUIDE.es.md) - Usando el servidor configurado
- [Guía de Interfaces](INTERFACES.es.md) - Configuración del panel y extensión
- [Solución de Problemas](TROUBLESHOOTING.es.md) - Problemas comunes de configuración
