import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { execFile } from 'child_process';
import { resolve } from 'path';
import {
  resolveGitRoot,
  resolveGitWorkspaceRoot,
  SPEC_WORKFLOW_SHARED_ROOT_ENV
} from '../git-utils.js';

// Mock child_process
vi.mock('child_process', () => ({
  execFile: vi.fn()
}));

const mockedExecFile = vi.mocked(execFile);
const gitAnswers = (error: object | null, stdout = '') =>
  mockedExecFile.mockImplementation(((_file: string, _args: string[], _options: object, done: (error: object | null, stdout: string) => void) => done(error, stdout)) as never);

describe('resolveGitRoot', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env[SPEC_WORKFLOW_SHARED_ROOT_ENV];
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  describe('explicit env var override', () => {
    it('should use SPEC_WORKFLOW_SHARED_ROOT when set', async () => {
      process.env[SPEC_WORKFLOW_SHARED_ROOT_ENV] = '/custom/root';

      const result = await resolveGitRoot('/some/project');

      expect(result).toBe('/custom/root');
      expect(mockedExecFile).not.toHaveBeenCalled();
    });

    it('should trim whitespace from env var', async () => {
      process.env[SPEC_WORKFLOW_SHARED_ROOT_ENV] = '  /custom/root  ';

      const result = await resolveGitRoot('/some/project');

      expect(result).toBe('/custom/root');
    });

    it('should ignore empty env var', async () => {
      process.env[SPEC_WORKFLOW_SHARED_ROOT_ENV] = '';
      gitAnswers(null, '.git');

      const result = await resolveGitRoot('/some/project');

      expect(result).toBe('/some/project');
      expect(mockedExecFile).toHaveBeenCalled();
    });

    it('should ignore whitespace-only env var', async () => {
      process.env[SPEC_WORKFLOW_SHARED_ROOT_ENV] = '   ';
      gitAnswers(null, '.git');

      const result = await resolveGitRoot('/some/project');

      expect(result).toBe('/some/project');
      expect(mockedExecFile).toHaveBeenCalled();
    });
  });

  describe('main git repository', () => {
    it('should return original path when in main repo', async () => {
      gitAnswers(null, '.git');

      const result = await resolveGitRoot('/main/repo');

      expect(result).toBe('/main/repo');
    });

    it('should return original path when git returns ".git" with newline', async () => {
      gitAnswers(null, '.git\n');

      const result = await resolveGitRoot('/main/repo');

      expect(result).toBe('/main/repo');
    });
  });

  describe('git worktree', () => {
    it('should return main repo path when in worktree (Unix-style path)', async () => {
      gitAnswers(null, '/home/user/main-repo/.git');

      const result = await resolveGitRoot('/home/user/worktree');

      expect(result).toBe('/home/user/main-repo');
    });

    it('should return main repo path when git returns worktree subfolder', async () => {
      gitAnswers(null, '/home/user/main-repo/.git/worktrees/feature-branch');

      const result = await resolveGitRoot('/home/user/worktree');

      expect(result).toBe('/home/user/main-repo');
    });

    it('should handle Windows-style paths', async () => {
      gitAnswers(null, 'C:/Users/dev/main-repo/.git');

      const result = await resolveGitRoot('C:/Users/dev/worktree');

      expect(result).toBe('C:/Users/dev/main-repo');
    });
  });

  describe('subdirectory with relative path', () => {
    it('should resolve relative path when git returns relative .git path', async () => {
      // When running from a subdirectory, git returns relative paths like "../../.git"
      gitAnswers(null, '../../.git');

      const result = await resolveGitRoot('/home/user/repo/src/core');

      // Should resolve to the main repo path, not return "../.." which would fail path traversal check
      expect(result).toBe(resolve('/home/user/repo'));
    });

    it('should resolve deeply nested relative path', async () => {
      gitAnswers(null, '../../../.git');

      const result = await resolveGitRoot('/home/user/repo/src/lib/utils');

      expect(result).toBe(resolve('/home/user/repo'));
    });

    it('should resolve single level relative path', async () => {
      gitAnswers(null, '../.git');

      const result = await resolveGitRoot('/home/user/repo/src');

      expect(result).toBe(resolve('/home/user/repo'));
    });
  });

  describe('error handling', () => {
    it('should return original path when git command fails', async () => {
      gitAnswers(new Error('not a git repository'));

      const result = await resolveGitRoot('/not/a/git/repo');

      expect(result).toBe('/not/a/git/repo');
    });

    it('should return original path when git is not installed', async () => {
      gitAnswers(new Error('git: command not found'));

      const result = await resolveGitRoot('/some/path');

      expect(result).toBe('/some/path');
    });

    it('should not guess when git does not answer in time', async () => {
      gitAnswers(Object.assign(new Error('Command failed'), { killed: true }));

      await expect(resolveGitRoot('/some/path')).rejects.toThrow('git did not answer');
      await expect(resolveGitWorkspaceRoot('/some/path')).rejects.toThrow('git did not answer');
    });
  });

  describe('execFile configuration', () => {
    it('should call git with correct options', async () => {
      gitAnswers(null, '.git');

      await resolveGitRoot('/test/path');

      expect(mockedExecFile).toHaveBeenCalledWith(
        'git',
        ['rev-parse', '--git-common-dir'],
        expect.objectContaining({
          cwd: '/test/path',
          encoding: 'utf-8',
            timeout: 30_000
        }),
        expect.any(Function)
      );
    });
  });
});

describe('resolveGitWorkspaceRoot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should return workspace root from git when available', async () => {
    gitAnswers(null, '/home/user/repo\n');

    const result = await resolveGitWorkspaceRoot('/home/user/repo/src/components');

    expect(result).toBe('/home/user/repo');
    expect(mockedExecFile).toHaveBeenCalledWith(
      'git',
      ['rev-parse', '--show-toplevel'],
      expect.objectContaining({
        cwd: '/home/user/repo/src/components',
        encoding: 'utf-8',
        timeout: 30_000
      }),
      expect.any(Function)
    );
  });

  it('should return original path when git fails', async () => {
    gitAnswers(new Error('not a git repository'));

    const result = await resolveGitWorkspaceRoot('/not/a/repo');

    expect(result).toBe('/not/a/repo');
  });
});
