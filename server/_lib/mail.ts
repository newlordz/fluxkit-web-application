import { query, queryAuthoritative } from "./db.ts"

// One fixed row holds the in-app mail configuration. Keeping it in api_keys
// means admins can also see and manage it from the provider vault.
const MAIL_ROW_ID = "resend-mail"
const RESEND_API = "https://api.resend.com"
const CACHE_MS = 30_000

export interface MailConfig {
  apiKey: string
  fromEmail: string
  source: "env" | "database"
}

let cache: { value: MailConfig | null; expiresAt: number } | null = null

export function invalidateMailConfig(): void {
  cache = null
}

/**
 * Env vars still win so deployments configured the old way keep working.
 * Otherwise the admin-saved api_keys row is used, which is what lets mail be
 * switched on from the site instead of the Vercel dashboard.
 */
export async function resolveMailConfig(force = false): Promise<MailConfig | null> {
  const envKey = process.env.RESEND_API_KEY?.trim() || ""
  const envFrom = (
    process.env.BULK_LETTERS_FROM_EMAIL || process.env.PASSWORD_RESET_FROM_EMAIL || ""
  ).trim()
  if (envKey && envFrom) return { apiKey: envKey, fromEmail: envFrom, source: "env" }

  if (!force && cache && cache.expiresAt > Date.now()) return cache.value

  let value: MailConfig | null = null
  try {
    const rows = await query<{ secret: string | null; endpoint: string | null }>(
      `select api_key_secret as secret, endpoint
         from api_keys
        where provider = 'resend' and enabled
        order by priority asc
        limit 1`,
    )
    const apiKey = envKey || rows[0]?.secret?.trim() || ""
    const fromEmail = envFrom || rows[0]?.endpoint?.trim() || ""
    if (apiKey && fromEmail) {
      value = { apiKey, fromEmail, source: envKey ? "env" : "database" }
    }
  } catch {
    value = null
  }

  cache = { value, expiresAt: Date.now() + CACHE_MS }
  return value
}

export async function passwordRecoveryConfigured(): Promise<boolean> {
  return Boolean(await resolveMailConfig())
}

export async function verificationMailConfigured(): Promise<boolean> {
  return Boolean(await resolveMailConfig())
}

export interface ResendCheck {
  ok: boolean
  verifiedDomains: string[]
  testDomain: boolean
  error?: string
}

/**
 * Validates a Resend key and confirms the sender domain is verified before an
 * admin can rely on delivery. Unverified domains make Resend reject every send.
 */
export async function validateResendCredentials(
  apiKey: string,
  fromEmail: string,
): Promise<ResendCheck> {
  let response: Response
  try {
    response = await fetch(`${RESEND_API}/domains`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(8000),
    })
  } catch {
    return {
      ok: false,
      verifiedDomains: [],
      testDomain: false,
      error: "Could not reach Resend. Check the connection and try again.",
    }
  }

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      verifiedDomains: [],
      testDomain: false,
      error: "Resend rejected this API key. Create a full-access key under Resend → API Keys.",
    }
  }
  if (!response.ok) {
    return {
      ok: false,
      verifiedDomains: [],
      testDomain: false,
      error: `Resend returned status ${response.status} while checking the key.`,
    }
  }

  const payload: any = await response.json().catch(() => null)
  const list = Array.isArray(payload?.data) ? payload.data : []
  const verifiedDomains: string[] = list
    .filter((entry: any) => entry?.status === "verified")
    .map((entry: any) => String(entry?.name || "").toLowerCase())
    .filter(Boolean)

  const domain = fromEmail.split("@")[1]?.toLowerCase() || ""
  // Resend's own onboarding@resend.dev only delivers to the account owner, so
  // it is allowed for testing but reported as such.
  const testDomain = domain === "resend.dev"
  if (!testDomain && !verifiedDomains.includes(domain)) {
    return {
      ok: false,
      verifiedDomains,
      testDomain,
      error: verifiedDomains.length
        ? `Resend has not verified ${domain} yet. Verified domains: ${verifiedDomains.join(", ")}.`
        : `No verified sending domain in this Resend account. Verify ${domain} under Resend → Domains first.`,
    }
  }

  return { ok: true, verifiedDomains, testDomain }
}

export async function saveMailConfig(input: {
  apiKey?: string
  fromEmail: string
  enabled?: boolean
}): Promise<MailConfig | null> {
  const fromEmail = input.fromEmail.trim().toLowerCase()
  const submittedKey = input.apiKey?.trim() || ""
  const existing = await query<{ secret: string | null }>(
    `select api_key_secret as secret from api_keys where id = $1`,
    [MAIL_ROW_ID],
  )
  const effectiveKey = submittedKey || existing[0]?.secret?.trim() || ""
  if (!effectiveKey) {
    throw new Error("Paste your Resend API key to turn on email delivery.")
  }

  await queryAuthoritative(
    `insert into api_keys
       (id, name, provider, category, priority, enabled, description, dashboard_url,
        api_key_secret, endpoint, monthly_quota, status, is_free_tier, free_credit_reset_day, updated_at)
     values ($1, 'Mail delivery (Resend)', 'resend', 'mail', 1, $4,
             'Verification, password reset and bulk letter emails', 'https://resend.com/api-keys',
             $2, $3, 0, 'active', false, 1, now())
     on conflict (id) do update set
       api_key_secret = $2,
       endpoint = $3,
       enabled = $4,
       updated_at = now()`,
    [MAIL_ROW_ID, effectiveKey, fromEmail, input.enabled !== false],
  )
  invalidateMailConfig()
  return resolveMailConfig(true)
}

async function requireMailConfig(): Promise<MailConfig> {
  const config = await resolveMailConfig()
  if (!config) throw new Error("Email delivery is not configured")
  return config
}

