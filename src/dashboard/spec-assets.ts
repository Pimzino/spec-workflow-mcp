import { extname, join } from 'path';
import { readProjectBytes } from '../core/document-file.js';
import { UserError } from '../core/errors.js';
import { PathUtils } from '../core/path-utils.js';
import { getProjectBases } from './project-files.js';
import type { ProjectContext } from './project-manager.js';

/** Only images are served, so this route cannot be used to read other files. */
const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp'
};

/** SVG files can carry scripts. This keeps them from running, even when the image is opened in its own tab. */
export const SPEC_ASSET_CSP = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox";

/** Reads an image that is stored with a spec, such as assets/architecture.svg. */
export async function readSpecAsset(
  project: ProjectContext,
  specName: string,
  assetPath: string,
  archived: boolean
): Promise<{ content: Buffer; contentType: string }> {
  const segments = assetPath.split(/[\\/]+/).filter(segment => segment !== '.');
  if (segments.some(segment => segment === '' || segment === '..' || segment.includes('\0')) || /^[a-zA-Z]:/.test(assetPath)) {
    throw new UserError('Invalid asset path');
  }
  const contentType = CONTENT_TYPES[extname(assetPath).toLowerCase()];
  if (!contentType) throw new UserError('Unsupported asset type', 415);

  try {
    const specDir = await PathUtils.resolveRealPathWithinBases(
      archived ? PathUtils.getArchiveSpecPath(project.projectPath, specName) : PathUtils.getSpecPath(project.projectPath, specName),
      getProjectBases(project)
    );
    const realPath = await PathUtils.resolveRealPathWithinBases(join(specDir, ...segments), [specDir]);
    // A link can have the name of an image and lead to another kind of file
    if (!CONTENT_TYPES[extname(realPath).toLowerCase()]) throw new UserError('Unsupported asset type', 415);
    return { content: await readProjectBytes(realPath), contentType };
  } catch {
    throw new UserError('Asset not found', 404);
  }
}
