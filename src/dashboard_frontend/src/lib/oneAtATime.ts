/**
 * Runs a task one at a time. Asked while it runs, it runs once more afterwards, however often it was asked:
 * the answer on its way may be older than the reason to ask again.
 */
export function oneAtATime(task: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | undefined;
  let next: Promise<void> | undefined;
  const run = (): Promise<void> => {
    if (running) return (next ??= running.then(run));
    return (running = task().finally(() => (running = next = undefined)));
  };
  return run;
}
