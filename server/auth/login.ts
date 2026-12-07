import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, readBody } from "../_lib/db.ts"
import { authenticatePassword } from "../_lib/auth.ts"
import { serializeEntitlements } from "../_lib/entitlements.ts"
import { sendLoginAlertEmail } from "../_lib/mail.ts"

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed" })

  try {
    const body = await readBody(req, 16 * 1024)
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : ""
    const password = typeof body?.password === "string" ? body.password : ""
    const removeDeviceId =
      typeof body?.removeDeviceId === "string" && /^[0-9a-fA-F-]{16,64}$/.test(body.removeDeviceId.trim())
        ? body.removeDeviceId.trim()
        : undefined
    if (!email || !password) return json(res, 400, { ok: false, error: "Email and password are required" })
    if (email.length > 254 || password.length > 1024) {
      return json(res, 400, { ok: false, error: "Invalid email or password" })
    }

    const result = await authenticatePassword(email, password, req, { removeDeviceId })
    if (result.status === "device_limit") {
      return json(res, 409, {
        ok: false,
        code: "device_limit",
        error:
          "This account is signed in on the maximum of two devices for Pro. Choose a device to replace, or cancel.",
        devices: result.devices,
      })
    }
    if (result.status === "password_reset_required") {
      return json(res, 403, {
        ok: false,
        code: "password_reset_required",
        error: "This account needs a password reset before it can sign in. Use Forgot password to continue.",
      })
    }
    if (result.status === "locked" || result.status === "invalid") {
      return json(res, 401, { ok: false, error: "Invalid email or password" })
    }

    if (result.newDevice) {
      // Never awaited: a slow mailbox must not slow down or fail a sign-in.
      void sendLoginAlertEmail(result.user.email, {
        ip: result.deviceIp || "Unknown address",
        device: result.deviceLabel || "",
        when: new Date(),
      })
    }

    return json(res, 200, {
      ok: true,
      token: result.token,
      expiresAt: result.expiresAt.toISOString(),
      mustResetPassword: result.user.must_reset_password,
      user: {
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        provider: result.user.provider || "email",
        role: result.user.role,
        ...serializeEntitlements(result.user),
        emailVerified: result.user.email_verified === true,
      },
    })
  } catch (err) {
    console.error("Sign-in failed", err)
    return json(res, 500, { ok: false, error: "Sign-in is temporarily unavailable. Please try again." })
  }
}
