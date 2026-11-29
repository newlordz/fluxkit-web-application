import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, readBody } from "../_lib/db.ts"
import { verifyEmailWithCode } from "../_lib/auth.ts"

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed" })

  try {
    const body = await readBody(req, 16 * 1024)
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : ""
    const code = typeof body?.code === "string" ? body.code.trim() : ""
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return json(res, 400, { ok: false, error: "Please enter a valid email address." })
    }
    if (!/^\d{6}$/.test(code)) {
      return json(res, 400, { ok: false, error: "Enter the 6-digit code from the email.", code: "invalid_verification_code" })
    }

    const result = await verifyEmailWithCode(email, code)
    if (!result.ok) {
      return json(res, 400, { ok: false, error: result.error, code: "invalid_verification_code" })
    }
    return json(res, 200, { ok: true, message: "Email verified. Cloud processing is now available." })
  } catch (err) {
    console.error("Email verification failed", err)
    return json(res, 500, { ok: false, error: "Verification is temporarily unavailable. Please try again." })
  }
}
