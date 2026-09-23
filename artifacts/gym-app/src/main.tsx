import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { setBaseUrl, setAuthTokenGetter } from "@workspace/api-client-react";

setAuthTokenGetter(() => localStorage.getItem("deffizzy_token"));

const initialTheme = localStorage.getItem("deffizzy_theme") === "light" ? "light" : "dark";
document.documentElement.classList.add(initialTheme);
document.documentElement.style.colorScheme = initialTheme;

const localSyncMode = import.meta.env.VITE_LOCAL_SYNC_MODE === "true";

function resolveApiUrl(): string | undefined {
  // Hosted builds must use the same-origin Vercel /api rewrite. This keeps
  // bearer-authenticated generated hooks and direct fetches on one origin and
  // prevents CORS or hostname drift from breaking every member-dependent tab.
  // Local sync also uses its same-origin LAN proxy.
  if (localSyncMode || !import.meta.env.DEV) return undefined;

  const envUrl = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "");
  return envUrl || undefined;
}

const apiUrl = resolveApiUrl();

if (apiUrl) {
  setBaseUrl(apiUrl);
  const origFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith("/api/")) {
      input = `${apiUrl}${input}`;
    } else if (input instanceof Request && input.url.startsWith("/api/")) {
      const u = new URL(input.url, location.origin);
      input = new Request(`${apiUrl}${u.pathname}${u.search}`, input);
    }
    return origFetch(input, init);
  };
}

createRoot(document.getElementById("root")!).render(<App />);
