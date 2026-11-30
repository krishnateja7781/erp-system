/**
 * Returns `next` as a same-origin path, or '/' if it would leave the site.
 *
 * A prefix check is not enough: browsers treat '\' as '/', so '/\evil.com' (or
 * '/\t/evil.com') becomes '//evil.com', another host. Resolving the value the
 * way the browser will and comparing origins catches every such form.
 */
export function safeNextPath(next: string | null | undefined, origin: string): string {
  if (!next || !next.startsWith('/')) return '/';
  try {
    const resolved = new URL(next, origin);
    if (resolved.origin !== new URL(origin).origin) return '/';
    return resolved.pathname + resolved.search + resolved.hash;
  } catch {
    return '/';
  }
}
