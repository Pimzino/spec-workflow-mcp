/**
 * Turns an address from an older version into the current one, or returns null when it is already current.
 * Old dashboards used `/#/approvals?id=1`. MCP tools still hand out `/approvals?id=1`.
 */
export function currentUrl(pathname: string, search: string, hash: string): string | null {
  const url = hash.startsWith('#/') ? new URL(hash.slice(1), 'http://local') : new URL(pathname + search, 'http://local');
  const { searchParams: q } = url;
  let next = url.pathname + url.search;
  if (url.pathname === '/approvals') {
    const id = q.get('id');
    next = id ? `/reviews/${encodeURIComponent(id)}` : '/reviews';
  } else if (url.pathname === '/specs/view') {
    const name = q.get('name');
    const doc = q.get('doc');
    next = name ? `/specs/${encodeURIComponent(name)}${doc ? `/${encodeURIComponent(doc)}` : ''}` : '/specs';
  } else if (url.pathname === '/logs' && q.has('search')) {
    q.set('q', q.get('search') ?? '');
    q.delete('search');
    next = `/logs?${q}`;
  }
  return next === pathname + search && !hash.startsWith('#/') ? null : next;
}
