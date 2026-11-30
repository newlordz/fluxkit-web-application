/**
 * Deterministic on-device writing helpers behind the grammar, tone,
 * subject-line, and blog-outline tools. No network calls: every result is
 * derived from the pasted text with local heuristics.
 */

const STOPWORDS = new Set([
  "a", "about", "after", "all", "also", "an", "and", "any", "are", "as", "at",
  "be", "because", "been", "before", "being", "between", "both", "but", "by",
  "can", "could", "did", "do", "does", "doing", "don't", "down", "during",
  "each", "few", "for", "from", "further", "had", "has", "have", "having",
  "he", "her", "here", "hers", "herself", "him", "himself", "his", "how",
  "i", "if", "in", "into", "is", "it", "its", "itself", "just", "me", "more",
  "most", "my", "myself", "no", "nor", "not", "now", "of", "off", "on",
  "once", "only", "or", "other", "our", "ours", "ourselves", "out", "over",
  "own", "same", "she", "should", "so", "some", "such", "than", "that",
  "the", "their", "theirs", "them", "themselves", "then", "there", "these",
  "they", "this", "those", "through", "to", "too", "under", "until", "up",
  "very", "was", "we", "were", "what", "when", "where", "which", "while",
  "who", "whom", "why", "will", "with", "would", "you", "your", "yours",
  "yourself", "yourselves",
])

const ACRONYMS = new Set([
  "PDF", "DOCX", "XLSX", "PPTX", "CSV", "JSON", "XML", "HTML", "API", "URL",
  "QR", "AI", "CEO", "CFO", "CTO", "COO", "HR", "IT", "US", "UK", "EU", "ID",
  "OK", "FAQ", "ZIP", "SMS", "VAT", "KPI", "ROI", "ASAP", "FYI", "EOD", "ETA",
  "LLC", "LTD", "INC", "GPA", "MBA", "SQL", "SDK", "CSS", "CPU", "RAM", "USB",
])

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function formatInt(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",")
}