export interface BulkLetterEmailInput {
  to: string
  subject: string
  replyTo?: string
  senderName?: string
  fileName: string
  pdfBase64: string
}

export async function sendBulkLetterEmail(input: BulkLetterEmailInput): Promise<void> {
  const { apiKey, fromEmail } = await requireMailConfig()

  const senderName = (input.senderName || "").replace(/["<>\r\n]/g, "").trim().slice(0, 80)
  const from = senderName ? `${senderName} <${fromEmail}>` : fromEmail
  const replyTo = (input.replyTo || "").replace(/[\r\n]+/g, "").trim()
  // CR/LF in a header value would let a subject inject additional headers.
  const subject = input.subject.replace(/[\r\n]+/g, " ").trim().slice(0, 150)

  const response = await fetch(`${RESEND_API}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject,
      ...(replyTo ? { reply_to: replyTo } : {}),
      text: "Please find your letter attached as a PDF.",
      html: "<p>Please find your letter attached as a PDF.</p>",
      attachments: [{ filename: input.fileName, content: input.pdfBase64 }],
    }),
    signal: AbortSignal.timeout(12000),
  })
  if (!response.ok) {
    throw new Error(`The mail service rejected this recipient (${response.status})`)
  }
}

export async function sendVerificationEmail(email: string, code: string): Promise<void> {
  const { apiKey, fromEmail } = await requireMailConfig()

  const response = await fetch(`${RESEND_API}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: fromEmail,
      to: [email],
      subject: "Confirm your MasterfilePro email address",
      html: `<p>Your MasterfilePro verification code is <strong>${code}</strong>.</p><p>It expires in 30 minutes. Cloud processing stays locked until you enter it in Workspace settings. If you did not create this account, you can ignore this email.</p>`,
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error("Verification email could not be delivered")
}

export async function sendPasswordResetEmail(email: string, code: string): Promise<void> {
  const { apiKey, fromEmail } = await requireMailConfig()

  const response = await fetch(`${RESEND_API}/emails`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: fromEmail,
      to: [email],
      subject: "Your MasterfilePro password reset code",
      html: `<p>Your MasterfilePro password reset code is <strong>${code}</strong>.</p><p>It expires in 15 minutes. If you did not request this, you can ignore this email.</p>`,
    }),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error("Password recovery email could not be delivered")
}

export interface LoginAlertEmailInput {
  ip: string
  device: string
  when: Date
}

/**
 * Best-effort "new sign-in" notice. Delivery problems are swallowed by
 * sendTransactional: the sign-in itself must never depend on the mailbox.
 */
export async function sendLoginAlertEmail(to: string, input: LoginAlertEmailInput): Promise<boolean> {
  const when = escapeHtml(input.when.toUTCString())
  const device = escapeHtml(input.device.trim() || "An unrecognised browser")
  const ip = escapeHtml(input.ip.trim() || "Unknown address")
  return sendTransactional({
    to,
    subject: "New sign-in to your MasterfilePro account",
    html:
      `<p>A sign-in to your MasterfilePro account was recorded from a device we haven't seen before.</p>` +
      `<p><strong>Time:</strong> ${when}<br /><strong>Device:</strong> ${device}<br /><strong>Network address:</strong> ${ip}</p>` +
      `<p>If this was you, no action is needed. If you don't recognise it, change your password and choose "Sign out of all devices" in Workspace settings.</p>`,
  })
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

/**
 * Transactional signature mail is best-effort: when the mail provider is not
 * configured or rejects the message, the caller still keeps copyable links.
 */
async function sendTransactional(input: { to: string; subject: string; html: string }): Promise<boolean> {
  try {
    const config = await resolveMailConfig()
    if (!config) return false
    const response = await fetch(`${RESEND_API}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: config.fromEmail, to: [input.to], subject: input.subject, html: input.html }),
      signal: AbortSignal.timeout(8000),
    })
    return response.ok
  } catch {
    return false
  }
}

export interface SignRequestEmailInput {
  to: string
  signerName: string
  senderName: string
  documentName: string
  link: string
  expiresAt: string
}

export async function sendSignRequestEmail(input: SignRequestEmailInput): Promise<boolean> {
  const sender = escapeHtml(input.senderName || "A MasterfilePro user")
  const document = escapeHtml(input.documentName)
  const signer = escapeHtml(input.signerName.trim())
  const link = escapeHtml(input.link)
  const expires = escapeHtml(input.expiresAt)
  return sendTransactional({
    to: input.to,
    subject: `${input.senderName || "A MasterfilePro user"} sent you a document to sign`,
    html:
      `<p>Hello${signer ? ` ${signer}` : ""},</p>` +
      `<p>${sender} has asked you to review and sign <strong>${document}</strong>.</p>` +
      `<p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#0f766e;color:#fff;border-radius:8px;text-decoration:none">Review and sign</a></p>` +
      `<p>This link is personal to you and expires on ${expires}. If you were not expecting it, you can ignore this email.</p>`,
  })
}

export interface SignCompleteEmailInput {
  to: string
  documentName: string
  signerNames: string[]
  link: string
}

export async function sendSignCompleteEmail(input: SignCompleteEmailInput): Promise<boolean> {
  const document = escapeHtml(input.documentName)
  const names = escapeHtml(input.signerNames.join(", "))
  const link = escapeHtml(input.link)
  return sendTransactional({
    to: input.to,
    subject: `${input.documentName} is fully signed`,
    html:
      `<p>Good news — <strong>${document}</strong> has been signed by everyone (${names}) and the final copy is ready.</p>` +
      `<p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#0f766e;color:#fff;border-radius:8px;text-decoration:none">Open signed document</a></p>` +
      `<p>The audit page and hash chain were appended at the moment the last signature was received.</p>`,
  })
}
