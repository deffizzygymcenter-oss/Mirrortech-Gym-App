import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { setBaseUrl, setAuthTokenGetter } from "@workspace/api-client-react";

setAuthTokenGetter(() => localStorage.getItem("deffizzy_token"));

function resolveApiUrl(): string | undefined {
    const envUrl = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "");
    if (envUrl) return envUrl;

    // Hosted builds use the same-origin /api proxy configured by Vercel.
    // Gym-PC and local builds supply VITE_API_URL explicitly.
    return undefined;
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

