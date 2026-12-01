/**
 * Deterministic on-device study helpers. No network calls: results are derived
 * from the provided text with local heuristics so they work offline and keep
 * source material on the device.
 */

export interface StudySource {
  label: string
  text: string
}

const STOPWORDS = new Set([
  "a", "about", "above", "after", "again", "against", "all", "am", "an", "and",
  "any", "are", "as", "at", "be", "because", "been", "before", "being", "below",
  "between", "both", "but", "by", "can", "could", "did", "do", "does", "doing",
  "down", "during", "each", "few", "for", "from", "further", "had", "has",
  "have", "having", "he", "her", "here", "hers", "herself", "him", "himself",
  "his", "how", "i", "if", "in", "into", "is", "it", "its", "itself", "just",
  "me", "more", "most", "my", "myself", "no", "nor", "not", "now", "of", "off",
  "on", "once", "only", "or", "other", "our", "ours", "ourselves", "out",
  "over", "own", "same", "she", "should", "so", "some", "such", "than", "that",
  "the", "their", "theirs", "them", "themselves", "then", "there", "these",
  "they", "this", "those", "through", "to", "too", "under", "until", "up",
  "very", "was", "we", "were", "what", "when", "where", "which", "while", "who",
  "whom", "why", "will", "with", "would", "you", "your", "yours", "yourself",
  "yourselves", "also", "may", "might", "use", "used", "using", "one", "two",
  "three", "first", "second", "many", "much",
])

function cleanText(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim()
}

function splitSentences(text: string): string[] {
  return cleanText(text)
    .split(/(?<=[.!?])\s+|\n{2,}/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 20 && /[a-zA-Z]/.test(s))
}

function splitParagraphs(text: string): string[] {
  return cleanText(text)
    .split(/\n{2,}/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 0)
}

function words(text: string): string[] {
  return (text.toLowerCase().match(/\b[a-z][a-z'-]{2,}\b/g) ?? []).filter(
    (w) => !STOPWORDS.has(w),
  )
}

function topTerms(text: string, limit = 12): string[] {
  const freq = new Map<string, number>()
  for (const w of words(text)) freq.set(w, (freq.get(w) ?? 0) + 1)
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([w]) => w)
}

function titleCase(value: string): string {
  return value.replace(/\b[a-z]/g, (c) => c.toUpperCase())
}

function pickSentences(text: string, count: number): string[] {
  const sentences = splitSentences(text)
  if (sentences.length <= count) return sentences
  const freq = new Map<string, number>()
  for (const w of words(text)) freq.set(w, (freq.get(w) ?? 0) + 1)
  const scored = sentences.map((s, i) => {
    const tokens = words(s)
    const score = tokens.reduce((sum, t) => sum + (freq.get(t) ?? 0), 0) / Math.max(1, tokens.length)
    const positionBoost = i === 0 ? 1.5 : i < 3 ? 1.15 : 1
    return { s, i, score: score * positionBoost }
  })
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s)
}

function buildDefinition(term: string, sentences: string[]): string {
  const lower = term.toLowerCase()
  const match = sentences.find((s) => s.toLowerCase().includes(lower))
  if (match) return match.length > 180 ? `${match.slice(0, 177).trim()}…` : match
  return `${titleCase(term)} is a key concept mentioned in the source material.`
}

function combineSources(sources: StudySource[]): string {
  return sources
    .map((s) => `Source: ${s.label}\n${cleanText(s.text)}`)
    .join("\n\n")
}

function ensureText(text: string, label: string): string {
  const clean = cleanText(text)
  if (!clean) throw new Error(`${label} needs some text to work with.`)
  return clean
}

/* ------------------------------------------------------------------ */
/* Study guide                                                         */
/* ------------------------------------------------------------------ */

export interface StudyGuideResult {
  title: string
  keyConcepts: { term: string; explanation: string }[]
  sections: { heading: string; points: string[] }[]
  takeaways: string[]
  formattedReport: string
}

export function generateStudyGuide(input: string): StudyGuideResult {
  const text = ensureText(input, "Study guide")
  const sentences = splitSentences(text)
  const paragraphs = splitParagraphs(text)
  const terms = topTerms(text, 8)
  const keyConcepts = terms.slice(0, 6).map((term) => ({
    term: titleCase(term),
    explanation: buildDefinition(term, sentences),
  }))
  const sectionSource = paragraphs.length >= 3 ? paragraphs : sentences
  const sections = sectionSource.slice(0, 5).map((chunk, i) => {
    const chunkTerms = topTerms(chunk, 3)
    const heading = chunkTerms.length
      ? chunkTerms.map(titleCase).join(" / ")
      : `Section ${i + 1}`
    const points = splitSentences(chunk).slice(0, 3)
    return { heading, points: points.length ? points : [chunk.slice(0, 180)] }
  })
  const takeaways = pickSentences(text, 5).map((s) => s.replace(/\s+/g, " ").trim())

  const reportLines: string[] = []
  reportLines.push("# Study Guide")
  reportLines.push("")
  reportLines.push("## Key concepts")
  for (const concept of keyConcepts) {
    reportLines.push(`- **${concept.term}**: ${concept.explanation}`)
  }
  reportLines.push("")
  reportLines.push("## Sections")
  sections.forEach((section, i) => {
    reportLines.push(`### ${i + 1}. ${section.heading}`)
    for (const point of section.points) reportLines.push(`- ${point}`)
    reportLines.push("")
  })
  reportLines.push("## Key takeaways")
  for (const t of takeaways) reportLines.push(`- ${t}`)

  return {
    title: "Study Guide",
    keyConcepts,
    sections,
    takeaways,
    formattedReport: reportLines.join("\n").trim(),
  }
}

