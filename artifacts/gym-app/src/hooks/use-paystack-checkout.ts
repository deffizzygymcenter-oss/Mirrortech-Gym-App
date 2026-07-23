/**
 * usePaystackCheckout — reusable hook that drives the full Paystack popup flow.
 *
 * Usage:
 *   const { checkout, loading, error } = usePaystackCheckout();
 *   await checkout({ itemName: "Monthly Premium", amount: 150, customerEmail: "k@example.com" });
 *
 * Flow:
 *   1. POST /api/paystack/initialize  → { accessCode, reference, publicKey }
 *   2. Load Paystack inline JS (https://js.paystack.co/v2/inline.js) dynamically
 *   3. Open Paystack popup via PaystackPop.resumeTransaction(accessCode)
 *   4. On popup success → POST /api/paystack/verify → { success, reference }
 *   5. Resolves with { reference, channel, amount }
 *
 * Requires the staff auth token in localStorage under "deffizzy_token".
 */

import { useState, useCallback } from "react";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

declare global {
  interface Window {
    PaystackPop?: {
      resumeTransaction: (
        accessCode: string,
        callbacks: {
          onSuccess: (transaction: { reference: string; status: string }) => void;
          onCancel: () => void;
          onLoad?: (response: unknown) => void;
        },
      ) => void;
    };
  }
}

export interface CheckoutParams {
  itemType?: string;      // "membership" | "day_pass" | "merchandise" | "subscription"
  itemName: string;
  amount: number;         // GHS (whole cedis — not pesewas)
  customerEmail: string;
  customerPhone?: string;
  memberId?: string;
  packageName?: string;
}

export interface CheckoutResult {
  reference: string;
  channel: string;
  amount: number;         // GHS as returned by verify
}

/** Dynamically load the Paystack inline JS SDK (cached — won't double-load). */
function loadPaystackScript(): Promise<void> {
  if (window.PaystackPop) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.getElementById("paystack-inline-js");
    if (existing) {
      // Script tag exists but PaystackPop not yet ready — wait for load
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", reject);
      return;
    }
    const script = document.createElement("script");
    script.id = "paystack-inline-js";
    script.src = "https://js.paystack.co/v2/inline.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Paystack inline JS"));
    document.head.appendChild(script);
  });
}

export function usePaystackCheckout() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getToken = (): string | null => localStorage.getItem("deffizzy_token");

  const authHeaders = (): Record<string, string> => {
    const t = getToken();
    return t ? { Authorization: `Bearer ${t}` } : {};
  };

  const checkout = useCallback(async (params: CheckoutParams): Promise<CheckoutResult> => {
    setLoading(true);
    setError(null);

    try {
      // Step 1 — Initialize
      const initRes = await fetch(`${BASE}/api/paystack/initialize`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({
          itemType: params.itemType ?? "one_time",
          itemName: params.itemName,
          amount: params.amount,
          customerEmail: params.customerEmail,
          customerPhone: params.customerPhone ?? "",
          memberId: params.memberId,
          packageName: params.packageName ?? "",
        }),
      });

      if (!initRes.ok) {
        const d = (await initRes.json()) as { error?: string };
        throw new Error(d.error ?? "Failed to initialize payment");
      }

      const { accessCode, reference } = (await initRes.json()) as {
        accessCode: string;
        reference: string;
        publicKey: string;
      };

      // Step 2 — Load Paystack SDK
      await loadPaystackScript();

      if (!window.PaystackPop) {
        throw new Error("Paystack SDK failed to load");
      }

      // Step 3 — Open popup
      const transaction = await new Promise<{ reference: string; status: string }>(
        (resolve, reject) => {
          window.PaystackPop!.resumeTransaction(accessCode, {
            onSuccess: (tx) => resolve(tx),
            onCancel: () => reject(new Error("Payment was cancelled")),
          });
        },
      );

      if (transaction.status !== "success" && !transaction.reference) {
        throw new Error("Payment did not complete successfully");
      }

      // Step 4 — Verify on backend
      const verifyRes = await fetch(`${BASE}/api/paystack/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify({ reference: transaction.reference ?? reference }),
      });

      if (!verifyRes.ok) {
        const d = (await verifyRes.json()) as { error?: string };
        throw new Error(d.error ?? "Payment verification failed");
      }

      const verified = (await verifyRes.json()) as {
        success: boolean;
        reference: string;
        channel: string;
        amount: number;
      };

      return {
        reference: verified.reference,
        channel: verified.channel ?? "paystack",
        amount: verified.amount ?? params.amount,
      };
    } catch (err) {
      const msg = (err as Error).message ?? "Payment failed";
      setError(msg);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  return { checkout, loading, error, clearError: () => setError(null) };
}
