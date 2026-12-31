// Loaded into a dashboard with NODE_OPTIONS. On SIGUSR2 its clock moves 11 minutes ahead.
process.on('SIGUSR2', () => {
  const now = Date.now;
  Date.now = () => now() + 11 * 60 * 1000;
});
