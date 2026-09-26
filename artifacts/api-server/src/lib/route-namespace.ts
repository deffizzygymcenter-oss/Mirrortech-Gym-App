export function isInRouteNamespace(pathname: string, namespace: string): boolean {
  return pathname === namespace || pathname.startsWith(`${namespace}/`);
}