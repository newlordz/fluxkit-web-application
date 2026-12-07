import type { ServerResponse } from "node:http"
import { cors, json, readBody, type ApiRequest } from "../server/_lib/db.ts"
import { canonicalAuthSubject } from "../server/_lib/emailPolicy.ts"
import { consumeAuthRateLimit } from "../server/_lib/auth.ts"
import google from "../server/auth/google.ts"
import devices from "../server/auth/devices.ts"
import login from "../server/auth/login.ts"
import password from "../server/auth/password.ts"
import register from "../server/auth/register.ts"
import resetConfirm from "../server/auth/reset-confirm.ts"
import resetRequest from "../server/auth/reset-request.ts"
import resendVerification from "../server/auth/resend-verification.ts"
import session from "../server/auth/session.ts"
import signOutAll from "../server/auth/sign-out-all.ts"
import verifyEmail from "../server/auth/verify-email.ts"

type AuthHandler = (req: ApiRequest, res: ServerResponse) => Promise<unknown>

// The auth routes share one entry point because Vercel Hobby caps a deployment at
// 12 functions; vercel.json rewrites map /api/auth/<action> to ?action=<action>, so
// the public URLs stay unchanged.
const HANDLERS: Record<string, AuthHandler> = {
  devices,
  google,
  login,
  register,
  password,
  "reset-request": resetRequest,
  "reset-confirm": resetConfirm,
  "resend-verification": resendVerification,
  session,
  "sign-out-all": signOutAll,
  "verify-email": verifyEmail,
}

const RATE_LIMITS: Record<string, { limit: number; windowSeconds: number }> = {
  devices: { limit: 20, windowSeconds: 900 },
  google: { limit: 30, windowSeconds: 900 },
  login: { limit: 30, windowSeconds: 900 },
  password: { limit: 10, windowSeconds: 900 },
  register: { limit: 5, windowSeconds: 3600 },
  "reset-request": { limit: 5, windowSeconds: 3600 },
  "reset-confirm": { limit: 20, windowSeconds: 900 },
  "resend-verification": { limit: 5, windowSeconds: 3600 },
  "sign-out-all": { limit: 10, windowSeconds: 900 },
  "verify-email": { limit: 20, windowSeconds: 900 },
}

// These bodies are tiny and name the account being targeted, so the limiter can
// count attempts per account as well as per address. Parsing once here and
// caching it on the request means the route handler reads the same body.
const ACCOUNT_SCOPED_ACTIONS = new Set([
  "login",
  "register",
  "reset-request",
  "reset-confirm",
  "verify-email",
])

async function readRateLimitSubject(req: ApiRequest, action: string): Promise<string> {
  if (!ACCOUNT_SCOPED_ACTIONS.has(action)) return ""
  try {
    const body = await readBody(req, 16 * 1024)
    if (body && typeof body === "object") req.body = body
    if (typeof body?.email !== "string") return ""
    // Tags and Google dots are folded so one inbox cannot open a new bucket.
    return canonicalAuthSubject(body.email).slice(0, 254)
  } catch {
    return ""
  }
}

export default async function handler(req: ApiRequest, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})

  const action =
    new URL(req.url || "/", "http://localhost").searchParams.get("action") || req.query?.action || ""
  const route = HANDLERS[action]
  if (!route) return json(res, 404, { ok: false, error: `Unknown auth action "${action}"` })

  const limit = req.method === "POST" ? RATE_LIMITS[action] : undefined
  if (limit) {
    try {
      const subject = await readRateLimitSubject(req, action)
      const checks = [consumeAuthRateLimit(req, action, limit.limit, limit.windowSeconds)]
      if (subject) {
        checks.push(consumeAuthRateLimit(req, action, limit.limit, limit.windowSeconds, subject))
      }
      const results = await Promise.all(checks)
      const blocked = results.find((result) => !result.allowed)
      if (blocked) {
        res.setHeader("Retry-After", String(blocked.retryAfterSeconds))
        return json(res, 429, { ok: false, error: "Too many attempts. Please try again later." })
      }
    } catch (err) {
      console.error("Authentication rate limit check failed", err)
      return json(res, 503, { ok: false, error: "Authentication is temporarily unavailable. Please try again." })
    }
  }

  return route(req, res)
}