/* ------------------------------------------------------------------ */
/* Flashcards                                                          */
/* ------------------------------------------------------------------ */

export interface Flashcard {
  front: string
  back: string
  tag: string
}

export interface FlashcardsResult {
  cards: Flashcard[]
  formattedReport: string
}

export function generateFlashcards(input: string, count = 10): FlashcardsResult {
  const text = ensureText(input, "Flashcards")
  const sentences = splitSentences(text)
  const terms = topTerms(text, Math.max(6, count))
  const cards: Flashcard[] = []
  const used = new Set<string>()

  for (const term of terms) {
    if (cards.length >= count) break
    const sentence = sentences.find(
      (s) => s.toLowerCase().includes(term.toLowerCase()) && !used.has(s),
    )
    if (!sentence) continue
    used.add(sentence)
    const termLabel = titleCase(term)
    const back = sentence
    const front = sentence.toLowerCase().startsWith(term.toLowerCase())
      ? `What does the source say about ${termLabel}?`
      : `What is ${termLabel}?`
    cards.push({ front, back, tag: termLabel })
  }

  for (const sentence of sentences) {
    if (cards.length >= count) break
    if (used.has(sentence)) continue
    used.add(sentence)
    const topic = titleCase(topTerms(sentence, 1)[0] ?? "Concept")
    cards.push({
      front: `Explain this point about ${topic}.`,
      back: sentence,
      tag: topic,
    })
  }

  if (cards.length === 0) {
    throw new Error("Not enough readable content to generate flashcards.")
  }

  const lines: string[] = ["# Flashcards", "", `${cards.length} cards generated from your source.`, ""]
  cards.forEach((card, i) => {
    lines.push(`## Card ${i + 1} · ${card.tag}`)
    lines.push(`**Front:** ${card.front}`)
    lines.push(`**Back:** ${card.back}`)
    lines.push("")
  })

  return { cards, formattedReport: lines.join("\n").trim() }
}

/* ------------------------------------------------------------------ */
/* Quiz                                                                */
/* ------------------------------------------------------------------ */

export interface QuizQuestion {
  question: string
  options: string[]
  answer: string
  explanation: string
}

export interface QuizResult {
  questions: QuizQuestion[]
  formattedReport: string
}

export function generateQuiz(input: string, count = 6): QuizResult {
  const text = ensureText(input, "Quiz")
  const sentences = splitSentences(text)
  const terms = topTerms(text, Math.max(count + 4, 10)).map(titleCase)
  const questions: QuizQuestion[] = []

  for (let i = 0; i < sentences.length && questions.length < count; i++) {
    const sentence = sentences[i]
    const term = titleCase(topTerms(sentence, 1)[0] ?? terms[i % Math.max(1, terms.length)] ?? "Concept")
    const distractors = terms.filter((t) => t.toLowerCase() !== term.toLowerCase()).slice(0, 3)
    while (distractors.length < 3) distractors.push(`Option ${distractors.length + 1}`)
    const options = [term, ...distractors.slice(0, 3)]
    for (let j = options.length - 1; j > 0; j--) {
      const k = (i * 7 + j * 3) % (j + 1)
      ;[options[j], options[k]] = [options[k], options[j]]
    }
    questions.push({
      question: `Which concept is most closely related to this statement: "${sentence.slice(0, 140)}${sentence.length > 140 ? "…" : ""}"?`,
      options,
      answer: term,
      explanation: sentence,
    })
  }

  if (questions.length === 0) {
    throw new Error("Not enough readable content to generate a quiz.")
  }

  const lines: string[] = ["# Quiz", "", `${questions.length} practice questions from your source.`, ""]
  questions.forEach((q, i) => {
    lines.push(`## Question ${i + 1}`)
    lines.push(q.question)
    q.options.forEach((opt, j) => {
      const letter = String.fromCharCode(65 + j)
      lines.push(`${letter}. ${opt}`)
    })
    lines.push(`**Answer:** ${q.answer}`)
    lines.push(`**Why:** ${q.explanation}`)
    lines.push("")
  })

  return { questions, formattedReport: lines.join("\n").trim() }
}

/* ------------------------------------------------------------------ */
/* Mind map                                                            */
/* ------------------------------------------------------------------ */

export interface MindMapNode {
  label: string
  children: MindMapNode[]
}