function toWords(text: string): string[] {
  return text.match(/[A-Za-z0-9][A-Za-z0-9'’-]*/g) ?? []
}

function splitSentences(text: string): string[] {
  return (text.replace(/\s+/g, " ").match(/[^.!?]+[.!?]*/g) ?? [])
    .map((sentence) => sentence.trim())
    .filter((sentence) => /[A-Za-z0-9]/.test(sentence))
}

interface Found {
  value: string
  index: number
}

function scan(text: string, pattern: RegExp): Found[] {
  const source = pattern.source
  const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`
  const found: Found[] = []
  for (const match of text.matchAll(new RegExp(source, flags))) {
    found.push({ value: match[0], index: match.index ?? 0 })
  }
  return found
}

function snippet(text: string, index: number, length = 64): string {
  const start = Math.max(0, index - 24)
  const end = Math.min(text.length, index + length)
  const raw = text.slice(start, end).replace(/\s+/g, " ").trim()
  return `${start > 0 ? "…" : ""}${raw}${end < text.length ? "…" : ""}`
}

/**
 * Hides URLs and email addresses behind placeholders so rewrites never touch
 * a link's path segments, then swaps them back in the output.
 */
function maskLinks(text: string): { masked: string; restore: (value: string) => string } {
  const tokens: string[] = []
  const masked = text.replace(
    /\b(?:https?:\/\/|www\.)[^\s<>"']+|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g,
    (match) => {
      const core = match.replace(/[.,;:!?)\]}"']+$/, "")
      const tail = match.slice(core.length)
      const index = tokens.push(core) - 1
      return `\u0000${index}\u0000${tail}`
    },
  )
  return {
    masked,
    restore: (value) =>
      value.replace(/\u0000(\d+)\u0000/g, (_, index: string) => tokens[Number(index)] ?? ""),
  }
}

function examplesFor(text: string, found: Found[]): string[] {
  return found.slice(0, 3).map((item) => `"${snippet(text, item.index)}"`)
}

/* ------------------------------------------------------------------ */
/* Grammar & clarity                                                   */
/* ------------------------------------------------------------------ */

export type GrammarFocus = "all" | "grammar" | "clarity"

export type IssueSeverity = "high" | "medium" | "low"

export interface TextIssue {
  id: string
  label: string
  severity: IssueSeverity
  count: number
  hint: string
  examples: string[]
}

export interface GrammarCheckResult {
  score: number
  issueCount: number
  issues: TextIssue[]
  cleanedText: string
  wordCount: number
  sentenceCount: number
  averageSentenceWords: number
  formattedReport: string
}

interface GrammarRule {
  id: string
  label: string
  severity: IssueSeverity
  hint: string
  weight: number
  cap: number
  group: "grammar" | "clarity"
  detect: (text: string) => { count: number; examples: string[] }
}

const FILLER_WORDS = [
  "very", "really", "just", "actually", "basically", "literally", "quite",
  "rather", "simply", "honestly", "truly", "totally", "definitely",
]

const HEDGE_PHRASES = [
  "i think", "i believe", "i guess", "maybe", "perhaps", "kind of", "sort of",
  "a bit", "somewhat", "probably", "apparently", "it seems", "might be",
]

const ABSOLUTE_PHRASES = [
  "always", "never", "everyone", "everything", "nobody", "no one",
  "obviously", "clearly", "without a doubt",
]

const PASSIVE_PATTERN =
  /\b(?:is|are|was|were|be|been|being|get|gets|got)\s+(?:not\s+)?(?:[a-z]+ly\s+)?(?:[a-z]{3,}ed|[a-z]{3,}en|done|made|given|taken|shown|held)\b/i

function phrasePattern(phrases: readonly string[]): RegExp {
  const body = phrases
    .map((phrase) => escapeRegExp(phrase).replace(/\\ /g, "\\s+"))
    .join("|")
  return new RegExp(`\\b(?:${body})\\b`, "gi")
}

const GRAMMAR_RULES: GrammarRule[] = [
  {
    id: "repeated-word",
    label: "Repeated words",
    severity: "high",
    hint: "Delete the doubled word — one copy carries the meaning.",
    weight: 6,
    cap: 18,
    group: "grammar",
    detect: (text) => {
      const found = scan(text, /\b([A-Za-z][A-Za-z'’-]*)\s+\1\b/gi).filter(
        (item) => item.value.split(/\s+/)[0].toLowerCase() !== "had",
      )
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "space-before-punctuation",
    label: "Space before punctuation",
    severity: "medium",
    hint: "Remove the space so the punctuation hugs the word.",
    weight: 3,
    cap: 9,
    group: "grammar",
    detect: (text) => {
      const found = scan(text, /[ \t]+[,.!?;:]/g)
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "double-space",
    label: "Double spaces",
    severity: "low",
    hint: "Collapse runs of spaces to a single space.",
    weight: 2,
    cap: 8,
    group: "grammar",
    detect: (text) => {
      const found = scan(text, /\S[ \t]{2,}\S/g)
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "missing-space-after-sentence",
    label: "Sentences running together",
    severity: "medium",
    hint: "Add a space after the full stop.",
    weight: 3,
    cap: 9,
    group: "grammar",
    detect: (text) => {
      const found = scan(text, /[a-z]{2,}[.!?][A-Z][a-z]/g)
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "double-punctuation",
    label: "Repeated punctuation",
    severity: "low",
    hint: "One exclamation or question mark is enough.",
    weight: 2,
    cap: 6,
    group: "grammar",
    detect: (text) => {
      const found = scan(text, /[!?]{2,}|\.{4,}/g)
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "lowercase-i",
    label: "Lowercase “i”",
    severity: "medium",
    hint: "Capitalize the pronoun I.",
    weight: 3,
    cap: 9,
    group: "grammar",
    detect: (text) => {
      const found = scan(text, /\bi\b(?!\.)/g)
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "passive-voice",
    label: "Passive voice",
    severity: "medium",
    hint: "Name the actor: “the team reviewed it” beats “it was reviewed”.",
    weight: 4,
    cap: 16,
    group: "clarity",
    detect: (text) => {
      const found = splitSentences(text)
        .filter((sentence) => PASSIVE_PATTERN.test(sentence))
        .map((sentence) => ({ value: sentence, index: text.indexOf(sentence) }))
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "long-sentences",
    label: "Long sentences",
    severity: "medium",
    hint: "Split sentences past ~28 words into two thoughts.",
    weight: 4,
    cap: 16,
    group: "clarity",
    detect: (text) => {
      const found = splitSentences(text)
        .map((sentence) => ({ sentence, words: toWords(sentence).length }))
        .filter((item) => item.words > 28)
        .map((item) => ({
          value: item.sentence,
          index: text.indexOf(item.sentence),
        }))
      return {
        count: found.length,
        examples: found
          .slice(0, 3)
          .map((item) => `"${snippet(item.value, 0, 72)}" (${toWords(item.value).length} words)`),
      }
    },
  },
  {
    id: "filler-words",
    label: "Filler words",
    severity: "low",
    hint: "Cut “very”, “really”, and “just” where the sentence survives without them.",
    weight: 2,
    cap: 10,
    group: "clarity",
    detect: (text) => {
      const found = scan(text, phrasePattern(FILLER_WORDS))
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "hedging",
    label: "Hedging language",
    severity: "low",
    hint: "State the point directly; hedges shrink your authority.",
    weight: 3,
    cap: 9,
    group: "clarity",
    detect: (text) => {
      const found = scan(text, phrasePattern(HEDGE_PHRASES))
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "absolute-claims",
    label: "Absolute claims",
    severity: "low",
    hint: "Soften words like “always” and “never” unless you can defend them.",
    weight: 3,
    cap: 9,
    group: "clarity",
    detect: (text) => {
      const found = scan(text, phrasePattern(ABSOLUTE_PHRASES))
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
  {
    id: "all-caps",
    label: "Shouted words",
    severity: "low",
    hint: "Use sentence case; all-caps reads like shouting.",
    weight: 3,
    cap: 6,
    group: "clarity",
    detect: (text) => {
      const found = scan(text, /\b[A-Z]{3,}\b/g).filter(
        (item) => !ACRONYMS.has(item.value),
      )
      return { count: found.length, examples: examplesFor(text, found) }
    },
  },
]

const SEVERITY_RANK: Record<IssueSeverity, number> = {
  high: 0,
  medium: 1,
  low: 2,
}

function applySafeFixes(text: string): string {
  let out = text.replace(/\r\n?/g, "\n")
  out = out.replace(/[ \t]{2,}/g, " ")
  out = out.replace(/[ \t]+([,.!?;:])/g, "$1")
  out = out.replace(/\b([A-Za-z][A-Za-z'’-]*)\s+\1\b/gi, (match, word: string) =>
    word.toLowerCase() === "had" ? match : word,
  )
  out = out.replace(/([a-z]{2,}[.!?])([A-Z][a-z])/g, "$1 $2")
  out = out.replace(/([!?])\1+/g, "$1")
  out = out.replace(/\.{4,}/g, "...")
  out = out.replace(/\bi\b(?!\.)/g, "I")
  return out
}

export function checkGrammarAndClarity(
  text: string,
  options: { focus?: GrammarFocus } = {},
): GrammarCheckResult {
  const focus = options.focus ?? "all"
  const { masked, restore } = maskLinks(text)
  const wordCount = toWords(masked).length
  const sentences = splitSentences(masked)
  const averageSentenceWords = sentences.length
    ? Math.round((wordCount / sentences.length) * 10) / 10
    : 0

  const issues: TextIssue[] = []
  let penalty = 0
  for (const rule of GRAMMAR_RULES) {
    if (focus !== "all" && rule.group !== focus) continue
    const result = rule.detect(masked)
    if (!result.count) continue
    penalty += Math.min(result.count, rule.cap) * rule.weight
    issues.push({
      id: rule.id,
      label: rule.label,
      severity: rule.severity,
      count: result.count,
      hint: rule.hint,
      examples: result.examples.map(restore),
    })
  }

  issues.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || b.count - a.count,
  )

  const score = Math.max(0, Math.min(100, Math.round(100 - penalty)))
  const issueCount = issues.reduce((sum, issue) => sum + issue.count, 0)
  const cleanedText = restore(applySafeFixes(masked))

  const lines: string[] = []
  lines.push("Grammar & Clarity Check")
  lines.push("")
  lines.push(`Clarity score: ${score}/100`)
  lines.push(
    `${formatInt(wordCount)} words · ${sentences.length} sentence${sentences.length === 1 ? "" : "s"} · ${averageSentenceWords.toFixed(1)} words per sentence on average`,
  )
  lines.push("")
  if (issues.length) {
    lines.push(
      `Found ${issueCount} spot${issueCount === 1 ? "" : "s"} across ${issues.length} pattern${issues.length === 1 ? "" : "s"}:`,
    )
    for (const issue of issues) {
      lines.push("")
      lines.push(`• ${issue.label} — ${issue.count} (${issue.severity})`)
      for (const example of issue.examples) lines.push(`    ${example}`)
      lines.push(`    Fix: ${issue.hint}`)
    }
  } else {
    lines.push("No issues found — this draft reads clean.")
  }
  lines.push("")
  lines.push("Cleaned version")
  lines.push("--------------")
  lines.push(cleanedText || "(nothing to clean)")

  return {
    score,
    issueCount,
    issues,
    cleanedText,
    wordCount,
    sentenceCount: sentences.length,
    averageSentenceWords,
    formattedReport: lines.join("\n"),
  }
}

/* ------------------------------------------------------------------ */
/* Tone & voice                                                        */
/* ------------------------------------------------------------------ */

export type ToneName =
  | "Formal"
  | "Casual"
  | "Friendly"
  | "Confident"
  | "Urgent"
  | "Cautious"
  | "Neutral"

export interface ToneScore {
  tone: ToneName
  score: number
  hits: number
}

export interface ToneAnalysisResult {
  dominantTone: ToneName
  secondaryTone: ToneName | null
  scores: ToneScore[]
  summary: string
  tips: string[]
  evidence: string[]
  wordCount: number
  sentenceCount: number
  averageSentenceWords: number
  contractionCount: number
  exclamationCount: number
  formattedReport: string
}

const TONE_CUES: Record<Exclude<ToneName, "Neutral">, readonly string[]> = {
  Formal: [
    "therefore", "furthermore", "moreover", "regarding", "pursuant", "kindly",
    "respective", "hereby", "accordingly", "constitute", "endeavor", "facilitate",
    "ensure", "provide", "request", "shall", "herein", "aforementioned",
    "at your earliest convenience", "please find",
  ],
  Casual: [
    "hey", "cool", "awesome", "guys", "gonna", "wanna", "yeah", "yep", "stuff",
    "anyway", "ok", "okay", "thanks", "cheers", "lol", "super", "chill",
    "hang out", "catch up", "no worries",
  ],
  Friendly: [
    "thanks", "thank you", "please", "appreciate", "happy", "glad", "hope",
    "welcome", "wonderful", "great", "lovely", "excited", "team", "together",
    "warm", "share", "help", "looking forward", "hope you're well",
  ],
  Confident: [
    "will", "definitely", "certainly", "clearly", "absolute", "guarantee",
    "deliver", "proven", "must", "ready", "committed", "decisively", "ensure",
    "without a doubt", "confident", "we know", "results",
  ],
  Urgent: [
    "asap", "urgent", "immediately", "deadline", "today", "tomorrow", "now",
    "critical", "final", "overdue", "quickly", "action required", "time-sensitive",
    "last chance", "before it's too late", "right away", "priority",
  ],
  Cautious: [
    "may", "might", "could", "possibly", "potential", "approximately", "consider",
    "recommend", "suggest", "perhaps", "likely", "unclear", "tentative", "review",
    "pending", "assume", "caution", "if possible", "not sure", "double-check",
  ],
}

const TONE_ORDER: ToneName[] = [
  "Formal",
  "Casual",
  "Friendly",
  "Confident",
  "Urgent",
  "Cautious",
  "Neutral",
]

const TONE_TIPS: Record<ToneName, string[]> = {
  Formal: [
    "Keep contractions out to hold the formal register consistent.",
    "Lead with the decision or request; formality should not bury the point.",
  ],
  Casual: [
    "Casual works for peers — add one sentence of context before any ask.",
    "Swap slang for plain words if the reader may not share your shorthand.",
  ],
  Friendly: [
    "Warmth lands best when the specific ask stays concrete.",
    "Close with the next step so the friendly tone still moves work forward.",
  ],
  Confident: [
    "Back one strong claim with a number or example so confidence reads as credibility.",
    "Avoid stacking certainty words; one per paragraph is enough.",
  ],
  Urgent: [
    "Pair the urgency with the exact action and deadline you need.",
    "Use urgency once — repeating it dilutes the signal.",
  ],
  Cautious: [
    "Name what you are unsure about instead of hedging every sentence.",
    "End with the decision you need so caution does not stall the thread.",
  ],
  Neutral: [
    "Even tone suits updates — add one sentence of warmth for relationship emails.",
    "If you need a reply, make the request explicit.",
  ],
}

function countToneCues(text: string, cues: readonly string[]): {
  hits: number
  matched: string[]
} {
  const lower = text.toLowerCase()
  let hits = 0
  const matched: string[] = []
  for (const cue of cues) {
    if (cue.includes(" ")) {
      let index = lower.indexOf(cue)
      let local = 0
      while (index !== -1) {
        local++
        index = lower.indexOf(cue, index + cue.length)
      }
      if (local) {
        hits += local
        matched.push(cue)
      }
    } else {
      const regex = new RegExp(`\\b${escapeRegExp(cue)}\\b`, "gi")
      const local = (text.match(regex) ?? []).length
      if (local) {
        hits += local
        matched.push(cue)
      }
    }
  }
  return { hits, matched }
}

export function analyzeTone(text: string): ToneAnalysisResult {
  const wordCount = toWords(text).length
  const sentences = splitSentences(text)
  const averageSentenceWords = sentences.length
    ? Math.round((wordCount / sentences.length) * 10) / 10
    : 0
  const contractions = (text.match(/\b\w+(?:'|’)(?:t|re|ll|ve|d|m|s)\b/gi) ?? []).length
  const exclamations = (text.match(/[!]/g) ?? []).length
  const capsWords = (text.match(/\b[A-Z]{3,}\b/g) ?? []).filter(
    (word) => !ACRONYMS.has(word),
  ).length

  const raw = new Map<ToneName, number>()
  const matched = new Map<ToneName, string[]>()
  for (const tone of TONE_ORDER) {
    if (tone === "Neutral") {
      raw.set(tone, 0)
      matched.set(tone, [])
      continue
    }
    const { hits, matched: cues } = countToneCues(text, TONE_CUES[tone])
    raw.set(tone, hits)
    matched.set(tone, cues)
  }

  const bump = (tone: ToneName, amount: number) => {
    raw.set(tone, (raw.get(tone) ?? 0) + amount)
  }

  const casualCueHits = raw.get("Casual") ?? 0
  if (averageSentenceWords >= 20) bump("Formal", 3)
  if (
    averageSentenceWords < 14 &&
    sentences.length > 1 &&
    (contractions > 0 || casualCueHits > 0)
  ) {
    bump("Casual", 2)
  }
  if (contractions === 0 && wordCount > 40) bump("Formal", 2)
  if (contractions >= 4) bump("Casual", 3)
  if (exclamations >= 2) bump("Urgent", Math.min(exclamations, 4))
  if (capsWords >= 2) bump("Urgent", Math.min(capsWords, 3))
  if ((text.match(/\?/g) ?? []).length >= 3) bump("Cautious", 2)

  const total = Array.from(raw.values()).reduce((sum, value) => sum + value, 0)
  const neutralOnly = total === 0
  const scores: ToneScore[] = TONE_ORDER.map((tone) => {
    const hits = raw.get(tone) ?? 0
    return {
      tone,
      score:
        tone === "Neutral"
          ? neutralOnly
            ? 100
            : 0
          : total
            ? Math.round((hits / total) * 100)
            : 0,
      hits: tone === "Neutral" ? 0 : hits,
    }
  }).sort((a, b) => b.score - a.score)

  const dominantTone = scores[0].tone
  const secondaryTone =
    scores[1] && scores[1].score >= 20 && scores[1].tone !== dominantTone
      ? scores[1].tone
      : null

  const summary =
    dominantTone === "Neutral"
      ? "No strong tone signals — this reads even and neutral."
      : `This draft reads mostly ${dominantTone.toLowerCase()}${
          secondaryTone ? ` with a ${secondaryTone.toLowerCase()} edge` : ""
        }.`

  const evidence: string[] = []
  const cues = matched.get(dominantTone) ?? []
  for (const sentence of sentences) {
    if (evidence.length >= 3) break
    const lower = sentence.toLowerCase()
    if (cues.some((cue) => lower.includes(cue))) {
      evidence.push(`"${snippet(sentence, 0, 120)}"`)
    }
  }
  if (!evidence.length && sentences.length) {
    evidence.push(`"${snippet(sentences[0], 0, 120)}"`)
  }

  const tips = [...TONE_TIPS[dominantTone]]
  if (averageSentenceWords > 24) {
    tips.push(`Sentences average ${averageSentenceWords} words — split the longest ones.`)
  }
  if (exclamations > 2) {
    tips.push("Trim repeated exclamation marks; they read as shouting in email.")
  }

  const lines: string[] = []
  lines.push("Tone & Voice Check")
  lines.push("")
  lines.push(
    `Dominant tone: ${dominantTone}${
      secondaryTone ? ` · secondary: ${secondaryTone}` : ""
    }`,
  )
  lines.push("")
  lines.push("Tone mix")
  const visibleScores = scores.filter((item) => item.score > 0 || item.hits > 0)
  for (const item of visibleScores) {
    const bar = "#".repeat(Math.max(1, Math.round(item.score / 10))).padEnd(10, ".")
    lines.push(`${item.tone.padEnd(9)} ${String(item.score).padStart(3)}%  ${bar}`)
  }
  lines.push("")
  lines.push(
    `Words: ${formatInt(wordCount)} · Sentences: ${sentences.length} · Average: ${averageSentenceWords.toFixed(1)} words/sentence · Contractions: ${contractions} · Exclamation marks: ${exclamations}`,
  )
  if (evidence.length) {
    lines.push("")
    lines.push("Why it reads this way")
    for (const line of evidence) lines.push(`• ${line}`)
  }
  lines.push("")
  lines.push("Tips")
  for (const tip of tips) lines.push(`• ${tip}`)

  return {
    dominantTone,
    secondaryTone,
    scores,
    summary,
    tips,
    evidence,
    wordCount,
    sentenceCount: sentences.length,
    averageSentenceWords,
    contractionCount: contractions,
    exclamationCount: exclamations,
    formattedReport: lines.join("\n"),
  }
}

/* ------------------------------------------------------------------ */
/* Email subject lines                                                 */
/* ------------------------------------------------------------------ */

export type EmailMessageType =
  | "follow-up"
  | "announcement"
  | "request"
  | "sales"
  | "newsletter"

export interface SubjectLineIdea {
  text: string
  chars: number
  style: string
  warning?: string
}

export interface SubjectLineResult {
  topic: string
  recipient: string
  messageType: EmailMessageType
  subjects: SubjectLineIdea[]
  bestPick: string
  formattedReport: string
}

interface SubjectTemplate {
  style: string
  template: string
  needsName?: boolean
}

const SUBJECT_TEMPLATES: Record<EmailMessageType, SubjectTemplate[]> = {
  "follow-up": [
    { style: "Direct", template: "Following up on {short}" },
    { style: "Question", template: "Any thoughts on {short}?" },
    { style: "Personal", template: "{name}, circling back on {short}", needsName: true },
    { style: "Next steps", template: "Next steps for {short}" },
    { style: "Gentle nudge", template: "Quick nudge on {short}" },
    { style: "Timing", template: "{short}: checking in on timing" },
  ],
  announcement: [
    { style: "Direct", template: "Introducing {short}" },
    { style: "News", template: "New: {short}" },
    { style: "Personal", template: "{name}, {short} is here", needsName: true },
    { style: "Update", template: "{short} — what's new" },
    { style: "Value", template: "A faster way to handle {short}" },
  ],
  request: [
    { style: "Direct", template: "Quick ask: {short}" },
    { style: "Question", template: "Could you take a look at {short}?" },
    { style: "Personal", template: "{name}, need your input on {short}", needsName: true },
    { style: "Action", template: "{short}: your input needed" },
    { style: "Small ask", template: "One quick question about {short}" },
  ],
  sales: [
    { style: "Personal", template: "{name}, a faster way to handle {short}", needsName: true },
    { style: "Value", template: "Cut the time spent on {short}" },
    { style: "Question", template: "Still juggling {short}?" },
    { style: "Direct", template: "{short}, minus the busywork" },
    { style: "Social proof", template: "How teams simplify {short}" },
  ],
  newsletter: [
    { style: "Direct", template: "This week: {short}" },
    { style: "Digest", template: "{short} — your weekly roundup" },
    { style: "Personal", template: "{name}, your {short} update", needsName: true },
    { style: "Curiosity", template: "The one thing to know about {short}" },
    { style: "List", template: "3 ideas for {short} this week" },
  ],
}

const SPAM_TRIGGERS = [
  "free", "guarantee", "act now", "limited time", "urgent", "winner", "cash",
  "risk-free", "no obligation", "order today",
]

function subjectTopic(text: string): string {
  const firstLine = text.split(/\n+/).map((line) => line.trim()).find(Boolean) ?? text
  let topic = firstLine
    .replace(/^(?:re|fw|fwd):\s*/i, "")
    .replace(
      /^(?:this\s+week(?:\s+in\s+[^:]+)?|weekly\s+(?:update|roundup)|quick\s+update|update|news|status)\s*:\s*/i,
      "",
    )
    .replace(/^(?:quick|short)\s+(?:note|update|message)\s+(?:about|on|regarding)\s+/i, "")
    .replace(/^(?:notes?|update)\s+(?:about|on|regarding)\s+/i, "")
    .replace(/^(?:just\s+)?(?:wanted to|checking in|following up)\s+(?:on|about)\s+/i, "")
    .replace(/^the\s+/i, "")
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
  if (topic.length > 70) {
    const cut = topic.slice(0, 70)
    topic = cut.slice(0, cut.lastIndexOf(" ")) || cut
  }
  return topic || "your message"
}

function shortTopic(topic: string, maxWords = 6): string {
  const parts = topic.split(/\s+/)
  return parts.length <= maxWords ? topic : parts.slice(0, maxWords).join(" ")
}

function subjectWarning(text: string, chars: number): string | undefined {
  const lower = text.toLowerCase()
  if (SPAM_TRIGGERS.some((trigger) => lower.includes(trigger))) {
    return "Spam-trigger word"
  }
  if (chars > 75) return "Likely truncated in inbox lists"
  if (chars > 60) return "May truncate on phones"
  return undefined
}

export function generateSubjectLines(
  text: string,
  options: {
    messageType?: EmailMessageType
    recipient?: string
  } = {},
): SubjectLineResult {
  const messageType = options.messageType ?? "follow-up"
  const recipient = (options.recipient ?? "").trim()
  const firstName = recipient.split(/\s+/)[0] ?? ""
  const topic = subjectTopic(text)
  const short = shortTopic(topic)

  const seen = new Set<string>()
  const subjects: SubjectLineIdea[] = []
  for (const item of SUBJECT_TEMPLATES[messageType]) {
    if (item.needsName && !firstName) continue
    const rendered = item.template
      .replace("{short}", short)
      .replace("{name}", firstName)
      .replace(/\s+/g, " ")
      .trim()
    const key = rendered.toLowerCase()
    if (!rendered || seen.has(key)) continue
    seen.add(key)
    const chars = Array.from(rendered).length
    subjects.push({
      text: rendered,
      chars,
      style: item.style,
      warning: subjectWarning(rendered, chars),
    })
  }

  const cleanPool = subjects.filter((item) => !item.warning)
  const bestPool = cleanPool.length ? cleanPool : subjects
  const bestPick = bestPool
    .slice()
    .sort((a, b) => Math.abs(a.chars - 42) - Math.abs(b.chars - 42))[0]?.text ?? ""

  const lines: string[] = []
  lines.push("Email Subject Line Ideas")
  lines.push("")
  lines.push(`Topic: ${topic}`)
  lines.push(`Recipient: ${recipient || "(not set)"}`)
  lines.push(`Message type: ${messageType}`)
  lines.push("")
  subjects.forEach((idea, index) => {
    const warning = idea.warning ? `  ! ${idea.warning}` : ""
    lines.push(`${index + 1}. ${idea.text}  (${idea.chars} chars · ${idea.style})${warning}`)
  })
  lines.push("")
  if (bestPick) {
    lines.push(`Best pick: "${bestPick}" (${Array.from(bestPick).length} characters)`)
    lines.push("")
  }
  lines.push("Tips")
  lines.push("• Keep subjects under 60 characters so phones show the whole line.")
  lines.push("• Put the specific detail first; inbox lists cut from the right.")
  lines.push("• Skip spam-trigger words like “free” and “guarantee” in cold outreach.")

  return {
    topic,
    recipient,
    messageType,
    subjects,
    bestPick,
    formattedReport: lines.join("\n"),
  }
}

/* ------------------------------------------------------------------ */
/* Blog titles & outline                                               */
/* ------------------------------------------------------------------ */

export type BlogAudience = "general" | "professionals" | "beginners" | "executives"

export type BlogDepth = "short" | "standard" | "comprehensive"

export interface BlogSection {
  heading: string
  subs: string[]
}

export interface BlogOutlineResult {
  topic: string
  audience: BlogAudience
  depth: BlogDepth
  titles: string[]
  outline: BlogSection[]
  keywords: string[]
  targetWords: number
  formattedReport: string
}

const AUDIENCE_LABEL: Record<BlogAudience, string> = {
  general: "General readers",
  professionals: "Working professionals",
  beginners: "Beginners",
  executives: "Executives",
}

const AUDIENCE_NOTE: Record<BlogAudience, string> = {
  general: "Define jargon in one line the first time it appears.",
  professionals: "Lead with the workflow win; they already know the basics.",
  beginners: "Open with the smallest first step and one worked example.",
  executives: "Front-load the outcome, cost, and what you need from them.",
}

const DEPTH_SECTIONS: Record<BlogDepth, number> = {
  short: 4,
  standard: 6,
  comprehensive: 8,
}

const DEPTH_WORDS: Record<BlogDepth, number> = {
  short: 800,
  standard: 1400,
  comprehensive: 2200,
}

const VERB_STARTS = new Set([
  "improve", "increase", "reduce", "build", "grow", "start", "use", "manage",
  "learn", "master", "create", "write", "choose", "find", "hire", "launch",
  "scale", "save", "plan", "run", "fix", "boost", "negotiate", "present",
  "clean", "organize", "prepare", "automate", "track", "measure", "send",
])

const TITLE_MINOR_WORDS = new Set([
  "a", "an", "the", "and", "or", "but", "for", "to", "of", "in", "on", "at",
  "with", "by", "from", "as", "vs",
])

function titleCase(value: string): string {
  return value
    .split(/\s+/)
    .map((word, index) =>
      index > 0 && TITLE_MINOR_WORDS.has(word.toLowerCase())
        ? word.toLowerCase()
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(" ")
}

function blogSubject(raw: string): string {
  let topic = raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?]+$/, "")
    .replace(/^(?:a|the)\s+/i, "")
    .replace(/^(?:how to|guide to|a guide to|the guide to)\s+/i, "")
  if (topic.length > 90) {
    const cut = topic.slice(0, 90)
    topic = cut.slice(0, cut.lastIndexOf(" ")) || cut
  }
  const hasContent = (topic.toLowerCase().match(/[a-z0-9]+/g) ?? []).some(
    (word) => word.length > 1 && !STOPWORDS.has(word),
  )
  return hasContent ? topic : "your topic"
}

function blogTitles(topic: string): string[] {
  const subject = blogSubject(topic)
  const lower = subject.charAt(0).toLowerCase() + subject.slice(1)
  const titled = titleCase(subject)
  const verbStart = VERB_STARTS.has(lower.split(/\s+/)[0])
  const year = new Date().getFullYear()

  const titles = verbStart
    ? [
        `How to ${titled}`,
        `${titled} in 10 Simple Steps`,
        `7 Practical Ways to ${lower}`,
        `The Beginner's Guide to ${lower}`,
        `${titled}: What Works and What Doesn't`,
        `${titled}: A Practical Checklist`,
        `${titled} Without the Guesswork`,
        `A Simpler Way to ${lower}`,
      ]
    : [
        `The Complete Guide to ${titled}`,
        `${titled}: 7 Practical Tips`,
        `What Nobody Tells You About ${titled}`,
        `The Beginner's Guide to ${titled}`,
        `${titled}: Common Mistakes and How to Avoid Them`,
        `How to Get Started with ${titled}`,
        `${titled} in ${year}: What Actually Works`,
        `A Practical Checklist for ${titled}`,
      ]

  return Array.from(new Set(titles))
}

function blogKeywords(topic: string): string[] {
  const subject = blogSubject(topic).toLowerCase()
  const tokens = (subject.match(/[a-z0-9]+/g) ?? []).filter(
    (word) => word.length > 2 && !STOPWORDS.has(word),
  )
  const keywords = new Set<string>([
    `${subject} checklist`,
    `${subject} examples`,
    `${subject} mistakes`,
    `${subject} for beginners`,
  ])
  for (const token of tokens.slice(0, 3)) {
    keywords.add(`${token} tips`)
    keywords.add(`${token} guide`)
  }
  return Array.from(keywords).slice(0, 10)
}

export function generateBlogOutline(
  topicInput: string,
  options: {
    audience?: BlogAudience
    depth?: BlogDepth
  } = {},
): BlogOutlineResult {
  const audience = options.audience ?? "general"
  const depth = options.depth ?? "standard"
  const rawTopic = topicInput.replace(/\s+/g, " ").trim()
  const topic = blogSubject(rawTopic)
  const lower = topic.charAt(0).toLowerCase() + topic.slice(1)

  const allSections: BlogSection[] = [
    {
      heading: `Why ${lower} matters right now`,
      subs: ["What changed recently", "Who feels this most"],
    },
    {
      heading: `${titleCase(topic)} basics: what you actually need`,
      subs: [
        "Key terms in plain English",
        "What you can safely ignore at the start",
      ],
    },
    {
      heading: `A step-by-step approach to ${lower}`,
      subs: [
        "The 20-minute starting routine",
        "How to keep momentum past week one",
      ],
    },
    {
      heading: "Common mistakes and how to avoid them",
      subs: ["Signs you are overcomplicating it", "A simple fix for each mistake"],
    },
    {
      heading: "Tools and shortcuts that save time",
      subs: ["What you can do from a phone", "What is worth paying for"],
    },
    {
      heading: "How to measure what is working",
      subs: ["Three numbers to watch", "When to change your approach"],
    },
    {
      heading: "Real-world examples",
      subs: ["A small-team example", "A solo example"],
    },
    {
      heading: "Frequently asked questions",
      subs: [
        `How long until ${lower} shows results?`,
        "What if it does not work for my situation?",
      ],
    },
  ]

  const outline = allSections.slice(0, DEPTH_SECTIONS[depth])
  const titles = blogTitles(rawTopic)
  const keywords = blogKeywords(rawTopic)
  const targetWords = DEPTH_WORDS[depth]

  const lines: string[] = []
  lines.push("Blog Title & Outline")
  lines.push("")
  lines.push(`Topic: ${rawTopic || topic}`)
  lines.push(`Audience: ${AUDIENCE_LABEL[audience]}`)
  lines.push(`Depth: ${depth} (~${formatInt(targetWords)} words)`)
  lines.push("")
  lines.push("Title ideas")
  titles.forEach((title, index) => lines.push(`${index + 1}. ${title}`))
  lines.push("")
  lines.push("Outline")
  outline.forEach((section, index) => {
    lines.push(`${index + 1}. ${section.heading}`)
    for (const sub of section.subs) lines.push(`   - ${sub}`)
  })
  lines.push("")
  lines.push("Target keywords")
  lines.push(keywords.join(", "))
  lines.push("")
  lines.push("Writing notes")
  lines.push(
    `• Intro: promise the outcome for ${AUDIENCE_LABEL[audience].toLowerCase()} in two sentences.`,
  )
  lines.push(`• ${AUDIENCE_NOTE[audience]}`)
  lines.push("• Close with one next step the reader can take today.")

  return {
    topic,
    audience,
    depth,
    titles,
    outline,
    keywords,
    targetWords,
    formattedReport: lines.join("\n"),
  }
}
