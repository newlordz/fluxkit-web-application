/**
 * Pure helpers behind the everyday-use tools. Kept free of DOM access so the
 * node test harness can exercise them directly.
 */

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "but",
  "by",
  "for",
  "from",
  "has",
  "have",
  "in",
  "into",
  "is",
  "it",
  "its",
  "of",
  "on",
  "or",
  "our",
  "that",
  "the",
  "their",
  "this",
  "to",
  "was",
  "we",
  "were",
  "will",
  "with",
  "you",
  "your",
  "all",
  "any",
  "can",
  "may",
  "must",
  "should",
  "who",
  "what",
  "when",
  "where",
  "which",
  "while",
  "about",
  "across",
  "also",
  "been",
  "both",
  "each",
  "more",
  "most",
  "not",
  "other",
  "over",
  "such",
  "than",
  "them",
  "then",
  "there",
  "these",
  "they",
  "through",
  "under",
  "very",
  "well",
  "work",
  "working",
  "role",
  "job",
  "team",
  "teams",
  "years",
  "year",
  "including",
  "ability",
  "strong",
  "using",
  "use",
  "used",
  "new",
  "plus",
  "per",
  "etc",
  "need",
  "needs",
  "require",
  "required",
  "preferred",
  "desirable",
])

export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

export function tokenize(text: string): string[] {
  return normalizeWhitespace(text.toLowerCase())
    .split(/[^a-z0-9+#.\-]+/)
    .map((token) => token.replace(/^[.\-]+|[.\-]+$/g, ""))
    .filter((token) => token.length > 1)
}

export function extractKeywords(text: string, limit = 15): string[] {
  const counts = new Map<string, number>()
  for (const token of tokenize(text)) {
    if (token.length < 3 || STOPWORDS.has(token) || /^\d+$/.test(token)) continue
    counts.set(token, (counts.get(token) ?? 0) + 1)
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([word]) => word)
}

export interface ResumeCheck {
  label: string
  pass: boolean
  detail: string
}

export interface ResumeReport {
  score: number
  matchedKeywords: string[]
  missingKeywords: string[]
  checks: ResumeCheck[]
  suggestions: string[]
}

export function analyzeResume(
  resume: string,
  jobDescription: string,
): ResumeReport {
  const resumeText = normalizeWhitespace(resume)
  const resumeLower = resumeText.toLowerCase()
  const words = resumeText ? resumeText.split(/\s+/).length : 0
  const keywords = extractKeywords(jobDescription)
  const matchedKeywords = keywords.filter((keyword) =>
    resumeLower.includes(keyword),
  )
  const missingKeywords = keywords.filter(
    (keyword) => !resumeLower.includes(keyword),
  )
  const coverage = keywords.length ? matchedKeywords.length / keywords.length : 0

  const sectionHits = ["experience", "education", "skills"].filter((section) =>
    resumeLower.includes(section),
  ).length
  const hasContact =
    /[\w.+-]+@[\w-]+\.[\w.]+/.test(resumeText) ||
    /(\+?\d[\d\s().-]{7,}\d)/.test(resumeText)
  const hasNumbers =
    /\d+\s*%|\$\s*\d|\b\d[\d,.]*\s*(users?|clients?|customers?|projects?|people|employees|hours?)\b/i.test(
      resumeText,
    )

  const checks: ResumeCheck[] = [
    {
      label: "Length",
      pass: words >= 250 && words <= 1200,
      detail: `${words} words (aim for 250–1200).`,
    },
    {
      label: "Contact details",
      pass: hasContact,
      detail: hasContact
        ? "Email or phone found."
        : "Add an email and phone number at the top.",
    },
    {
      label: "Core sections",
      pass: sectionHits >= 2,
      detail: `${sectionHits} of 3 found (experience, education, skills).`,
    },
    {
      label: "Measurable results",
      pass: hasNumbers,
      detail: hasNumbers
        ? "Numbers or percentages found."
        : "Add numbers: revenue, %, team size, or hours saved.",
    },
    {
      label: "Keyword coverage",
      pass: coverage >= 0.6,
      detail: `${matchedKeywords.length}/${keywords.length || 0} key terms matched.`,
    },
  ]

  const passed = checks.filter((check) => check.pass).length
  const score = Math.max(
    0,
    Math.min(100, Math.round(coverage * 60 + (passed / checks.length) * 40)),
  )

  const suggestions: string[] = []
  if (missingKeywords.length) {
    suggestions.push(`Add these job terms where true: ${missingKeywords.slice(0, 8).join(", ")}.`)
  }
  if (sectionHits < 2) suggestions.push("Name the sections Experience, Education, and Skills explicitly.")
  if (words < 250) suggestions.push("Expand achievements with context and outcomes.")
  if (words > 1200) suggestions.push("Trim older or duplicate bullets to keep it to two pages.")
  if (!hasNumbers) suggestions.push("Quantify at least three bullets with real numbers.")
  if (!hasContact) suggestions.push("Put one email and one phone number in the header.")
  if (!jobDescription.trim()) suggestions.push("Paste the job description to score keyword fit.")

  return { score, matchedKeywords, missingKeywords, checks, suggestions }
}

export interface MeetingAction {
  text: string
  owner?: string
}

export interface MeetingReport {
  actions: MeetingAction[]
  decisions: string[]
  attendees: string[]
}

const OWNER_STOPWORDS = new Set([
  "need",
  "needs",
  "must",
  "should",
  "please",
  "remember",
  "ensure",
  "action",
  "todo",
  "to-do",
  "next",
  "follow",
])

function cleanNoteLine(line: string): string {
  return line
    .replace(/^[\s>*\-•\u2022]+/, "")
    .replace(/^\[[ xX]\]\s*/, "")
    .trim()
}

export function extractMeetingItems(notes: string): MeetingReport {
  const actions: MeetingAction[] = []
  const decisions: string[] = []
  const attendees: string[] = []
  const seen = new Set<string>()

  for (const rawLine of notes.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue

    const attendeeMatch = line.match(
      /^(?:attendees?|present|participants?)\s*[:\-]\s*(.+)$/i,
    )
    if (attendeeMatch) {
      for (const name of attendeeMatch[1].split(/[,;]/)) {
        const clean = name.trim()
        if (clean && !attendees.includes(clean)) attendees.push(clean)
      }
      continue
    }

    const checkbox = /^[\s>*\-•\u2022]*\[[ xX]\]\s+/.test(line)
    const cleaned = cleanNoteLine(line)
    if (!cleaned) continue
    const key = cleaned.toLowerCase()
    if (seen.has(key)) continue

    if (
      /(decided|decision|agreed|approved|signed off|conclusion)/i.test(cleaned) &&
      !checkbox
    ) {
      decisions.push(cleaned)
      seen.add(key)
      continue
    }

    const looksLikeAction =
      checkbox ||
      /^(action|todo|to-do|next step|follow[- ]?up)\b/i.test(cleaned) ||
      /@[a-z][\w.-]*/i.test(cleaned) ||
      /^[A-Z][a-z]+\s+to\s+[a-z]/.test(cleaned) ||
      /\b(will|needs? to|must|should|assigned to|due)\b/i.test(cleaned)

    if (looksLikeAction) {
      const ownerMatch =
        cleaned.match(/@([A-Za-z][\w.-]*)/) ||
        cleaned.match(/\b([A-Z][a-z]+)\s+(?:will|to|owns|is going to)\b/)
      const owner =
        ownerMatch && !OWNER_STOPWORDS.has(ownerMatch[1].toLowerCase())
          ? ownerMatch[1]
          : undefined
      actions.push({ text: cleaned, owner })
      seen.add(key)
    }
  }

  return { actions, decisions, attendees }
}

export function meetingMarkdown(report: MeetingReport): string {
  const lines: string[] = ["# Meeting action items", ""]
  if (report.attendees.length) {
    lines.push(`**Attendees:** ${report.attendees.join(", ")}`, "")
  }
  lines.push("## Actions", "")
  if (report.actions.length) {
    for (const action of report.actions) {
      lines.push(
        `- [ ] ${action.text}${action.owner ? ` (owner: ${action.owner})` : ""}`,
      )
    }
  } else {
    lines.push("_None found._")
  }
  lines.push("", "## Decisions", "")
  if (report.decisions.length) {
    for (const decision of report.decisions) lines.push(`- ${decision}`)
  } else {
    lines.push("_None found._")
  }
  return lines.join("\n")
}

export interface UnitDef {
  id: string
  label: string
  factor: number
}

export interface UnitCategory {
  id: string
  label: string
  units: readonly UnitDef[]
}

export const UNIT_CATEGORIES: readonly UnitCategory[] = [
  {
    id: "length",
    label: "Length",
    units: [
      { id: "m", label: "Metres", factor: 1 },
      { id: "km", label: "Kilometres", factor: 1000 },
      { id: "cm", label: "Centimetres", factor: 0.01 },
      { id: "mm", label: "Millimetres", factor: 0.001 },
      { id: "mi", label: "Miles", factor: 1609.344 },
      { id: "yd", label: "Yards", factor: 0.9144 },
      { id: "ft", label: "Feet", factor: 0.3048 },
      { id: "in", label: "Inches", factor: 0.0254 },
      { id: "nmi", label: "Nautical miles", factor: 1852 },
    ],
  },
  {
    id: "mass",
    label: "Weight",
    units: [
      { id: "kg", label: "Kilograms", factor: 1 },
      { id: "g", label: "Grams", factor: 0.001 },
      { id: "mg", label: "Milligrams", factor: 0.000001 },
      { id: "t", label: "Tonnes", factor: 1000 },
      { id: "lb", label: "Pounds", factor: 0.45359237 },
      { id: "oz", label: "Ounces", factor: 0.028349523125 },
      { id: "st", label: "Stone", factor: 6.35029318 },
    ],
  },
  {
    id: "temperature",
    label: "Temperature",
    units: [
      { id: "c", label: "Celsius", factor: 1 },
      { id: "f", label: "Fahrenheit", factor: 1 },
      { id: "k", label: "Kelvin", factor: 1 },
    ],
  },
  {
    id: "area",
    label: "Area",
    units: [
      { id: "m2", label: "Square metres", factor: 1 },
      { id: "km2", label: "Square kilometres", factor: 1000000 },
      { id: "cm2", label: "Square centimetres", factor: 0.0001 },
      { id: "ha", label: "Hectares", factor: 10000 },
      { id: "acre", label: "Acres", factor: 4046.8564224 },
      { id: "ft2", label: "Square feet", factor: 0.09290304 },
      { id: "yd2", label: "Square yards", factor: 0.83612736 },
    ],
  },
  {
    id: "volume",
    label: "Volume",
    units: [
      { id: "l", label: "Litres", factor: 1 },
      { id: "ml", label: "Millilitres", factor: 0.001 },
      { id: "m3", label: "Cubic metres", factor: 1000 },
      { id: "gal", label: "US gallons", factor: 3.785411784 },
      { id: "qt", label: "US quarts", factor: 0.946352946 },
      { id: "pt", label: "US pints", factor: 0.473176473 },
      { id: "floz", label: "US fluid ounces", factor: 0.0295735295625 },
      { id: "cup", label: "US cups", factor: 0.2365882365 },
    ],
  },
  {
    id: "speed",
    label: "Speed",
    units: [
      { id: "kmh", label: "Kilometres per hour", factor: 1 },
      { id: "ms", label: "Metres per second", factor: 3.6 },
      { id: "mph", label: "Miles per hour", factor: 1.609344 },
      { id: "knot", label: "Knots", factor: 1.852 },
      { id: "fts", label: "Feet per second", factor: 1.09728 },
    ],
  },
  {
    id: "data",
    label: "Data",
    units: [
      { id: "b", label: "Bytes", factor: 1 },
      { id: "kb", label: "Kilobytes (1000)", factor: 1000 },
      { id: "mb", label: "Megabytes (1000²)", factor: 1000000 },
      { id: "gb", label: "Gigabytes (1000³)", factor: 1000000000 },
      { id: "tb", label: "Terabytes (1000⁴)", factor: 1000000000000 },
      { id: "kib", label: "Kibibytes (1024)", factor: 1024 },
      { id: "mib", label: "Mebibytes (1024²)", factor: 1048576 },
      { id: "gib", label: "Gibibytes (1024³)", factor: 1073741824 },
    ],
  },
]

function toCelsius(value: number, from: string): number {
  if (from === "f") return ((value - 32) * 5) / 9
  if (from === "k") return value - 273.15
  return value
}

function fromCelsius(value: number, to: string): number {
  if (to === "f") return (value * 9) / 5 + 32
  if (to === "k") return value + 273.15
  return value
}

export function convertUnit(
  categoryId: string,
  value: number,
  from: string,
  to: string,
): number | null {
  const category = UNIT_CATEGORIES.find((item) => item.id === categoryId)
  if (!category || !Number.isFinite(value)) return null
  if (category.id === "temperature") {
    return fromCelsius(toCelsius(value, from), to)
  }
  const fromUnit = category.units.find((unit) => unit.id === from)
  const toUnit = category.units.find((unit) => unit.id === to)
  if (!fromUnit || !toUnit) return null
  return (value * fromUnit.factor) / toUnit.factor
}

export const CURRENCIES = [
  "USD",
  "EUR",
  "GBP",
  "GHS",
  "NGN",
  "ZAR",
  "KES",
  "INR",
  "CAD",
  "AUD",
  "JPY",
  "CNY",
  "AED",
  "CHF",
  "BRL",
  "MXN",
] as const

export type RateTable = Record<string, number>

/** Rates per USD snapshotted 2026-12-07; only used when live rates cannot be fetched. */
export const FALLBACK_RATES: RateTable = {
  USD: 1,
  EUR: 0.9242,
  GBP: 0.7703,
  GHS: 11.9066,
  NGN: 1363.64,
  ZAR: 17.4267,
  KES: 130.2,
  INR: 93.1553,
  CAD: 1.4231,
  AUD: 1.519,
  JPY: 160.72,
  CNY: 6.674,
  AED: 3.6725,
  CHF: 0.8529,
  BRL: 5.7004,
  MXN: 19.7658,
}

export function convertCurrency(
  amount: number,
  from: string,
  to: string,
  ratesPerUsd: RateTable,
): number | null {
  const rateFrom = ratesPerUsd[from.toUpperCase()]
  const rateTo = ratesPerUsd[to.toUpperCase()]
  if (!Number.isFinite(amount) || !rateFrom || !rateTo) return null
  return (amount / rateFrom) * rateTo
}

export function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim())
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return date
}

