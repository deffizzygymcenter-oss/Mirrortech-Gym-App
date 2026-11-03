const localSyncApiOrigin =
  import.meta.env.VITE_LOCAL_SYNC_MODE === "true" ? "" : "http://127.0.0.1:18081";

export function localSyncUrl(path: string): string {
  return `${localSyncApiOrigin}/api${path}`;
}

export function localSyncAuthHeaders(token: string | null): HeadersInit {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export interface LocalMemberSyncResult {
  success: boolean;
  error?: string;
  synced: number;
  total: number;
  results: Array<{
    deviceId: string;
    deviceName: string;
    userPush: boolean;
    cardPush?: boolean;
    facePush?: boolean;
    error?: string;
  }>;
}

export async function pushMemberToLocalTerminal(
  memberId: string,
  token: string | null,
  useMemberProfilePhoto: boolean,
): Promise<LocalMemberSyncResult> {
  let response: Response;
  try {
    response = await fetch(
      localSyncUrl(`/hik/members/${encodeURIComponent(memberId)}/sync-to-devices`),
      {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...localSyncAuthHeaders(token),
      },
      body: JSON.stringify(
        useMemberProfilePhoto ? { facePhotoSource: "member-profile" } : {},
      ),
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "Failed to fetch" || message === "NetworkError when attempting to fetch resource.") {
      throw new Error(
        "The local sync helper is unreachable. Open the gym app on the front-desk PC while its local sync service is running.",
      );
    }
    throw error;
  }
  const result = await response.json().catch(() => ({})) as Partial<LocalMemberSyncResult>;
  if (!response.ok || result.success !== true) {
    throw new Error(result.error || `Local member push failed (${response.status}).`);
  }
  return result as LocalMemberSyncResult;
}
