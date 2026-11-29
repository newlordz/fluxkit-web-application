/**
 * Disposable-inbox policy. A static list cannot cover services that rotate
 * domains daily, but it stops the common ones, and matching parents catches
 * per-user subdomains such as anything.mailinator.com. The durable control is
 * verifying the address before an account can use billed cloud processing.
 */
const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com",
  "10minutemail.net",
  "1secmail.com",
  "1secmail.net",
  "1secmail.org",
  "20minutemail.com",
  "anonymbox.com",
  "burnermail.io",
  "byom.de",
  "discard.email",
  "discardmail.com",
  "discardmail.de",
  "dispostable.com",
  "dropmail.me",
  "email-fake.com",
  "emailondeck.com",
  "emailfake.com",
  "fakeinbox.com",
  "fakemail.net",
  "fakemailgenerator.com",
  "filzmail.com",
  "generator.email",
  "getairmail.com",
  "getnada.com",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "harakirimail.com",
  "inboxkitten.com",
  "jetable.org",
  "mail-temp.com",
  "mail.tm",
  "mailcatch.com",
  "maildrop.cc",
  "mailinator.com",
  "mailinator.net",
  "mailnesia.com",
  "mailsac.com",
  "mailtemp.info",
  "mintemail.com",
  "mohmal.com",
  "mytemp.email",
  "mytrashmail.com",
  "nada.email",
  "nopmail.com",
  "pokemail.net",
  "sharklasers.com",
  "spam4.me",
  "spamgourmet.com",
  "temp-mail.io",
  "temp-mail.org",
  "tempail.com",
  "tempinbox.com",
  "tempmail.com",
  "tempmail.net",
  "tempmailo.com",
  "tempr.email",
  "throwaway.email",
  "throwawaymail.com",
  "trashmail.com",
  "trashmail.de",
  "trashmail.net",
  "trash-mail.com",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
])

// Providers that treat local-part tags (and, for Google, dots) as the same
// inbox. Splitting one inbox into many accounts or many throttle buckets is
// the multiplier a disposable domain would otherwise provide.
const ALIAS_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "icloud.com",
  "fastmail.com",
])

function splitEmail(email: string): { local: string; domain: string } {
  const at = email.lastIndexOf("@")
  if (at <= 0) return { local: email, domain: "" }
  return { local: email.slice(0, at), domain: email.slice(at + 1).toLowerCase() }
}

export function emailDomain(email: string): string {
  return splitEmail(email.trim()).domain
}

export function isDisposableEmailAddress(email: string): boolean {
  let domain = emailDomain(email)
  if (!domain.includes(".")) return false
  while (domain.includes(".")) {
    if (DISPOSABLE_DOMAINS.has(domain)) return true
    domain = domain.slice(domain.indexOf(".") + 1)
  }
  return false
}

/**
 * The key used for per-account throttling. Tags and Google dots are removed so
 * the same inbox always lands in the same bucket; other local parts are kept
 * intact because most providers treat them as distinct addresses.
 */
export function canonicalAuthSubject(email: string): string {
  const { local, domain } = splitEmail(email.trim().toLowerCase())
  if (!domain || !ALIAS_DOMAINS.has(domain)) return `${local}@${domain}`
  const plus = local.indexOf("+")
  const name = plus > 0 ? local.slice(0, plus) : local
  return `${domain === "gmail.com" || domain === "googlemail.com" ? name.replace(/\./g, "") : name}@${domain}`
}
