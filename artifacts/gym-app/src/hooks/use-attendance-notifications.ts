import { useEffect, useRef, useState, useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { getBaseUrl, getListAttendanceQueryKey } from "@workspace/api-client-react";

interface AttendanceRecord {
  id: string;
  timestamp: string;
  employeeNo: string;
  name: string;
  direction: string;
  deviceName: string;
  membershipStatus: string;
  credentialType: string;
}

interface SSEEvent {
  type: "connected" | "heartbeat" | "record" | "deny" | "restore";
  record?: AttendanceRecord;
}

export function useAttendanceNotifications() {
  const queryClient = useQueryClient();
  const readyRef = useRef(false);
  const [liveCount, setLiveCount] = useState(0);

  const resetCount = useCallback(() => setLiveCount(0), []);

  useEffect(() => {
    readyRef.current = false;

    const apiBase = getBaseUrl() ?? "";
    const sse = new EventSource(`${apiBase}/api/attendance/stream`);

    const readyTimer = setTimeout(() => {
      readyRef.current = true;
    }, 2000);

    sse.onmessage = (e: MessageEvent) => {
      try {
        const event: SSEEvent = JSON.parse(e.data as string);

        if (event.type === "connected" || event.type === "heartbeat") return;

        if (event.type === "record" && event.record) {
          if (!readyRef.current) return;

          const rec = event.record;
          const name = rec.name || rec.employeeNo || "Unknown Member";
          const time = new Date(rec.timestamp).toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          });
          const door = rec.deviceName || "Door";
          const isExpired = rec.membershipStatus === "expired";
          const isEntry = rec.direction === "entry";

          if (isExpired) {
            toast.error(`Expired — ${name}`, {
              description: `${door} · ${time} · Membership expired`,
              duration: 8000,
            });
          } else if (isEntry) {
            toast.success(`Entry — ${name}`, {
              description: `${door} · ${time}`,
              duration: 5000,
            });
          } else {
            toast(`Exit — ${name}`, {
              description: `${door} · ${time}`,
              duration: 4000,
            });
          }

          setLiveCount((c) => c + 1);

          queryClient.invalidateQueries({
            queryKey: getListAttendanceQueryKey(),
          });
        }
      } catch {
      }
    };

    return () => {
      clearTimeout(readyTimer);
      sse.close();
    };
  }, [queryClient]);

  return { liveCount, resetCount };
}
