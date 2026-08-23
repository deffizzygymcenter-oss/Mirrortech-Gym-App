/**
 * Thin fetch-based wrapper around the Paystack REST API.
 * Docs: https://paystack.com/docs/api
 *
 * All monetary amounts are in the smallest currency unit: pesewas (GHS × 100).
 * e.g. GH₵50 → 5000 pesewas
 *
 * Requires env vars:
 *   PAYSTACK_SECRET_KEY   — sk_live_... or sk_test_...
 *   PAYSTACK_PUBLIC_KEY   — pk_live_... or pk_test_... (used by frontend)
 */

import crypto from "crypto";

const BASE = "https://api.paystack.co";

function secretKey(): string {
  return process.env.PAYSTACK_SECRET_KEY ?? "";
}

export function isPaystackConfigured(): boolean {
  return !!process.env.PAYSTACK_SECRET_KEY && !!process.env.PAYSTACK_PUBLIC_KEY;
}

async function paystackFetch<T>(
  path: string,
  opts: RequestInit = {},
): Promise<T> {
  const key = secretKey();
  if (!key) throw new Error("PAYSTACK_SECRET_KEY is not configured");

  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...(opts.headers ?? {}),
    },
  });

  const data = (await res.json()) as { status: boolean; message?: string; data?: unknown };
  if (!data.status) {
    throw new Error(data.message ?? `Paystack API error on ${path}`);
  }
  return data.data as T;
}

/* ── Transaction ─────────────────────────────────────────────────────────── */

export interface InitTxResult {
  authorization_url: string;
  access_code: string;
  reference: string;
}

export async function initializeTransaction(params: {
  email: string;
  amount: number;       // pesewas
  reference: string;
  metadata?: Record<string, unknown>;
  channels?: string[];  // e.g. ["card","mobile_money","bank"]
  plan?: string;        // plan_code — when supplied Paystack auto-creates a subscription after the first charge
}): Promise<InitTxResult> {
  return paystackFetch<InitTxResult>("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email: params.email,
      amount: params.amount,
      reference: params.reference,
      ...(params.metadata ? { metadata: params.metadata } : {}),
      channels: params.channels ?? ["card", "mobile_money", "bank", "ussd"],
      currency: "GHS",
      ...(params.plan ? { plan: params.plan } : {}),
    }),
  });
}

export interface PaystackTransaction {
  id: number;
  status: string;          // "success" | "failed" | "abandoned"
  reference: string;
  amount: number;          // pesewas
  currency: string;
  channel: string;
  customer: { id: number; email: string; phone?: string };
  metadata?: Record<string, unknown>;
  paid_at?: string;
  fees?: number;
}

export async function verifyTransaction(reference: string): Promise<PaystackTransaction> {
  return paystackFetch<PaystackTransaction>(`/transaction/verify/${encodeURIComponent(reference)}`);
}

/* ── Plans (for recurring subscriptions) ────────────────────────────────── */

export interface PaystackPlan {
  id: number;
  plan_code: string;
  name: string;
  amount: number;
  interval: string;
}

/** Create a plan if it doesn't exist; fetch by plan_code if it does. */
export async function createOrFetchPlan(params: {
  name: string;
  interval: "monthly" | "annually" | "weekly" | "quarterly" | "biannually";
  amount: number; // pesewas
}): Promise<PaystackPlan> {
  return paystackFetch<PaystackPlan>("/plan", {
    method: "POST",
    body: JSON.stringify({
      name: params.name,
      interval: params.interval,
      amount: params.amount,
      currency: "GHS",
    }),
  });
}

export async function listPlans(): Promise<PaystackPlan[]> {
  const data = await paystackFetch<PaystackPlan[]>("/plan?perPage=50");
  return Array.isArray(data) ? data : [];
}

/* ── Subscriptions ───────────────────────────────────────────────────────── */

export interface PaystackSubscription {
  id: number;
  subscription_code: string;
  status: string;
  email_token: string;          // used to cancel via /subscription/disable
  plan: { plan_code: string; name: string; amount: number; interval: string };
  customer: { email: string; customer_code: string };
  next_payment_date?: string;
  createdAt?: string;
  amount?: number;
}

export async function createSubscription(params: {
  customer: string; // customer email or customer_code
  plan: string;     // plan_code
  start_date?: string; // ISO date (optional)
}): Promise<PaystackSubscription> {
  return paystackFetch<PaystackSubscription>("/subscription", {
    method: "POST",
    body: JSON.stringify({
      customer: params.customer,
      plan: params.plan,
      ...(params.start_date ? { start_date: params.start_date } : {}),
    }),
  });
}

export async function fetchSubscription(subscriptionCode: string): Promise<PaystackSubscription> {
  return paystackFetch<PaystackSubscription>(`/subscription/${subscriptionCode}`);
}

export async function cancelSubscription(subscriptionCode: string, token: string): Promise<void> {
  await paystackFetch<unknown>("/subscription/disable", {
    method: "POST",
    body: JSON.stringify({ code: subscriptionCode, token }),
  });
}

/* ── Webhook signature verification ─────────────────────────────────────── */

/**
 * Verify the x-paystack-signature header using HMAC-SHA512.
 * Call this with the raw request body (Buffer or string) and the header value.
 * Returns true when the signature matches.
 */
export function verifyWebhookSignature(rawBody: Buffer | string, signature: string): boolean {
  const key = secretKey();
  if (!key) return false;
  const hash = crypto
    .createHmac("sha512", key)
    .update(typeof rawBody === "string" ? rawBody : rawBody)
    .digest("hex");
  return hash === signature;
}
