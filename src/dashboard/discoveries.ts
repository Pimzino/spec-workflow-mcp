import type { Discovery, DiscoveryDecision, DiscoveryInput } from '../types.js';

export const DECISIONS: readonly DiscoveryDecision[] = ['plan-change', 'detail', 'not-right'];

const HEADING = '## Discoveries';
const ITEM = /^#### (\d+)\. ?(.*)$/;
const DECISION_LINE = /^- \*\*(?:Decision|Decided):\*\* /;

/**
 * The section of a log file. It belongs right after the statistics: versions that do not know it
 * skip it there, and would take its lines for files or artifacts further down.
 */
export function formatDiscoveries(discoveries: DiscoveryInput[]): string {
  const items = discoveries.map(({ summary, affects, evidence, proposal }, index) => [
    `#### ${index + 1}. ${summary}`,
    `- **Affects:** ${affects}`,
    `- **Evidence:** ${evidence}`,
    `- **Proposal:** ${proposal}`
  ].join('\n'));
  return items.length ? `${[HEADING, ...items].join('\n\n')}\n\n` : '';
}

/**
 * The lines of the section without its heading, as [start, end). Only the place where it is written counts:
 * summaries and file names in older logs can have line breaks, and so the same headings. With more than one
 * `Net Change`, the last line of the statistics, that place is not certain, and nothing counts.
 */
function findSection(lines: string[]): [number, number] {
  const [netChange, second] = lines.flatMap((line, index) => line.startsWith('- **Net Change:** ') ? [index] : []);
  if (netChange === undefined || second !== undefined) return [0, 0];
  const heading = lines.findIndex((line, index) => index > netChange && line.startsWith('## '));
  if (lines[heading]?.trimEnd() !== HEADING) return [0, 0];
  const next = lines.findIndex((line, index) => index > heading && line.startsWith('## '));
  return [heading + 1, next < 0 ? lines.length : next];
}

/** Takes the section out of a log file. The rest is read without it. */
export function splitDiscoveries(content: string): { discoveries: Discovery[]; rest: string } {
  const lines = content.split('\n');
  const [start, end] = findSection(lines);
  if (!end) return { discoveries: [], rest: content };

  const discoveries: Discovery[] = [];
  for (const line of lines.slice(start, end).map(text => text.trimEnd())) {
    const item = ITEM.exec(line);
    if (item) {
      discoveries.push({ id: item[1], summary: item[2], affects: '', evidence: '', proposal: '' });
      continue;
    }
    const current = discoveries.at(-1);
    const [, key, value] = /^- \*\*(\w+):\*\* (.*)$/.exec(line) ?? [];
    if (!current || !key) continue;
    if (key === 'Affects') current.affects = value;
    else if (key === 'Evidence') current.evidence = value;
    else if (key === 'Proposal') current.proposal = value;
    else if (key === 'Decision') current.decision = DECISIONS.find(decision => decision === value);
    else if (key === 'Decided') current.decidedAt = value;
  }
  for (const discovery of discoveries) {
    if (discovery.decision) continue;
    delete discovery.decision;
    delete discovery.decidedAt;
  }
  return { discoveries, rest: [...lines.slice(0, start - 1), ...lines.slice(end)].join('\n') };
}

/** Writes a decision into the text of a log file and leaves every other line as it is. Null when there is no such discovery. */
export function setDecision(content: string, id: string, decision: DiscoveryDecision, decidedAt: string): string | null {
  const lines = content.split('\n');
  const [start, end] = findSection(lines);
  const heading = lines.findIndex((line, index) => index >= start && index < end && ITEM.exec(line.trimEnd())?.[1] === id);
  if (heading < 0) return null;
  const next = lines.findIndex((line, index) => index > heading && index < end && ITEM.test(line.trimEnd()));
  const item = lines.slice(heading, next < 0 ? end : next).filter(line => !DECISION_LINE.test(line));
  let after = item.length;
  while (item[after - 1].trim() === '') after--;
  const eol = lines[heading].endsWith('\r') ? '\r' : '';
  item.splice(after, 0, `- **Decision:** ${decision}${eol}`, `- **Decided:** ${decidedAt}${eol}`);
  return [...lines.slice(0, heading), ...item, ...lines.slice(next < 0 ? end : next)].join('\n');
}
