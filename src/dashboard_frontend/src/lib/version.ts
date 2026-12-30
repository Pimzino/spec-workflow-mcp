/** True only when `latest` is a higher release than `running`. Unknown or odd versions never count as an update. */
export function isNewer(latest: string | null | undefined, running: string | undefined): boolean {
  const parse = (v?: string | null) => /^v?(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(v ?? '');
  const a = parse(latest);
  const b = parse(running);
  if (!a || !b) return false;
  for (let i = 1; i <= 3; i++) {
    const diff = Number(a[i]) - Number(b[i]);
    if (diff) return diff > 0;
  }
  return Boolean(b[4]) && !a[4];
}
