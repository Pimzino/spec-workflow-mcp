/** Task changes made in this window. They need no notification, the person who made them is looking. */
const recent = new Map<string, number>();
const WINDOW_MS = 5_000;

export const markOwnChange = (projectId: string, specName: string) => void recent.set(`${projectId}:${specName}`, Date.now());
export const isOwnChange = (projectId: string, specName: string) => Date.now() - (recent.get(`${projectId}:${specName}`) ?? 0) < WINDOW_MS;
