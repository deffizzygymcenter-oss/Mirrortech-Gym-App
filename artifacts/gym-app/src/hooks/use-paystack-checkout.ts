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
  /** GHS (whole cedis). For staff-authenticated or anonymous flows only.
   *  Ignored when renewalIntentToken is provided — price comes from the token. */
  amount?: number;
  customerEmail: string;
  customerPhone?: string;
  /** Staff-only: link payment to an existing member record directly. */
  memberId?: string;
  /** Staff-only: named package — server looks up real price from DB. */
  packageName?: string;
  /** Public renewal flow: server-signed token from POST /paystack/renewal-intent.
   *  When present, memberId/packageName/amount are derived from the token instead. */
  renewalIntentToken?: string;
  /** New-member registration flow: server-signed token from POST /paystack/registration-intent.
   *  When present, applicationId/packageName/amount are derived from the token instead. */
  registrationIntentToken?: string;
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
      const initBody: Record<string, unknown> = {
        itemType: params.itemType ?? "one_time",
        itemName: params.itemName,
        customerEmail: params.customerEmail,
        customerPhone: params.customerPhone ?? "",
      };
      if (params.registrationIntentToken) {
        // New-registration path — server derives applicationId/amount from the signed token
        initBody.registrationIntentToken = params.registrationIntentToken;
      } else if (params.renewalIntentToken) {
        // Public renewal path — server derives memberId/amount from the signed token
        initBody.renewalIntentToken = params.renewalIntentToken;
      } else {
        // Staff path — authenticated, may supply memberId + package + amount
        if (params.memberId)    initBody.memberId    = params.memberId;
        if (params.packageName) initBody.packageName = params.packageName;
        if (params.amount != null) initBody.amount   = params.amount;
      }

      const initRes = await fetch(`${BASE}/api/paystack/initialize`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders() },
        body: JSON.stringify(initBody),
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

      // Step 4 — Verify on backend (with polling for in-flight concurrent processing)
      const finalRef = transaction.reference ?? reference;

      /** Call /verify once and return the response body + status. */
      async function callVerify(): Promise<{ status: number; body: Record<string, unknown> }> {
        const r = await fetch(`${BASE}/api/paystack/verify`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...authHeaders() },
          body: JSON.stringify({ reference: finalRef }),
        });
        const body = (await r.json()) as Record<string, unknown>;
        return { status: r.status, body };
      }

      /** Wait ms milliseconds. */
      const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));

      // Poll up to MAX_ATTEMPTS times if backend returns 202 (still processing).
      // A concurrent webhook call may be mid-flight; give it time to commit.
      const MAX_ATTEMPTS = 5;
      const POLL_DELAY_MS = 2000;
      let lastBody: Record<string, unknown> = {};
      let lastStatus = 0;

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        const { status, body } = await callVerify();
        lastBody = body;
        lastStatus = status;

        if (status === 202) {
          // Backend says "processing" — wait and retry
          if (attempt < MAX_ATTEMPTS) {
            await sleep(POLL_DELAY_MS);
            continue;
          }
          // Exhausted retries
          throw new Error(
            "Your payment is being processed. Please wait a moment and refresh this page, " +
            "or visit the front desk to confirm your renewal.",
          );
        }

        if (status === 402) {
          throw new Error((body.error as string) ?? "Payment amount mismatch. Please contact the front desk.");
        }

        if (!body.success) {
          throw new Error((body.error as string) ?? "Payment verification failed");
        }

        // Successful finalized response
        return {
          reference: (body.reference as string) ?? finalRef,
          channel: (body.channel as string) ?? "paystack",
          amount: (body.amount as number) ?? (params.amount ?? 0),
        };
      }

      // Should be unreachable, but satisfy TS
      throw new Error((lastBody.error as string) ?? "Payment verification timed out. Please contact the front desk.");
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
