import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { backendConfigured, createServiceClient } from "@/lib/supabase/admin";

/** Per-endpoint budgets (fixed windows). Generous for real shoppers, hostile to scripts. */
export const LIMITS = {
  upload: { windowSec: 600, max: 30 },
  order: { windowSec: 3600, max: 10 },
  login: { windowSec: 600, max: 10 },
  suggestion: { windowSec: 3600, max: 5 },
} as const;

// Separate coarse ceiling for a shared egress IP, not the normal shopper quota.
const ORDER_IP_MAX = 120;

type Bucket = keyof typeof LIMITS;

export const RATE_LIMITED_MESSAGE = "محاولات كتير في وقت قصير. استنى شوية وجرّب تاني.";

async function clientId(): Promise<string> {
  const h = await headers();
  // On Vercel the platform sets x-forwarded-for, so the first hop is the real client address.
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
}

/**
 * Returns true when the caller may proceed. Backed by the `hit_rate_limit` SQL function.
 * Fails OPEN: if the limiter itself is unavailable a customer must still be able to order.
 */
async function checkLimit(key: string, windowSec: number, max: number): Promise<boolean> {
  try {
    const { data, error } = await createServiceClient().rpc("hit_rate_limit", {
      p_key: key,
      p_window_seconds: windowSec,
      p_max: max,
    });
    if (error) {
      console.error("rate limit check failed", error.message);
      return true;
    }
    return data !== false;
  } catch (e) {
    console.error("rate limit check failed", e instanceof Error ? e.message : e);
    return true;
  }
}

export async function allow(...args: [bucket: Exclude<Bucket, "order">] | [bucket: "order", normalizedPhone: string]): Promise<boolean> {
  if (!backendConfigured()) return true;
  const [bucket, normalizedPhone] = args;
  const { windowSec, max } = LIMITS[bucket];
  try {
    const ip = await clientId();
    if (bucket !== "order") return await checkLimit(`${bucket}:${ip}`, windowSec, max);

    // Keep the IP backstop, but don't combine every request whose IP is unavailable.
    if (ip && ip !== "unknown" && !(await checkLimit(`order-ip:${ip}`, windowSec, ORDER_IP_MAX))) return false;

    // The existing server-only secret is configured whenever the limiter runs.
    // Key the digest so the counter table does not expose searchable phone numbers.
    const secret = process.env.SUPABASE_SECRET_KEY;
    if (!secret) return true;
    const digest = createHmac("sha256", secret).update(`order-phone:${normalizedPhone}`).digest("hex");
    return await checkLimit(`order-phone:${digest}`, windowSec, max);
  } catch (e) {
    console.error("rate limit check failed", e instanceof Error ? e.message : e);
    return true;
  }
}