export function diffDays(a: string, b: string): number | null {
  const start = parseIsoDate(a)
  const end = parseIsoDate(b)
  if (!start || !end) return null
  return Math.round((end.getTime() - start.getTime()) / 86400000)
}

export function addDays(value: string, days: number): string | null {
  const start = parseIsoDate(value)
  if (!start || !Number.isFinite(days)) return null
  const next = new Date(start.getTime() + Math.trunc(days) * 86400000)
  return next.toISOString().slice(0, 10)
}

export interface AgeResult {
  years: number
  months: number
  days: number
  totalDays: number
}

export function ageOn(dob: string, on: string): AgeResult | null {
  const birth = parseIsoDate(dob)
  const today = parseIsoDate(on)
  if (!birth || !today || birth.getTime() > today.getTime()) return null

  let years = today.getUTCFullYear() - birth.getUTCFullYear()
  let months = today.getUTCMonth() - birth.getUTCMonth()
  let days = today.getUTCDate() - birth.getUTCDate()
  if (days < 0) {
    months -= 1
    const previousMonth = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0),
    )
    days += previousMonth.getUTCDate()
  }
  if (months < 0) {
    years -= 1
    months += 12
  }
  return {
    years,
    months,
    days,
    totalDays: Math.round((today.getTime() - birth.getTime()) / 86400000),
  }
}

