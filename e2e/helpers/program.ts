import { join } from 'node:path';

/** The built program. Set PACKAGE_DIR to test the unpacked npm package, which has no other packages around it. */
export const DIST = join(process.env.PACKAGE_DIR ?? join(import.meta.dirname, '..', '..'), 'dist');
