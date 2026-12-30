import { describe, expect, it } from 'vitest';
import { join, resolve } from 'path';
import { toMCPResponse } from '../../types.js';
import { toProjectRelativePath } from '../project.js';

describe('toProjectRelativePath', () => {
  const project = resolve('/work/project');

  it('accepts a file inside the project whose name starts with two dots', () => {
    expect(toProjectRelativePath(project, join(project, '..notes.md'))).toBe('..notes.md');
    expect(toProjectRelativePath(project, join(project, 'docs', 'a.md'))).toBe('docs/a.md');
  });

  it('rejects files outside the project', () => {
    for (const path of [resolve('/work'), resolve('/work/other.md'), resolve('/work/project-2/a.md')]) {
      expect(() => toProjectRelativePath(project, path)).toThrow('Security error');
    }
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
