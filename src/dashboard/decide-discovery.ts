import { hasCode, UserError } from '../core/errors.js';
import { PathUtils } from '../core/path-utils.js';
import type { Discovery, DiscoveryDecision, DiscoveryInput } from '../types.js';
import { setDecision, splitDiscoveries } from './discoveries.js';
import { ImplementationLogManager } from './implementation-log-manager.js';
import { changeProjectFile, type ProjectFolders, readProjectFile, writeProjectFile } from './project-files.js';

const TEXTS = ['summary', 'affects', 'evidence', 'proposal'] as const;

/**
 * Saves what a person decided in the log file, if `seen` is still its text.
 * The dashboard and the VS Code extension both use this.
 */
export async function decideDiscovery(
  project: ProjectFolders,
  specName: string,
  { logId, id, decision, seen }: { logId: string; id: string; decision: DiscoveryDecision; seen: DiscoveryInput }
): Promise<Discovery | undefined> {
  const logs = new ImplementationLogManager(PathUtils.getSpecPath(project.projectPath, specName), { skipUnreadable: true });
  const path = await logs.findFile(logId);
  if (!path) throw new UserError('Implementation log not found', 404, ['host.discoveryGone']);
  return changeProjectFile(project, path, async () => {
    const { content, version } = await readProjectFile(project, path);
    const current = splitDiscoveries(content).discoveries.find(item => item.id === id);
    if (current && TEXTS.some(key => current[key] !== seen[key])) throw new UserError('This discovery has changed. Nothing was saved.', 412, ['logs.discoveries.changed']);
    const updated = setDecision(content, id, decision, new Date().toISOString());
    if (updated === null) throw new UserError('Discovery not found', 404, ['host.discoveryGone']);
    await writeProjectFile(project, path, updated, { version, mustExist: true });
    return splitDiscoveries(updated).discoveries.find(item => item.id === id);
  }).catch(error => {
    // The spec was archived or the log removed in the meantime
    throw hasCode(error, 'ENOENT') ? new UserError('Implementation log not found', 404, ['host.discoveryGone']) : error;
  });
}
