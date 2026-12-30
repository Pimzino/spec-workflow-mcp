import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import { promises as fs } from 'fs';
import { join, resolve } from 'path';
import { tmpdir } from 'os';
import { ProjectRegistry, generateProjectId } from '../project-registry.js';
import { identifyProcess } from '../process-identity.js';
import { SPEC_WORKFLOW_HOME_ENV } from '../global-dir.js';

describe('ProjectRegistry worktree identity', () => {
  let tempDir: string;
  const originalEnv = { ...process.env };

  beforeEach(async () => {
    tempDir = join(tmpdir(), `spec-workflow-registry-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);
    await fs.mkdir(tempDir, { recursive: true });
    process.env[SPEC_WORKFLOW_HOME_ENV] = tempDir;
  });

  afterEach(async () => {
    process.env = { ...originalEnv };
    try {
      await fs.rm(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  });

  it('stores workspace identity and workflow root separately', async () => {
    const registry = new ProjectRegistry();
    const workspacePath = resolve('/tmp/worktrees/feature-auth');
    const workflowRootPath = resolve('/tmp/my-repo');

    const projectId = await registry.registerProject(workspacePath, process.pid, { workflowRootPath });
    const entry = await registry.getProjectById(projectId);

    expect(entry).not.toBeNull();
    expect(entry?.projectPath).toBe(workspacePath);
    expect(entry?.workflowRootPath).toBe(workflowRootPath);
    expect(entry?.projectName).toBe('my-repo · feature-auth');
  });

  it('generates different project IDs for different worktrees of same repo', async () => {
    const registry = new ProjectRegistry();
    const workflowRootPath = resolve('/tmp/my-repo');

    const projectIdA = await registry.registerProject('/tmp/worktrees/feature-a', process.pid, { workflowRootPath });
    const projectIdB = await registry.registerProject('/tmp/worktrees/feature-b', process.pid, { workflowRootPath });

    expect(projectIdA).not.toBe(projectIdB);
  });

  it('normalizes legacy entries without workflowRootPath', async () => {
    const workspacePath = resolve('/tmp/my-repo');
    const projectId = generateProjectId(workspacePath);
    const registryPath = join(tempDir, 'activeProjects.json');

    const legacyData = {
      [projectId]: {
        projectId,
        projectPath: workspacePath,
        projectName: 'my-repo',
        instances: [{ pid: process.pid, registeredAt: new Date().toISOString() }]
      }
    };

    await fs.writeFile(registryPath, JSON.stringify(legacyData, null, 2), 'utf-8');

    const registry = new ProjectRegistry();
    const projects = await registry.getAllProjects();

    expect(projects).toHaveLength(1);
    expect(projects[0].workflowRootPath).toBe(workspacePath);
    expect(projects[0].projectPath).toBe(workspacePath);
  });

  describe('instances', () => {
    const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;
    const write = (instances: unknown[]) => fs.writeFile(join(tempDir, 'activeProjects.json'), JSON.stringify({
      p: { projectId: 'p', projectPath: resolve('/tmp/p'), instances }
    }));
    const read = async () => (await new ProjectRegistry().getAllProjects()).map(({ projectId, instances }) => [projectId, instances.map(({ pid }) => pid)]);

    it('come and go while the project stays until it is removed', async () => {
      const registry = new ProjectRegistry();
      const path = resolve('/tmp/my-repo');
      const id = await registry.registerProject(path, process.pid);
      await registry.registerProject(path, process.pid);
      await registry.registerProject(path, process.ppid);
      expect(await read()).toEqual([[id, [process.pid, process.ppid]]]);
      await registry.unregisterProject(path, process.pid);
      await registry.unregisterProject(path, process.ppid);
      expect(await read()).toEqual([[id, []]]);
      await registry.unregisterProjectById(id);
      expect(await read()).toEqual([]);
      await registry.unregisterProject(path, process.pid);
      expect(await read()).toEqual([]);
      await registry.registerProject(path, process.pid);
      expect(await read()).toEqual([[id, [process.pid]]]);
    });

    it('are forgotten when they stopped, but not when they run somewhere else', async () => {
      const dead = deadPid();
      const here = identifyProcess(dead);
      await write([
        { pid: dead }, here, { ...here, boot: 'before the restart' }, { ...identifyProcess(), pid: process.pid },
        { ...here, host: 'a-container', pid: 1 }
      ]);
      await new ProjectRegistry().cleanupStaleInstances();
      // Only Linux names the boot. Elsewhere a restart cannot be told from another machine.
      expect(await read()).toEqual([['p', process.platform === 'linux' ? [process.pid, 1] : [dead, process.pid, 1]]]);
    });

    it('are treated alike in Docker', async () => {
      process.env.SPEC_WORKFLOW_HOST_PATH_PREFIX = '/Users/dev';
      process.env.SPEC_WORKFLOW_CONTAINER_PATH_PREFIX = '/projects';
      const dead = deadPid();
      await write([identifyProcess(dead), { ...identifyProcess(dead), host: 'the-host' }]);
      await new ProjectRegistry().cleanupStaleInstances();
      expect(await read()).toEqual([['p', [dead]]]);
    });
  });
});
