import type { ServerResponse } from "node:http"
import { createHmac, timingSafeEqual } from "node:crypto"
import { cors, json, queryAuthoritative, readBody, transact, type ApiRequest } from "../server/_lib/db.ts"
import { getGatewayConfig } from "../server/_lib/providers.ts"
import { requireActiveUser } from "../server/_lib/auth.ts"
import { serializeEntitlements } from "../server/_lib/entitlements.ts"

async function paystackSecret(): Promise<string> {
  const { secretKey } = await getGatewayConfig("paystack", ["PAYSTACK_SECRET_KEY"])
  return secretKey
}

const CURRENCY_RATES = { USD: 1, GHS: 11.78, NGN: 1500 } as const
type PaystackCurrency = keyof typeof CURRENCY_RATES

type PaystackUser = {
  id: string
  email: string
  name: string
  role: "admin" | "sub-admin" | "user"
  subscription_tier: "standard" | "pro"
  pro_status: "none" | "pending" | "active"
  pro_expires_at: string | Date | null
  unlocked_tools: string[]
  unlock_expires_at: Record<string, string>
}

type VerificationOutcome =
  | { status: "already-processed" }
  | { status: "unavailable" }
  | { status: "not-found" }
  | { status: "success"; user?: PaystackUser }

// A checkout started for one price and confirmed for another is the whole difference
// between a subscription and a gift, so the number is read from the stored plan rather
// than from the request that asks to be charged.
async function storedPlanPrice(toolKey: string): Promise<number | null> {
  if (toolKey === "pro-monthly") return 19
  if (toolKey === "pro-yearly") return 190
  const rows = await queryAuthoritative<{ price: number | string }>(
    `select price from tools where key = $1 limit 1`,
    [toolKey],
  )
  if (!rows.length) return null
  const price = Number(rows[0].price)
  return Number.isFinite(price) ? price : null
}

const PRO_PLANS = new Set(["pro-monthly", "pro-yearly"])