export type TextTransform =
  | "upper"
  | "lower"
  | "title"
  | "sentence"
  | "slug"
  | "trimLines"

export function transformText(text: string, mode: TextTransform): string {
  switch (mode) {
    case "upper":
      return text.toUpperCase()
    case "lower":
      return text.toLowerCase()
    case "title":
      return text
        .toLowerCase()
        .replace(/\b[\p{L}\p{N}]/gu, (char) => char.toUpperCase())
    case "sentence":
      return text
        .toLowerCase()
        .replace(/(^\s*[a-z])|([.!?]\s+[a-z])/g, (segment) =>
          segment.toUpperCase(),
        )
    case "slug":
      return text
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
    case "trimLines":
      return text
        .split(/\r?\n/)
        .map((line) => line.replace(/[ \t]+/g, " ").trim())
        .join("\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim()
    default:
      return text
  }
}

export interface TextStats {
  words: number
  characters: number
  charactersNoSpaces: number
  sentences: number
  lines: number
  readingMinutes: number
}

export function textStats(text: string): TextStats {
  const trimmed = text.trim()
  const words = trimmed ? trimmed.split(/\s+/).length : 0
  const sentences = trimmed
    ? (trimmed.match(/[^.!?]+[.!?]+/g) || [trimmed]).length
    : 0
  return {
    words,
    characters: text.length,
    charactersNoSpaces: text.replace(/\s/g, "").length,
    sentences,
    lines: trimmed ? text.split(/\r?\n/).length : 0,
    readingMinutes: words ? Math.max(1, Math.ceil(words / 200)) : 0,
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  const units = ["B", "KB", "MB", "GB"]
  const exponent = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  )
  const value = bytes / Math.pow(1024, exponent)
  return `${value >= 10 || exponent === 0 ? Math.round(value) : value.toFixed(1)} ${units[exponent]}`
}

export function escapeWifiValue(value: string): string {
  return value.replace(/([\\;,:"])/g, "\\$1")
}

export function buildWifiPayload(
  ssid: string,
  password: string,
  security: "WPA" | "WEP" | "nopass",
  hidden: boolean,
): string {
  const safeSsid = escapeWifiValue(ssid.trim())
  const safePassword = security === "nopass" ? "" : escapeWifiValue(password)
  return `WIFI:T:${security};S:${safeSsid};P:${safePassword};H:${hidden ? "true" : "false"};;`
}

export function buildPaymentPayload(
  link: string,
  amount: string,
  note: string,
): string {
  const cleanLink = link.trim()
  if (!cleanLink) return ""
  const lines = [cleanLink]
  if (amount.trim()) lines.push(`Amount: ${amount.trim()}`)
  if (note.trim()) lines.push(`Note: ${note.trim()}`)
  return lines.join("\n")
}

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}
