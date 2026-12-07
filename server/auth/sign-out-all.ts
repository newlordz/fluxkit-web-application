import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, queryAuthoritative } from "../_lib/db.ts"
import { currentUser, revokeAllSessions } from "../_lib/auth.ts"

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})
  if (req.method !== "POST") return json(res, 405, { ok: false, error: "Method not allowed" })

  try {
    const user = await currentUser(req)
    if (!user) return json(res, 401, { ok: false, error: "Sign-in required" })

    await revokeAllSessions(user.id)
    await queryAuthoritative(
      `insert into audit_log (actor_user_id, action, target, metadata) values ($1, 'auth.session.sign_out_all', $1, '{}'::jsonb)`,
      [user.id],
    ).catch(() => {})

    return json(res, 200, { ok: true })
  } catch (err) {
    console.error("Sign-out everywhere failed", err)
    return json(res, 500, { ok: false, error: "Could not sign out every device. Please try again." })
  }
}