// Settling is shared by the browser return and the webhook: both paths see the same
// already-successful payment, so the second one must be a no-op rather than a refund
// of entitlements. `userId` is null only on the webhook path, which trusts the stored row.
async function settlePayment(
  reference: string,
  userId: string | null,
  chargeAmount: number,
  chargeCurrency: string,
  customerEmail: string,
): Promise<VerificationOutcome> {
  return transact(async (sql): Promise<VerificationOutcome> => {
    const [locked] = await sql<{
      user_id: string | null
      email: string | null
      amount: number | string
      currency: string
      tool: string | null
      status: string
      metadata: Record<string, unknown> | null
    }>(
      `select user_id, email, amount, currency, tool, status, metadata from payments
        where reference = $1${userId ? " and user_id = $2" : ""} for update`,
      userId ? [reference, userId] : [reference],
    )
    if (!locked) return { status: "not-found" }
    if (locked.status === "success") return { status: "already-processed" }

    const expectedAmount = Math.round(Number(locked.amount) * 100)
    const matchesCharge =
      chargeAmount === expectedAmount &&
      chargeCurrency.toUpperCase() === String(locked.currency || "").toUpperCase() &&
      customerEmail.toLowerCase() === String(locked.email || "").toLowerCase()
    if (!matchesCharge) {
      await sql(
        `update payments set status = 'failed', metadata = metadata || $2::jsonb, updated_at = now()
          where reference = $1 and status <> 'success'`,
        [reference, JSON.stringify({ verified: true })],
      )
      return { status: "not-found" }
    }

    const tool = locked.tool || ""
    let ownerId = locked.user_id
    if (!ownerId) {
      const [owner] = await sql<{ id: string }>(
        `select id from users where lower(email::text) = lower($1) limit 1`,
        [locked.email || ""],
      )
      if (!owner) return { status: "unavailable" }
      ownerId = owner.id
      await sql(`update payments set user_id = $2, updated_at = now() where reference = $1`, [reference, ownerId])
    }

    if (PRO_PLANS.has(tool)) {
      // Renewing before the end of a cycle extends from the paid-through date
      // rather than from today, so no prepaid time is lost.
      const proInterval = tool === "pro-yearly" ? "365 days" : "30 days"
      await sql(
        `update users set subscription_tier = 'pro', pro_status = 'active',
               pro_expires_at = greatest(now(), coalesce(pro_expires_at, now())) + $2::interval,
               updated_at = now()
         where id = $1`,
        [ownerId, proInterval],
      )
    } else if (tool) {
      const [plan] = await sql<{ price: number | string }>(
        `select price from tools where key = $1 and price > 0 limit 1`,
        [tool],
      )
      if (!plan) return { status: "unavailable" }
      // The browser sends the same tool key for a monthly and a yearly purchase,
      // so the cycle has to travel with the payment. Rows written before the
      // browser sent it fall back to the amount, but only at the yearly price
      // itself: five months must not buy a year.
      const rate = CURRENCY_RATES[String(chargeCurrency).toUpperCase() as PaystackCurrency]
      const paidUsd = Number.isFinite(rate) && rate > 0 ? chargeAmount / 100 / rate : 0
      const claimedBilling = typeof locked.metadata?.billing === "string" ? locked.metadata.billing : ""
      const paidYearlyPrice = paidUsd >= Number(plan.price) * 9 - 0.001
      const toolInterval =
        paidYearlyPrice && (claimedBilling === "yearly" || claimedBilling === "") ? "365 days" : "30 days"
      await sql(
        `update users
           set unlocked_tools = case when $2 = any(unlocked_tools) then unlocked_tools
                                    else array_append(unlocked_tools, $2) end,
               unlock_expires_at = jsonb_set(
                 coalesce(unlock_expires_at, '{}'::jsonb),
                 array[$2]::text[],
                 to_jsonb(greatest(now(), coalesce((unlock_expires_at ->> $2)::timestamptz, now())) + $3::interval)
               ),
               updated_at = now()
         where id = $1`,
        [ownerId, tool, toolInterval],
      )
    } else {
      return { status: "unavailable" }
    }

    await sql(
      `update payments set status = 'success', metadata = metadata || $2::jsonb, updated_at = now()
        where reference = $1 and user_id = $3 and status <> 'success'`,
      [reference, JSON.stringify({ verified: true }), ownerId],
    )
    const [user] = await sql<PaystackUser>(
      `select id, email, name, role, subscription_tier, pro_status, pro_expires_at,
              unlocked_tools, unlock_expires_at from users where id = $1`,
      [ownerId],
    )
    return { status: "success", user }
  })
}

// Paystack signs the raw request body, so the JSON is parsed only after the digest
// matches; an unsigned or forged delivery is rejected and nothing is written.
function isValidPaystackSignature(rawBody: string, signature: unknown, secretKey: string): boolean {
  if (typeof signature !== "string" || !signature) return false
  const expected = createHmac("sha512", secretKey).update(rawBody).digest("hex")
  const given = signature.trim().toLowerCase()
  if (given.length !== expected.length) return false
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected))
}

// The signature covers the exact bytes sent, so the shared readBody (which returns
// parsed JSON) cannot be used here. A body already consumed into an object is
// unverifiable, so that fails closed rather than trusting a re-serialisation.
async function readRawBody(req: ApiRequest, maxBytes = 64 * 1024): Promise<string | null> {
  const preParsed = (req as any).body
  if (typeof preParsed === "string") return preParsed
  if (preParsed && typeof preParsed === "object") return null
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : (chunk as Buffer)
    total += buf.length
    if (total > maxBytes) return null
    chunks.push(buf)
  }
  return Buffer.concat(chunks).toString("utf-8")
}

