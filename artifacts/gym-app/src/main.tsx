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
  // Local sync must always use the same-origin LAN proxy, even if a
  // production VITE_API_URL is present in the machine environment or .env file.
  if (localSyncMode) return undefined;

  const envUrl = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "");
  if (envUrl) return envUrl;

  if (typeof window === "undefined") return undefined;
  const host = window.location.hostname;
  const isLocal = host === "localhost" || host === "127.0.0.1" || host.endsWith(".replit.dev") || host.endsWith(".repl.co") || host.endsWith(".replit.app");
  if (isLocal) return undefined;

  return "https://deffizzy-api-r9rh.onrender.com";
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
