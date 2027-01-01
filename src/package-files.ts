// The build packs the server into files that are all directly in dist/, so a path relative to another
// source file is wrong there. This file is directly in src/, which makes its paths right in both.

/** A file next to the code, such as a template. */
export const ownFile = (path: string) => new URL(path, import.meta.url);

/** A file at the top of the package, such as package.json. */
export const packageFile = (path: string) => new URL(`../${path}`, import.meta.url);
