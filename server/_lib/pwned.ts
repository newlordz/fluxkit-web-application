import crypto from "node:crypto"

const RANGE_ENDPOINT = "https://api.pwnedpasswords.com/range/"

/**
 * Have I Been Pwned k-anonymity lookup. Only the first five characters of the
 * SHA-1 digest leave this server, so the password itself is never transmitted.
 * A network failure or an unexpected response fails open: a breached-password
 * check must never be the reason sign-up or a password change is unavailable.
 */
export async function isPasswordBreached(password: string): Promise<boolean> {
  if (!password) return false
  try {
    const digest = crypto.createHash("sha1").update(password, "utf8").digest("hex").toUpperCase()
    const prefix = digest.slice(0, 5)
    const suffix = digest.slice(5)
    const response = await fetch(`${RANGE_ENDPOINT}${prefix}`, {
      headers: {
        "Add-Padding": "true",
        "User-Agent": "MasterfilePro-Password-Check",
      },
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) return false
    const body = await response.text()
    return body.split("\n").some((line) => {
      const [hashSuffix] = line.split(":")
      return hashSuffix.trim().toUpperCase() === suffix
    })
  } catch {
    return false
  }
}