export interface MindMapResult {
  root: MindMapNode
  formattedReport: string
}

export function generateMindMap(input: string): MindMapResult {
  const text = ensureText(input, "Mind map")
  const terms = topTerms(text, 6).map(titleCase)
  const sentences = splitSentences(text)
  const rootLabel = terms[0] ?? "Main topic"
  const branches = (terms.length ? terms : ["Topic"]).slice(0, 6).map((term) => {
    const related = sentences
      .filter((s) => s.toLowerCase().includes(term.toLowerCase()))
      .slice(0, 3)
      .map((s) => ({
        label: s.length > 90 ? `${s.slice(0, 87).trim()}…` : s,
        children: [],
      }))
    if (related.length === 0) {
      const fallback = topTerms(text, 12)
        .filter((t) => titleCase(t) !== term)
        .slice(0, 2)
        .map((t) => ({ label: titleCase(t), children: [] }))
      related.push(...fallback)
    }
    return { label: term, children: related }
  })

  const root: MindMapNode = { label: rootLabel, children: branches }
  const lines: string[] = ["# Mind Map", "", rootLabel]
  for (const branch of branches) {
    lines.push(`- ${branch.label}`)
    for (const child of branch.children) lines.push(`  - ${child.label}`)
  }

  return { root, formattedReport: lines.join("\n") }
}

/* ------------------------------------------------------------------ */
/* Video summary                                                       */
/* ------------------------------------------------------------------ */

export interface VideoSummaryResult {
  recap: string[]
  keyMoments: { title: string; detail: string }[]
  formattedReport: string
}

export function generateVideoSummary(input: string): VideoSummaryResult {
  const text = ensureText(input, "Video summary")
  const recap = pickSentences(text, 4)
  const terms = topTerms(text, 5).map(titleCase)
  const keyMoments = recap.map((sentence, i) => ({
    title: terms[i] ? `${terms[i]} recap` : `Moment ${i + 1}`,
    detail: sentence,
  }))
  const lines: string[] = ["# Video Summary", "", "## Quick recap"]
  for (const point of recap) lines.push(`- ${point}`)
  lines.push("", "## Key moments")
  keyMoments.forEach((m, i) => {
    lines.push(`${i + 1}. **${m.title}** — ${m.detail}`)
  })
  lines.push("", "_Tip: For best results, paste a transcript or class notes. Video files are summarized from extracted text when available._")
  return { recap, keyMoments, formattedReport: lines.join("\n") }
}

/* ------------------------------------------------------------------ */
/* Spaces                                                              */
/* ------------------------------------------------------------------ */

export interface SpaceAnswerResult {
  answer: string
  citations: { source: string; excerpt: string }[]
  formattedReport: string
}

export function answerFromSources(sources: StudySource[], question: string): SpaceAnswerResult {
  const q = cleanText(question)
  if (!q) throw new Error("Enter a question to ask your sources.")
  const usable = sources.filter((s) => cleanText(s.text).length > 0)
  if (usable.length === 0) throw new Error("Add at least one source with readable text.")

  const qTerms = words(q)
  const scored: { source: string; sentence: string; score: number }[] = []
  for (const source of usable) {
    for (const sentence of splitSentences(source.text)) {
      const sWords = new Set(words(sentence))
      let score = 0
      for (const t of qTerms) if (sWords.has(t)) score += 2
      if (sentence.toLowerCase().includes(q.toLowerCase())) score += 4
      if (score > 0) scored.push({ source: source.label, sentence, score })
    }
  }
  scored.sort((a, b) => b.score - a.score)
  const top = scored.slice(0, 3)
  const citations = top.map((t) => ({ source: t.source, excerpt: t.sentence }))
  const answer = top.length
    ? top.map((t) => t.sentence).join(" ")
    : `I couldn't find a direct match in your sources. Try asking with keywords that appear in your material.`
  const lines: string[] = ["# Space Answer", "", answer, ""]
  if (citations.length) {
    lines.push("## Sources")
    citations.forEach((c, i) => lines.push(`${i + 1}. **${c.source}** — ${c.excerpt}`))
  }
  return { answer, citations, formattedReport: lines.join("\n") }
}

export interface StudentSpaceResult {
  guide: StudyGuideResult
  flashcards: FlashcardsResult
  quiz: QuizResult
  formattedReport: string
}

export function buildStudentSpace(sources: StudySource[]): StudentSpaceResult {
  const text = combineSources(sources.filter((s) => cleanText(s.text)))
  const clean = ensureText(text, "Student Space")
  const guide = generateStudyGuide(clean)
  const flashcards = generateFlashcards(clean, 8)
  const quiz = generateQuiz(clean, 5)
  const lines = [
    "# Student Space",
    "",
    `Built from ${sources.filter((s) => cleanText(s.text)).length} source(s).`,
    "",
    guide.formattedReport,
    "",
    flashcards.formattedReport,
    "",
    quiz.formattedReport,
  ]
  return { guide, flashcards, quiz, formattedReport: lines.join("\n") }
}