import type { IncomingMessage, ServerResponse } from "node:http"
import { cors, json, readBody } from "../_lib/db.ts"
import {
  PRO_DEVICE_LIMIT,
  listLoginDevices,
  loginDeviceInfo,
  removeLoginDevice,
  requireActiveUser,
} from "../_lib/auth.ts"
import { proIsActive } from "../_lib/entitlements.ts"

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})
  if (req.method !== "GET" && req.method !== "POST") {
    return json(res, 405, { ok: false, error: "Method not allowed" })
  }

  try {
    const user = await requireActiveUser(req)
    if (!user) return json(res, 401, { ok: false, error: "Sign in to manage devices." })

    if (req.method === "GET") {
      const rows = await listLoginDevices(user.id)
      const currentHash = loginDeviceInfo(req).hash
      return json(res, 200, {
        ok: true,
        pro: proIsActive(user),
        limit: PRO_DEVICE_LIMIT,
        devices: rows.map((row) => ({
          id: row.id,
          label: row.device_label || "Unknown device",
          maskedIp: row.masked_ip,
          lastSeenAt: row.last_seen_at,
          current: row.device_hash === currentHash,
        })),
      })
    }

    const body = await readBody(req, 4 * 1024)
    const deviceId = typeof body?.deviceId === "string" ? body.deviceId.trim() : ""
    if (!/^[0-9a-fA-F-]{16,64}$/.test(deviceId)) {
      return json(res, 400, { ok: false, error: "Choose a device to remove." })
    }

    const outcome = await removeLoginDevice(user.id, deviceId, loginDeviceInfo(req).hash)
    if (outcome === "current") {
      return json(res, 400, {
        ok: false,
        error: "That is this device. Use Sign out to end this session instead.",
      })
    }
    if (outcome === "missing") {
      return json(res, 404, { ok: false, error: "That device is no longer on this account." })
    }
    return json(res, 200, { ok: true })
  } catch (err) {
    console.error("Device management failed", err)
    return json(res, 503, { ok: false, error: "Device management is temporarily unavailable." })
  }
}
