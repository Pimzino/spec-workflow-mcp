import { execSync } from 'child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'fs';
import { tmpdir } from 'os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { join, resolve, sep } from 'path';
import { toMCPResponse } from '../../types.js';
import { resolveProject, toProjectRelativePath } from '../project.js';

describe('toProjectRelativePath', () => {
  const project = resolve('/work/project');

  it('accepts a file inside the project whose name starts with two dots', () => {
    expect(toProjectRelativePath(project, join(project, '..notes.md'))).toBe('..notes.md');
    expect(toProjectRelativePath(project, join(project, 'docs', 'a.md'))).toBe('docs/a.md');
  });

  it('rejects the project folder itself', () => {
    for (const path of [project, project + sep, '.', './', 'docs/..']) {
      expect(() => toProjectRelativePath(project, path), path).toThrow('must name a file');
    }
  });

  it('rejects files outside the project', () => {
    for (const path of [resolve('/work'), resolve('/work/other.md'), resolve('/work/project-2/a.md')]) {
      expect(() => toProjectRelativePath(project, path)).toThrow('Security error');
    }
  });
});

describe('different spellings of one folder', () => {
  let root: string;
  let project: string;
  let worktree: string;

  beforeEach(() => {
    root = realpathSync.native(mkdtempSync(join(tmpdir(), 'specwf-project-')));
    project = join(root, 'main');
    worktree = join(root, 'worktree');
    mkdirSync(project);
    mkdirSync(worktree);
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  function expectSameFolders(respell: (path: string) => string) {
    const context = { projectPath: project, workspacePath: worktree };
    expect(respell(worktree)).not.toBe(worktree);
    expect(resolveProject(context, respell(worktree)).path).toBe(project);
    expect(toProjectRelativePath(project, join(respell(project), 'new', 'a.md'))).toBe('new/a.md');
    expect(() => toProjectRelativePath(project, respell(project))).toThrow('must name a file');
    expect(() => toProjectRelativePath(project, join(respell(worktree), 'a.md'))).toThrow('Security error');
  }

  it('accepts a path through a link', () => {
    const link = join(root, 'link');
    symlinkSync(root, link, 'junction');
    expectSameFolders(path => path.replace(root, link));
  });

  it('keeps a linked workflow folder inside the project', () => {
    symlinkSync(worktree, join(project, '.spec-workflow'), 'junction');
    expect(toProjectRelativePath(project, join(project, '.spec-workflow', 'a.md'))).toBe('.spec-workflow/a.md');
  });

  // Drive letters and 8.3 names only exist on Windows
  describe.runIf(process.platform === 'win32')('on Windows', () => {
    it('accepts forward slashes', () => expectSameFolders(path => path.replaceAll('\\', '/')));

    it('accepts another case of the drive letter', () =>
      expectSameFolders(path => path[0].toLowerCase() + path.slice(1)));

    it('accepts short names such as RUNNER~1', context => {
      const short = execSync(`for %I in ("${root}") do @echo %~sI`, { encoding: 'utf-8' }).trim();
      if (!short.includes('~') && !process.env.CI) context.skip('This drive has short names turned off');
      expect(short).toContain('~');
      expectSameFolders(path => path.replace(root, short));
    });
  });
});

describe('toMCPResponse', () => {
  it('writes compact JSON that parses back to the same object, in the same order', () => {
    const response = {
      success: true,
      message: 'Status of "a: [b] {c}"',
      data: { path: 'C:\\repo\\[id]\\é 日本語.md', url: 'http://localhost:5000/logs?spec=a&task=1.2', text: '# Title\n\n- [ ] 1. Do\t"it"\u2028', none: null, list: [] },
      nextSteps: ['Read: /repo/.spec-workflow/specs/a/tasks.md', 'Edit [ ] to [-]']
    };
    const result = toMCPResponse(response);
    const [content] = result.content as Array<{ text: string }>;

    expect(JSON.parse(content.text)).toEqual(response);
    expect(Object.keys(JSON.parse(content.text))).toEqual(Object.keys(response));
    expect(content.text).not.toContain('\n');
    expect(result.isError).toBe(false);
  });
});
