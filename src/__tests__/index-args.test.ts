import { describe, it, expect } from 'vitest';
import { resolve } from 'path';
import { parseArguments } from '../index.js';

describe('index argument parsing (worktree/shared root)', () => {
  it('reads --no-shared-worktree-specs next to the project path', () => {
    expect(parseArguments([resolve('/tmp/specwf-wt-a'), '--no-shared-worktree-specs'])).toMatchObject({ projectPath: resolve('/tmp/specwf-wt-a'), noSharedWorktreeSpecs: true });
  });

  it('shares specs by default when no flag is provided', () => {
    expect(parseArguments([resolve('/tmp/specwf-wt-b')])).toMatchObject({ projectPath: resolve('/tmp/specwf-wt-b'), noSharedWorktreeSpecs: false });
  });

  it('accepts --no-shared-worktree-specs in dashboard mode without treating it as project path', () => {
    expect(parseArguments(['--dashboard', '--port', '6001', '--no-shared-worktree-specs'])).toMatchObject({ isDashboardMode: true, port: 6001, noSharedWorktreeSpecs: true, projectPath: process.cwd() });
  });
});
