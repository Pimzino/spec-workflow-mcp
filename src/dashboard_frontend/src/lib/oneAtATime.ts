/** Runs a task one at a time. */
export function oneAtATime(task: () => Promise<void>) {
  let running: Promise<void> | undefined;
  let next: Promise<void> | undefined;
  /** Asked while the task runs, it runs once more afterwards, however often it was asked: the answer on its way may be too old. */
  const run = (): Promise<void> => {
    if (running) return (next ??= running.then(run));
    return (running = task().finally(() => (running = next = undefined)));
  };
  /** For news that came another way. Without this, the answer on its way would replace it with something older. */
  const runAgainIfRunning = () => {
    if (running) void run();
  };
  return { run, runAgainIfRunning };
}
