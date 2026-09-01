import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import type { AuthUser, TabKey, UserPermissions } from "@/lib/permissions";
import { canView, canEdit, canManage } from "@/lib/permissions";

const TOKEN_KEY = "deffizzy_token";
const localSyncMode = import.meta.env.VITE_LOCAL_SYNC_MODE === "true";

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<AuthUser>;
  logout: () => void;
  canView: (tab: TabKey) => boolean;
  canEdit: (tab: TabKey) => boolean;
  canManage: (tab: TabKey) => boolean;
  permissions: UserPermissions;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [loading, setLoading] = useState(true);

  /* Verify token on mount */
  useEffect(() => {
    const stored = localStorage.getItem(TOKEN_KEY);
    if (!stored) { setLoading(false); return; }

    fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${stored}` },
    })
      .then((r) => r.ok ? r.json() : Promise.reject())
      .then((data: AuthUser) => {
        setUser(data);
        setToken(stored);
      })
      .catch(() => {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (username: string, password: string): Promise<AuthUser> => {
    let res: Response;
    try {
      res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
    } catch (networkErr) {
      throw new Error(
        localSyncMode
          ? "Cannot reach the local sync service. Check that the front-desk service is running."
          : "Cannot reach the API server. Check that the production API is running."
      );
    }

    // If we got HTML back (API URL wrong / service returning error page), surface it clearly
    const contentType = res.headers.get("content-type") ?? "";
    if (!contentType.includes("application/json")) {
      throw new Error(
        `API returned HTML instead of JSON (status ${res.status}). ` +
        `The API service may be down or the URL is wrong. ` +
        (localSyncMode
          ? `Check that the local sync service is running.`
          : `Check that the production API is running.`)
      );
    }

    if (!res.ok) {
      const err = (await res.json()) as { error?: string };
      throw new Error(err.error ?? "Login failed");
    }

    const data = (await res.json()) as { token: string; user: AuthUser };
    localStorage.setItem(TOKEN_KEY, data.token);
    setToken(data.token);
    setUser(data.user);
    /* keep legacy flag so old guards still work during transition */
    localStorage.setItem("deffizzy_auth", "1");
    return data.user;
  }, []);

  const logout = useCallback(() => {
    fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem("deffizzy_auth");
    setToken(null);
    setUser(null);
  }, []);

  const perms: UserPermissions = user?.permissions ?? {};

  const value: AuthContextValue = {
    user,
    token,
    loading,
    login,
    logout,
    permissions: perms,
    canView: (tab) => canView(perms, tab),
    canEdit: (tab) => canEdit(perms, tab),
    canManage: (tab) => canManage(perms, tab),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
