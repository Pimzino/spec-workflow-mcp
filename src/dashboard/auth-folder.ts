import { existsSync, realpathSync } from 'fs';
import { dirname, isAbsolute, join, relative } from 'path';
import { LOGIN_HELP, StartRefused } from '../core/auth-mode.js';
import { UserError } from '../core/errors.js';
import { getGlobalDir } from '../core/global-dir.js';
import { PathUtils } from '../core/path-utils.js';
import { ProjectRegistry } from '../core/project-registry.js';

/** People, sessions, links and tokens. It also knows the mode, so that losing settings.json never turns a login off. */
export const databasePath = () => join(getGlobalDir(), 'auth.db');

/** The folder with auth.db, without links and in the spelling of the disk. */
const findFolder = () => existsSync(getGlobalDir()) ? realpathSync.native(getGlobalDir()) : getGlobalDir();

function contains(path: string, folder: string): boolean {
  if (!existsSync(path)) return false;
  const way = relative(realpathSync.native(path), folder);
  return !way.startsWith('..') && !isAbsolute(way);
}

/** For a new project. Once it is in the list, the dashboard would not start any more. */
export function checkNewProject(...paths: string[]): void {
  if (existsSync(databasePath()) && paths.some(path => contains(PathUtils.translatePath(path), findFolder()))) {
    throw new UserError(`This folder cannot be a project, because the login of the dashboard is stored in it: ${paths[0]}`);
  }
}

/** An agent or a commit must not get at the people and sessions. */
export async function checkFolder(): Promise<void> {
  const folder = findFolder();
  const refuse = (place: string) => {
    throw new StartRefused(`A login needs a folder that is not in a project, but ${getGlobalDir()} is inside ${place}.
Set SPEC_WORKFLOW_HOME to another folder, here and for every AI tool that starts the server itself.
Help: ${LOGIN_HELP}`);
  };
  for (let parent = folder; ; parent = dirname(parent)) {
    if (existsSync(join(parent, '.git'))) refuse(`the Git repository ${parent}`);
    if (parent === dirname(parent)) break;
  }
  for (const { projectPath, workflowRootPath } of await new ProjectRegistry().getAllProjects()) {
    for (const path of [projectPath, workflowRootPath]) {
      if (contains(PathUtils.translatePath(path), folder)) refuse(`the project ${path}`);
    }
  }
}
