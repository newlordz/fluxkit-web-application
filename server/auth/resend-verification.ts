import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, queryAuthoritative } from "../_lib/db.ts"
import { createVerificationCode, requireActiveUser, verificationCooldownSeconds } from "../_lib/auth.ts"
import { sendVerificationEmail, verificationMailConfigured } from "../_lib/mail.ts"

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed" })

  try {
    const user = await requireActiveUser(req)
    if (!user) {
      return json(res, 401, {
        ok: false,
        error: "Sign in to resend the verification email.",
        code: "sign_in_required",
      })
    }
    if (user.email_verified) return json(res, 200, { ok: true, alreadyVerified: true })

    if (!(await verificationMailConfigured())) {
      return json(res, 503, { ok: false, error: "Verification email is not configured. Please contact support." })
    }

    const wait = await verificationCooldownSeconds(user.id)
    if (wait > 0) {
      res.setHeader("Retry-After", String(wait))
      return json(res, 429, { ok: false, error: "A verification email was just sent. Please wait a moment." })
    }

    const code = await createVerificationCode(user.id, user.email)
    try {
      await sendVerificationEmail(user.email, code)
    } catch (mailError) {
      await queryAuthoritative(
        `update email_verifications set used_at = now() where user_id = $1 and used_at is null`,
        [user.id],
      )
      console.error("Verification email failed", mailError)
      return json(res, 502, { ok: false, error: "The verification email could not be sent. Please try again." })
    }
    await queryAuthoritative(
      `insert into audit_log (actor_user_id, action, target, metadata)
       values ($1, 'auth.email.verification_requested', $1, '{}'::jsonb)`,
      [user.id],
    )

    return json(res, 200, { ok: true, message: "Verification code sent. Check your inbox." })
  } catch (err) {
    console.error("Verification resend failed", err)
    return json(res, 500, { ok: false, error: "Verification is temporarily unavailable. Please try again." })
  }
}
