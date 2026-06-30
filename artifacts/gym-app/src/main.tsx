import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { setBaseUrl } from "@workspace/api-client-react";

const apiUrl = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, "");

if (apiUrl) {
  setBaseUrl(apiUrl);
  const origFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (typeof input === "string" && input.startsWith("/api/")) {
      input = `${apiUrl}${input}`;
    } else if (input instanceof Request && input.url.startsWith("/api/")) {
      input = new Request(`${apiUrl}${new URL(input.url, location.origin).pathname}${new URL(input.url, location.origin).search}`, input);
    }
    return origFetch(input, init);
  };
}

createRoot(document.getElementById("root")!).render(<App />);