export default async function handler(req: ApiRequest, res: ServerResponse) {
  cors(req, res)
  if (req.method === "OPTIONS") return json(res, 200, {})

  const url = req.url || ""
  const params = new URL(url || "/", "http://localhost").searchParams

  // Paystack calls this without a browser session, so the signature is the whole
  // authentication. It must run before the session check below.
  if (req.method === "POST" && (params.get("action") || req.query?.action) === "webhook") {
    const secretKey = await paystackSecret()
    if (!secretKey) return json(res, 503, { ok: false })
    const rawBody = await readRawBody(req)
    if (!rawBody || !isValidPaystackSignature(rawBody, req.headers["x-paystack-signature"], secretKey)) {
      return json(res, 401, { ok: false })
    }
    let event: any
    try {
      event = JSON.parse(rawBody)
    } catch {
      return json(res, 400, { ok: false })
    }
    // Any other event (refund, transfer, failed attempt) is acknowledged and ignored;
    // retrying it endlessly would not change the outcome.
    if (event?.event !== "charge.success") return json(res, 200, { ok: true, ignored: event?.event || "" })
    const data = event?.data || {}
    if (typeof data.reference !== "string" || !data.reference) return json(res, 400, { ok: false })
    try {
      const outcome = await settlePayment(
        data.reference,
        null,
        Number(data.amount),
        String(data.currency || ""),
        String(data.customer?.email || ""),
      )
      console.log("Paystack webhook settled", data.reference, outcome.status)
    } catch (err) {
      // A non-2xx makes Paystack retry, which is what we want for a database hiccup.
      console.error("Paystack webhook failed", err)
      return json(res, 500, { ok: false })
    }
    return json(res, 200, { ok: true })
  }

  // Every other action moves money or money's records, so it belongs to a signed-in visitor.
  const actor = await requireActiveUser(req)
  if (!actor) {
    return json(res, 401, {
      ok: false,
      status: false,
      message: "Sign in is required to start or check a payment.",
    })
  }

  const action =
    params.get("action") ||
    req.query?.action ||
    (url.includes("/initialize") ? "initialize" : url.includes("/verify") ? "verify" : "")

  const secretKey = await paystackSecret()
  if (!secretKey) {
    return json(res, 503, {
      ok: false,
      message: "Payments are not configured. Add a Paystack secret key in the admin console.",
    })
  }

  if (action === "verify" || req.method === "GET") {
    let reference = params.get("reference") || req.query?.reference || ""
    if (!reference) {
      const lastPart = url.split("?")[0].split("/").pop()
      if (lastPart && lastPart !== "verify" && lastPart !== "paystack") reference = lastPart
    }
    if (!reference) return json(res, 400, { status: false, message: "Transaction reference is required." })

    try {
      const [payment] = await queryAuthoritative<{
        user_id: string | null
        email: string | null
        amount: number | string
        currency: string
        tool: string | null
        status: string
      }>(
        `select user_id, email, amount, currency, tool, status from payments
          where reference = $1 and (user_id = $2 or lower(email) = lower($3))
          limit 1`,
        [reference, actor.id, actor.email],
      )
      if (!payment || payment.user_id !== actor.id) {
        return json(res, 403, { status: false, message: "This payment does not belong to your account." })
      }
      if (payment.status === "success") {
        return json(res, 409, { status: false, message: "This payment has already been processed." })
      }

      const response = await fetch(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
        headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
      })
      const data = await response.json()
      const transaction = data?.data
      if (transaction?.status !== "success") {
        await queryAuthoritative(
          `update payments set status = 'failed', metadata = metadata || $3::jsonb, updated_at = now()
            where reference = $1 and user_id = $2 and status <> 'success'`,
          [reference, actor.id, JSON.stringify({ verified: true })],
        )
        return json(res, 402, { ok: false, status: false, message: "Payment is not verified for this purchase." })
      }
      const outcome = await settlePayment(
        reference,
        actor.id,
        Number(transaction?.amount),
        String(transaction?.currency || ""),
        String(transaction?.customer?.email || payment.email || actor.email),
      )

      if (outcome.status === "not-found") {
        return json(res, 402, { ok: false, status: false, message: "Payment is not verified for this purchase." })
      }
      if (outcome.status === "already-processed") {
        return json(res, 409, { status: false, message: "This payment has already been processed." })
      }
      if (outcome.status === "unavailable") {
        return json(res, 409, { ok: false, message: "The purchased plan is no longer available." })
      }

      return json(res, 200, {
        ok: true,
        status: "success",
        reference,
        tool: payment.tool || "",
        user: outcome.user
          ? {
              id: outcome.user.id,
              email: outcome.user.email,
              name: outcome.user.name,
              role: outcome.user.role,
              ...serializeEntitlements(outcome.user),
            }
          : undefined,
      })
    } catch (err) {
      console.error("Paystack verification failed", err)
      return json(res, 502, { status: false, message: "Payment verification is temporarily unavailable. Please try again." })
    }
  }

  if (action === "initialize" || req.method === "POST") {
    const body = await readBody(req)
    const amount = Number(body?.amount)
    const toolKey = typeof body?.tool === "string" ? body.tool : ""
    const currency = String(body?.currency || "GHS").toUpperCase() as PaystackCurrency

    if (!Number.isFinite(amount) || amount <= 0) {
      return json(res, 400, { ok: false, message: "A valid amount is required." })
    }

    if (!toolKey) {
      return json(res, 400, { ok: false, message: "Name the plan being paid for." })
    }

    const price = await storedPlanPrice(toolKey)
    if (price === null) {
      return json(res, 400, { ok: false, message: "That plan is not on the price list." })
    }
    if (price <= 0) {
      return json(res, 400, { ok: false, message: "That tool is included in your plan and needs no payment." })
    }

    if (!(currency in CURRENCY_RATES)) {
      return json(res, 400, { ok: false, message: "Unsupported payment currency." })
    }
    const minimumAmount = Math.round(price * CURRENCY_RATES[currency] * 100)
    if (amount < minimumAmount) {
      return json(res, 400, { ok: false, message: "The amount sent is below the listed price of this plan." })
    }

    const billing = body?.billing === "yearly" ? "yearly" : body?.billing === "monthly" ? "monthly" : ""
    if (billing === "yearly" && !PRO_PLANS.has(toolKey)) {
      const yearlyMinimum = Math.round(price * CURRENCY_RATES[currency] * 10 * 100)
      if (amount < yearlyMinimum) {
        return json(res, 400, { ok: false, message: "The amount sent is below the listed yearly price of this plan." })
      }
    }

    // Paystack returns the browser here after the charge. A caller-chosen address is a
    // redirect served under this site's name, so only an address on this same host is
    // honoured; anything else falls back to the redirect configured on the Paystack
    // domain itself.
    let callbackUrl: string | undefined
    if (typeof body?.callback_url === "string" && body.callback_url) {
      let target: URL
      try {
        target = new URL(body.callback_url)
      } catch {
        return json(res, 400, { ok: false, message: "The return address is not a valid URL." })
      }
      if (target.host !== (req.headers.host || "")) {
        return json(res, 400, { ok: false, message: "Payments can only return to this site." })
      }
      callbackUrl = target.origin + target.pathname
    }

    try {
      const response = await fetch("https://api.paystack.co/transaction/initialize", {
        method: "POST",
        headers: { Authorization: `Bearer ${secretKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          // The address is the account's own, so a payment cannot be booked against a
          // mailbox the visitor typed in.
          email: actor.email,
          amount,
          currency,
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
          metadata: { userId: actor.id, tool: toolKey },
        }),
      })
      const data = await response.json()

      if (data?.status && data?.data?.reference) {
        await queryAuthoritative(
          `insert into payments (reference, user_id, email, amount, currency, gateway, tool, metadata)
           values ($1, $2, $3, $4, $5, 'paystack', $6, $7::jsonb)
           on conflict (reference) do nothing`,
          [
            data.data.reference,
            actor.id,
            actor.email,
            amount / 100,
            currency,
            toolKey,
            JSON.stringify({ plannedPriceUsd: price, billing: billing || null }),
          ],
        )
      } else {
        return json(res, 502, { ok: false, message: "Paystack did not return a transaction reference." })
      }

      return json(res, response.status, data)
    } catch (err) {
      console.error("Paystack initialization failed", err)
      return json(res, 502, { ok: false, message: "Payment could not be started. Please try again." })
    }
  }

  return json(res, 404, { ok: false, message: "Not found" })
}
