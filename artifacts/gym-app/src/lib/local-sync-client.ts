const localSyncApiOrigin =
  import.meta.env.VITE_LOCAL_SYNC_MODE === "true" ? "" : "http://127.0.0.1:18081";

export function localSyncUrl(path: string): string {
  return `${localSyncApiOrigin}/api${path}`;
}

export function localSyncAuthHeaders(token: string | null): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {};
}
