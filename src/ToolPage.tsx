import { useState, useRef, useEffect, type FormEvent } from "react"

import DocumentPreviewModal from "./DocumentPreviewModal"

import ImageTablePreview from "./ImageTablePreview"

import PassportPhotoStudio from "./PassportPhotoStudio"

import ImageEditorStudio from "./ImageEditorStudio"
import ImageEnhanceStudio from "./ImageEnhanceStudio"

import HumanizerStudio from "./HumanizerStudio"

import BulkLettersStudio from "./BulkLettersStudio"

import SignStudio from "./SignStudio"

import { isPassportImageFile } from "./passportPhoto"

import { resolvePdfLockFiles } from "./pdfLockFiles"

import { isEditableImageFile } from "./imageEditing"

import {
  convertImageFormat,
  detectImageFormat,
  isConvertibleImageFile,
  type ImageConvertQuality,
  type ImageConvertTarget,
} from "./imageConversion"

import {
  assessImageTable,
  type ImageTable,
  type ImageTableAssessment,
} from "./imageTableReconstruction"

import QRCodeStudioModal, {
  hasSavedQrDesign,
  type QRCodeStudioModalHandle,
} from "./QRCodeStudioModal"

import QRPrintModal from "./QRPrintModal"

import MergeLoadingModal from "./MergeLoadingModal"

import { getEngineRunSince } from "./apiPoolService"

import ImageShowcaseDesigner, {
  ShowcaseMobileMockup,
  type ShowcaseMobileMockupProps,
} from "./ImageShowcaseDesigner"

import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Circle,
  Clock3,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileArchive,
  FileOutput,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  GripVertical,
  Image,
  Languages,
  Layers,
  LayoutGrid,
  List,
  LoaderCircle,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Monitor,
  Palette,
  PenLine,
  PenTool,
  Presentation,
  Printer,
  QrCode,
  Redo2,
  RefreshCw,
  RotateCw,
  Scissors,
  Search,
  Send,
  Share2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Stamp,
  Tags,
  Trash2,
  TriangleAlert,
  Type,
  Undo2,
  Upload,
  Users,
  Video,
  WandSparkles,
  Workflow,
  X,
} from "lucide-react"

import {
  converterDirectionLabel,
  converterGroupFor,
  converterMemberIds,
} from "./converterGroups"

import { toolFamilyFor } from "./toolFamilies"

import { tools as allTools, type Tool } from "./config"

import { useNotify } from "./Notifications"

import {
  download,
  generateQR,
  decodeQRFromImage,
  decodeQRFromImageData,
  generateVCardQR,
  generateEventQR,
  generateBatchQRs,
  parseBatchQRInput,
  mergePDFs,
  mergeWordFiles,
  type MergeWordOptions,
  rotatePDF,
  organizePDF,
  addPageNumbersPDF,
  redactPDF,
  inspectPDFMetadata,
  cleanPDFMetadata,
  cropResizePDF,
  flattenPDF,
  markdownHtmlToPDF,
  type RedactionRegion,
  type PDFMetadataInfo,
  textToPDF,
  splitPDF,
  compressPDF,
  editPDF,
  watermarkPDF,
  signPDF,
  securePDF,
  pdfToWord,
  pdfToPPT,
  pdfToExcel,
  wordToPDF,
  pptToPDF,
  excelToPDF,
  pdfToJPG,
  jpgToPDF,
  zipFiles,
  extractZipArchive,
  scanOCR,
  universalConvert,
  convertAndCompress,
  mergeAndCompress,
  splitAndCompress,
  detectFileType,
  extractPDFPages,
  reorderPDFPages,
  summarizeDocument,
  rewriteContent,
  translateText,
  detectLanguage,
  askDocumentAI,
  extractKeywords,
  analyzeSentiment,
  compareTexts,
  generateEmail,
  type SummarizeResult,
  type RewriteResult,
  type TranslationResult,
  type AskDocumentResult,
  type KeywordResult,
  type SentimentResult,
  type CompareResult,
  type EmailResult,
  type SupportedLanguage,
  type RewriteTone,
  type EmailPurpose,
  type EmailTone,
  type JobStatus,
  JOB_CANCELLED,
  type OutputResult,
  type MergePDFProgress,
  type ExtractedZipFile,
  type OCRResult,
  type PipelineMetricsResult,
  saveSessionDocument,
  getSessionDocuments,
  refreshSessionDocuments,
  deleteSessionDocument,
  clearSessionDocuments,
  filterDocuments,
  getSampleDocuments,
  reloadSampleDocuments,
  isDatabaseSupported,
  markDatabaseInitialized,
  dbSaveDocument,
  dbGetAllDocuments,
  dbGetDocument,
  dbDeleteDocument,
  dbClearAllDocuments,
  dbGetStorageStats,
  getDocumentScope,
  formatByteSize,
  type DatabaseStats,
  createMeetingState,
  sendChatMessage,
  createWhiteboardHistory,
  type SessionDocument,
  type MeetingState,
} from "./services"

import {
  analyzeTone,
  checkGrammarAndClarity,
  generateBlogOutline,
  generateSubjectLines,
  type BlogAudience,
  type BlogDepth,
  type BlogOutlineResult,
  type EmailMessageType,
  type GrammarCheckResult,
  type GrammarFocus,
  type SubjectLineResult,
  type ToneAnalysisResult,
} from "./aiWritingTools"

import {
  answerFromSources,
  buildStudentSpace,
  generateFlashcards,
  generateMindMap,
  generateQuiz,
  generateStudyGuide,
  generateVideoSummary,
  type FlashcardsResult,
  type MindMapResult,
  type QuizResult,
  type SpaceAnswerResult,
  type StudentSpaceResult,
  type StudyGuideResult,
  type VideoSummaryResult,
} from "./studyTools"

import {
  parseEDI,
  convertEDIToJSON,
  convertEDIToCSV,
  convertEDIToExcel,
  convertEDIToXML,
  convertEDIToReadableReport,
  convertDataToEDIX12,
  parseCSV,
  convertCSVToJSON,
  convertCSVToExcel,
  convertCSVToPDF,
  convertCSVToXML,
  convertCSVToSQL,
  convertCSVToMarkdown,
  reformatCSVDelimiter,
  analyzeBatchScript,
  convertBatchToPowerShell,
  convertBatchToBash,
  convertBatchToPython,
  generateBatchTemplate,
} from "./dataConversionService"

import { getCurrentUser, type UserAccount } from "./authService"
import { getToolPaymentStatus } from "./adminService"
import { trackToolEvent } from "./privacyTelemetry"
import QuickFeedback from "./QuickFeedback"

const STOPWORDS = new Set([
  "a",

  "about",

  "above",

  "after",

  "again",

  "against",

  "all",

  "am",

  "an",

  "and",

  "any",

  "are",

  "as",

  "at",

  "be",

  "because",

  "been",

  "before",

  "being",

  "below",

  "between",

  "both",

  "but",

  "by",

  "could",

  "did",

  "do",

  "does",

  "doing",

  "down",

  "during",

  "each",

  "few",

  "for",

  "from",

  "further",

  "had",

  "has",

  "have",

  "having",

  "he",

  "her",

  "here",

  "hers",

  "herself",

  "him",

  "himself",

  "his",

  "how",

  "i",

  "if",

  "in",

  "into",

  "is",

  "it",

  "its",

  "itself",

  "just",

  "me",

  "more",

  "most",

  "my",

  "myself",

  "no",

  "nor",

  "not",

  "now",

  "of",

  "off",

  "on",

  "once",

  "only",

  "or",

  "other",

  "our",

  "ours",

  "ourselves",

  "out",

  "over",

  "own",

  "same",

  "she",

  "should",

  "so",

  "some",

  "such",

  "than",

  "that",

  "the",

  "their",

  "theirs",

  "them",

  "themselves",

  "then",

  "there",

  "these",

  "they",

  "this",

  "those",

  "through",

  "to",

  "too",

  "under",

  "until",

  "up",

  "very",

  "was",

  "we",

  "were",

  "what",

  "when",

  "where",

  "which",

  "while",

  "who",

  "whom",

  "why",

  "with",

  "would",

  "you",

  "your",

  "yours",

  "yourself",

  "yourselves",
])

const POSITIVE_WORDS = new Set([
  "great",

  "good",

  "excellent",

  "positive",

  "best",

  "love",

  "amazing",

  "wonderful",

  "fantastic",

  "superb",

  "happy",

  "fast",

  "easy",

  "clean",

  "reliable",

  "efficient",

  "helpful",

  "delightful",

  "perfect",

  "innovative",

  "clear",

  "smooth",

  "strong",

  "benefit",

  "success",

  "achieve",

  "impressive",

  "outstanding",

  "valuable",

  "brilliant",

  "favorite",

  "secure",

  "intuitive",
])

const NEGATIVE_WORDS = new Set([
  "bad",

  "poor",

  "terrible",

  "awful",

  "negative",

  "worst",

  "hate",

  "slow",

  "hard",

  "difficult",

  "ugly",

  "buggy",

  "broken",

  "error",

  "fault",

  "problem",

  "fail",

  "failure",

  "issue",

  "risk",

  "danger",

  "warning",

  "trouble",

  "flaw",

  "defect",

  "annoying",

  "sad",

  "weak",

  "complicated",

  "confusing",

  "useless",
])

const TRANSLATION_MAPS: Record<string, Record<string, string>> = {
  Spanish: {
    hello: "hola",

    welcome: "bienvenido",

    document: "documento",

    file: "archivo",

    project: "proyecto",

    summary: "resumen",

    email: "correo electrónico",

    team: "equipo",

    work: "trabajo",

    meeting: "reunión",

    report: "informe",

    notes: "notas",

    results: "resultados",

    important: "importante",

    success: "éxito",

    future: "futuro",

    solution: "solución",

    today: "hoy",

    thank: "gracias",

    please: "por favor",
  },

  French: {
    hello: "bonjour",

    welcome: "bienvenue",

    document: "document",

    file: "fichier",

    project: "projet",

    summary: "résumé",

    email: "courriel",

    team: "équipe",

    work: "travail",

    meeting: "réunion",

    report: "rapport",

    notes: "notes",

    results: "résultats",

    important: "important",

    success: "succès",

    future: "avenir",

    solution: "solution",

    today: "aujourd'hui",

    thank: "merci",

    please: "s'il vous plaît",
  },

  German: {
    hello: "hallo",

    welcome: "willkommen",

    document: "Dokument",

    file: "Datei",

    project: "Projekt",

    summary: "Zusammenfassung",

    email: "E-Mail",

    team: "Team",

    work: "Arbeit",

    meeting: "Meeting",

    report: "Bericht",

    notes: "Notizen",

    results: "Ergebnisse",

    important: "wichtig",

    success: "Erfolg",

    future: "Zukunft",

    solution: "Lösung",

    today: "heute",

    thank: "danke",

    please: "bitte",
  },

  Japanese: {
    hello: "こんにちは",

    welcome: "ようこそ",

    document: "ドキュメント",

    file: "ファイル",

    project: "プロジェクト",

    summary: "要約",

    email: "メール",

    team: "チーム",

    work: "作業",

    meeting: "ミーティング",

    report: "レポート",

    notes: "メモ",

    results: "結果",

    important: "重要",

    success: "成功",

    future: "未来",

    solution: "解決策",

    today: "今日",

    thank: "ありがとう",

    please: "お願いします",
  },
}

function formatDisplayTimer(seconds: number): string {
  const safeSeconds = Math.max(0, seconds)

  const m = Math.floor(safeSeconds / 60)

  const s = Math.floor(safeSeconds % 60)

  return `${m}:${s.toString().padStart(2, "0")}`
}

function safeFormatByteSize(bytes: number): string {
  if (typeof formatByteSize === "function") {
    try {
      return formatByteSize(bytes)
    } catch {}
  }

  if (bytes < 1024) return `${bytes} B`

  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Tools whose service layer asks the cloud pool for an engine when a session exists.
 * Anything else always runs in the tab, so the privacy copy can be stated flatly.
 */
const BATCH_QR_STYLE_KEY = "masterfilepro-qr-batch-style-v1"

function readStoredBatchQrStyle(): {
  dark: string
  light: string
  ecl: "L" | "M" | "Q" | "H"
} {
  const fallback = { dark: "#17152c", light: "#ffffff", ecl: "M" as const }
  try {
    if (typeof localStorage === "undefined") return fallback
    const raw = localStorage.getItem(BATCH_QR_STYLE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object") return fallback
    const ecl = ["L", "M", "Q", "H"].includes(parsed.ecl)
      ? (parsed.ecl as "L" | "M" | "Q" | "H")
      : fallback.ecl
    return {
      dark: typeof parsed.dark === "string" ? parsed.dark : fallback.dark,
      light: typeof parsed.light === "string" ? parsed.light : fallback.light,
      ecl,
    }
  } catch {
    return fallback
  }
}

const CLOUD_ROUTED_TOOLS = new Set([
  "compress",
  "convert",
  "batch-convert",
  "convert-compress",
  "merge-compress",
  "split-compress",
  "pdf-to-word",
  "pdf-to-ppt",
  "pdf-to-excel",
  "image-to-excel",
  "ppt-to-pdf",
  "ocr",
])

const CANCELLABLE_TOOLS = new Set([
  "merge-pdf",
  "merge-word",
  "split-pdf",
  "compress",
  "pdf-to-word",
  "pdf-to-ppt",
  "image-to-excel",
  "pdf-to-excel",
  "ppt-to-pdf",
  "pdf-to-jpg",
  "ocr",
  "convert-compress",
  "merge-compress",
  "split-compress",
])

function AiInsightCard({
  label,
  metric,
  chips,
}: {
  label: string
  metric: string
  chips: string[]
}) {
  return (
    <div
      style={{
        width: "100%",
        padding: "14px 16px",
        borderRadius: "8px",
        border: "1px solid var(--border)",
        background: "var(--surface-hover, var(--bg))",
      }}
    >
      <div
        style={{
          fontSize: "11px",
          fontWeight: 600,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: "var(--muted)",
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: "22px",
          fontWeight: 700,
          lineHeight: 1.35,
          margin: "2px 0 10px",
          overflowWrap: "anywhere",
        }}
      >
        {metric}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
        {chips.map((chip, index) => (
          <span
            key={`${chip}-${index}`}
            style={{
              fontSize: "12px",
              padding: "3px 10px",
              borderRadius: "999px",
              background: "var(--badge-bg)",
              border: "1px solid var(--border)",
            }}
          >
            {chip}
          </span>
        ))}
      </div>
    </div>
  )
}

export default function ToolPage({
  tool,

  onComplete,

  initialFiles,

  navigate,

  currentUser,
}: {
  tool: Tool

  onComplete: (name: string) => void

  initialFiles?: File[]

  navigate?: (id: string, initialFiles?: File[]) => void

  currentUser?: UserAccount | null
}) {
  const notify = useNotify()

  // State

  const [files, setFiles] = useState<File[]>(() =>
    ["passport-photo", "image-crop", "image-resize", "edit-image"].includes(tool.id)
      ? (initialFiles || []).slice(0, 1)
      : initialFiles || [],
  )

  const [error, setError] = useState("")

  const [status, setStatus] = useState<JobStatus>("idle")

  const isProcessing = status === "processing"

  const [result, setResultState] = useState<OutputResult>()

  const [imageTableRun, setImageTableRun] = useState<{
    sourceFile: File
    table: ImageTable
    assessment: ImageTableAssessment
    needsCloud: boolean
    source: "local" | "cloud"
  } | null>(null)

  const [imageTableExporting, setImageTableExporting] = useState(false)

  const [imageTableCloudBusy, setImageTableCloudBusy] = useState(false)

  const [imageTableCloudError, setImageTableCloudError] = useState("")

  // Which engine actually finished the job, so the result can name where the document
  // went instead of promising browser-only processing that a cloud failover breaks.
  const [engineRun, setEngineRun] = useState<{ name: string; provider: string } | null>(null)

  const jobStartedAtRef = useRef(0)

  const [qr, setQr] = useState("")

  const qrStudioRef = useRef<QRCodeStudioModalHandle | null>(null)

  const toolSwitchRef = useRef<HTMLDivElement | null>(null)

  // The switcher scrolls horizontally once a family outgrows the line, so keep
  // the active tab centered instead of leaving it off-screen on deep members.
  useEffect(() => {
    const wrap = toolSwitchRef.current
    const active = wrap?.querySelector<HTMLElement>(".tool-switch-option.active")
    if (!active) return
    const frame = requestAnimationFrame(() =>
      active.scrollIntoView({ inline: "center", block: "nearest" }),
    )
    return () => cancelAnimationFrame(frame)
  }, [tool.id])

  // Keep generated codes in the design saved for this tool; fall back to the
  // plain generator when the user has never applied one here.
  async function renderStyledQr(payload: string, fallback: string) {
    if (hasSavedQrDesign(tool.id) && qrStudioRef.current) {
      try {
        return await qrStudioRef.current.renderValue(payload)
      } catch {
        return fallback
      }
    }
    return fallback
  }

  const [showQRStudio, setShowQRStudio] = useState(false)

  const [showQRPrint, setShowQRPrint] = useState(false)

  const [rawQrPayload, setRawQrPayload] = useState("")

  const isHostedShowcaseQr = rawQrPayload.includes("#showcase")

  const [kind, setKind] = useState(() => {
    if (tool.id === "qr" && typeof window !== "undefined") {
      try {
        const preset = window.sessionStorage?.getItem("masterfilepro-qr-kind-preset")
        if (preset) {
          window.sessionStorage.removeItem("masterfilepro-qr-kind-preset")
          return preset
        }
      } catch {}
    }
    return "URL"
  })

  const [value, setValue] = useState("")

  const [extra, setExtra] = useState("")

  const [showcasePreviewData, setShowcasePreviewData] =
    useState<ShowcaseMobileMockupProps>({
      theme: "glassmorphism",

      customColors: { startColor: "#4f46e5", endColor: "#ec4899" },

      title: "",

      description: "",

      badgeText: "",

      imageDataUrl: "",

      downloadAllowed: true,

      ctaEnabled: false,

      ctaLabel: "Visit Website",
    })

  const [showcaseResultTab, setShowcaseResultTab] = useState<"qr" | "preview">(
    "qr",
  )

  const [title, setTitle] = useState("")

  const [textOutput, setTextOutput] = useState("")

  const [optionA, setOptionA] = useState("")

  const [optionB, setOptionB] = useState("")

  // Document Preview Modal

  const [showPreviewModal, setShowPreviewModal] = useState(false)

  const [mergeProgress, setMergeProgress] = useState<MergePDFProgress | null>(
    null,
  )

  const fileDragIndexRef = useRef<number | null>(null)
  const jobControllerRef = useRef<AbortController | null>(null)
  const jobGenerationRef = useRef(0)
  const formRef = useRef<HTMLFormElement>(null)
  const resultPanelRef = useRef<HTMLElement>(null)
  const previousStatusRef = useRef<JobStatus>("idle")
  const [jobCancellable, setJobCancellable] = useState(false)
  const [fileDragSourceIndex, setFileDragSourceIndex] = useState<number | null>(
    null,
  )
  const [fileDragOverIndex, setFileDragOverIndex] = useState<number | null>(
    null,
  )

  // Drag & Drop Feedback State

  const [isDropzoneDragging, setIsDropzoneDragging] = useState(false)

  const [dropSuccessState, setDropSuccessState] = useState<{
    count: number

    names: string[]
  } | null>(null)

  const dropSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const previewModalMode = ((): "merge" | "split" | "rotate" | "arrange" => {
    if (tool.id === "split-pdf" || tool.id === "split-compress") return "split"

    if (tool.id === "rotate-pdf") return "rotate"

    return "merge"
  })()

  // Milestone 4 State

  const [zipMode, setZipMode] = useState<"create" | "extract">("create")

  const [extractedFiles, setExtractedFiles] = useState<ExtractedZipFile[]>([])

  const [ocrResult, setOcrResult] = useState<OCRResult | null>(null)

  const [pipelineStep, setPipelineStep] = useState<{
    current: number

    total: number

    label: string
  } | null>(null)

  const [pipelineMetrics, setPipelineMetrics] =
    useState<PipelineMetricsResult | null>(null)

  const [ocrContrast, setOcrContrast] = useState(true)

  const [ocrInvert, setOcrInvert] = useState(false)

  const [ocrClean, setOcrClean] = useState(true)

  const [stripMeta, setStripMeta] = useState(true)

  const [copiedText, setCopiedText] = useState(false)

  const [downloadSuccessName, setDownloadSuccessName] = useState<string | null>(
    null,
  )

  const [isZipping, setIsZipping] = useState(false)

  // In-Browser Storage Vault State

  const [isSavedInVault, setIsSavedInVault] = useState(false)

  const handleSaveResultToBrowserVault = (res: OutputResult) => {
    if (!res || !res.blob) return

    const saved = saveSessionDocument({
      name: res.name,

      toolSource: tool.name,

      blob: res.blob,

      rawSize: res.blob.size,
    })

    if (
      saved &&
      typeof isDatabaseSupported === "function" &&
      isDatabaseSupported() &&
      typeof dbSaveDocument === "function"
    ) {
      dbSaveDocument(saved).catch(() => {})
    }

    setIsSavedInVault(true)

    if (typeof getSessionDocuments === "function") {
      setSessionDocs(getSessionDocuments())
    }
  }

  const handleDownload = (res: OutputResult) => {
    trackToolEvent("download_started", tool.id)
    download(res)

    setDownloadSuccessName(res.name)

    notify.success(
      `"${res.name}" download started. Check your browser's Downloads folder.`,
    )

    setTimeout(() => setDownloadSuccessName(null), 3500)
  }

  async function handleImageTableExport(table: ImageTable) {
    if (!imageTableRun) return
    const scope = getDocumentScope()
    setImageTableExporting(true)
    try {
      const { exportImageTableToXlsx } = await import("./imageTableService")
      if (getDocumentScope() !== scope) return
      const output = await exportImageTableToXlsx(
        table,
        imageTableRun.sourceFile.name,
      )
      if (getDocumentScope() !== scope) return
      handleDownload(output)
      onComplete(tool.name)
    } finally {
      if (getDocumentScope() === scope) setImageTableExporting(false)
    }
  }

  async function handleImageTableCloud() {
    if (!imageTableRun || !currentUser) return
    const scope = getDocumentScope()
    const sourceFile = imageTableRun.sourceFile
    const controller = new AbortController()
    const abort = () => controller.abort()
    window.addEventListener("masterfilepro-auth-change", abort, { once: true })
    setImageTableCloudBusy(true)
    setImageTableCloudError("")
    try {
      const { extractImageTableWithCloud } = await import("./imageTableService")
      if (getDocumentScope() !== scope) return
      const run = await extractImageTableWithCloud(sourceFile, {
        signal: controller.signal,
        onProgress: (stage) => {
          if (getDocumentScope() === scope) {
            setPipelineStep({ current: 1, total: 3, label: stage })
          }
        },
      })
      if (getDocumentScope() !== scope) return
      setImageTableRun((current) =>
        current?.sourceFile === sourceFile ? { ...current, ...run } : current,
      )
      notify("Cloud-assisted table is ready. Review the cells before exporting.", "success")
    } catch (error) {
      if (getDocumentScope() !== scope) return
      setImageTableCloudError(
        error instanceof Error
          ? error.message
          : "Cloud extraction failed. Your local result is still available.",
      )
    } finally {
      window.removeEventListener("masterfilepro-auth-change", abort)
      if (getDocumentScope() === scope) {
        setImageTableCloudBusy(false)
        setPipelineStep(null)
      }
    }
  }

  const handleDownloadAsZip = async (res: OutputResult) => {
    const scope = getDocumentScope()
    try {
      setIsZipping(true)

      const zipRes = await zipFiles([{ name: res.name, data: res.blob }], {
        archiveName: `${res.name.replace(/\.[^/.]+$/, "")}.zip`,
      })
      if (getDocumentScope() !== scope) return

      trackToolEvent("download_started", tool.id)
      download(zipRes)

      notify.success(
        `"${zipRes.name}" ZIP download started. Check your Downloads folder.`,
      )
    } catch (err: any) {
      if (getDocumentScope() === scope) {
        notify(err?.message || "Failed to package as ZIP.", "error")
      }
    } finally {
      if (getDocumentScope() === scope) setIsZipping(false)
    }
  }

  // Milestone 5 AI Text Suite State

  const [summaryMode, setSummaryMode] = useState<"sentences" | "percentage">(
    "sentences",
  )

  const [summaryLength, setSummaryLength] = useState(3)

  const [summaryFormat, setSummaryFormat] =
    useState<"bullet" | "narrative" | "executive">("bullet")

  const [rewriteTone, setRewriteTone] = useState<RewriteTone>("Professional")

  const [transSourceLang, setTransSourceLang] =
    useState<SupportedLanguage | "auto">("auto")

  const [transTargetLang, setTransTargetLang] =
    useState<SupportedLanguage>("Spanish")

  const [askQuestion, setAskQuestion] = useState("")

  const [keywordMax, setKeywordMax] = useState(10)

  const [keywordNgrams, setKeywordNgrams] = useState(true)

  const [sentimentDetailed, setSentimentDetailed] = useState(false)

  const [compareGranularity, setCompareGranularity] =
    useState<"lines" | "words" | "characters">("lines")

  const [compareIgnoreWhitespace, setCompareIgnoreWhitespace] = useState(false)

  const [emailPurpose, setEmailPurpose] = useState<EmailPurpose>("follow-up")

  const [emailTone, setEmailTone] = useState<EmailTone>("professional")

  const [emailRecipient, setEmailRecipient] = useState("")

  const [emailSubject, setEmailSubject] = useState("")

  const [emailCTA, setEmailCTA] = useState("")

  const [loadedDocName, setLoadedDocName] = useState("")

  const [extractingPdf, setExtractingPdf] = useState(false)

  // Rich AI text results state

  const [aiSummarizeResult, setAiSummarizeResult] =
    useState<SummarizeResult | null>(null)

  const [aiRewriteResult, setAiRewriteResult] = useState<RewriteResult | null>(
    null,
  )

  const [aiTranslationResult, setAiTranslationResult] =
    useState<TranslationResult | null>(null)

  const [aiAskResult, setAiAskResult] = useState<AskDocumentResult | null>(null)

  const [aiKeywordResult, setAiKeywordResult] = useState<KeywordResult | null>(
    null,
  )

  const [aiSentimentResult, setAiSentimentResult] =
    useState<SentimentResult | null>(null)

  const [aiCompareResult, setAiCompareResult] = useState<CompareResult | null>(
    null,
  )

  const [aiEmailResult, setAiEmailResult] = useState<EmailResult | null>(null)

  const [aiGrammarResult, setAiGrammarResult] =
    useState<GrammarCheckResult | null>(null)

  const [aiToneResult, setAiToneResult] = useState<ToneAnalysisResult | null>(
    null,
  )

  const [aiSubjectResult, setAiSubjectResult] =
    useState<SubjectLineResult | null>(null)

  const [aiOutlineResult, setAiOutlineResult] =
    useState<BlogOutlineResult | null>(null)
  const [studyGuideResult, setStudyGuideResult] =
    useState<StudyGuideResult | null>(null)
  const [flashcardsResult, setFlashcardsResult] =
    useState<FlashcardsResult | null>(null)
  const [quizResult, setQuizResult] = useState<QuizResult | null>(null)
  const [mindMapResult, setMindMapResult] = useState<MindMapResult | null>(null)
  const [videoSummaryResult, setVideoSummaryResult] =
    useState<VideoSummaryResult | null>(null)
  const [spaceAnswerResult, setSpaceAnswerResult] =
    useState<SpaceAnswerResult | null>(null)
  const [studentSpaceResult, setStudentSpaceResult] =
    useState<StudentSpaceResult | null>(null)

  // Interactive Whiteboard state

  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const isDrawingRef = useRef(false)

  const [brushColor, setBrushColor] = useState("#0f172a")

  const [brushSize, setBrushSize] = useState(5)

  const [activeShapeTool, setActiveShapeTool] =
    useState<"pen" | "eraser" | "line" | "rect" | "circle" | "text">("pen")

  const whiteboardHistoryRef = useRef<any>(
    typeof createWhiteboardHistory === "function"
      ? createWhiteboardHistory(30)
      : {
          push: () => {},

          undo: () => null,

          redo: () => null,

          canUndo: () => false,

          canRedo: () => false,

          clear: () => {},

          getDepth: () => 0,
        },
  )

  const [canUndo, setCanUndo] = useState(false)

  const [canRedo, setCanRedo] = useState(false)

  const snapshotRef = useRef<ImageData | null>(null)

  interface WhiteboardPoint {
    x: number

    y: number
  }

  const startPosRef = useRef<WhiteboardPoint | null>(null)

  const whiteboardRenderSeqRef = useRef<number>(0)

  // Interactive Signature Pad state for sign-pdf

  const sigCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const isSigDrawingRef = useRef(false)

  const [sigHasDrawn, setSigHasDrawn] = useState(false)

  const [showWifiPassword, setShowWifiPassword] = useState(false)

  const [showDocPassword, setShowDocPassword] = useState(false)

  // Extended PDF & Document tools state
  const [orgPages, setOrgPages] = useState<number[]>([])
  const [orgThumbs, setOrgThumbs] = useState<string[]>([])
  const [orgLoading, setOrgLoading] = useState(false)

  const [redactPageNum, setRedactPageNum] = useState(1)
  const [redactTotalPages, setRedactTotalPages] = useState(1)
  const [redactPageImg, setRedactPageImg] = useState<string | null>(null)
  const [redactBoxes, setRedactBoxes] = useState<RedactionRegion[]>([])
  const [redactDragStart, setRedactDragStart] = useState<{ x: number; y: number } | null>(null)
  const [redactDragCur, setRedactDragCur] = useState<{ x: number; y: number } | null>(null)

  const [pdfMeta, setPdfMeta] = useState<PDFMetadataInfo | null>(null)
  const [metaStripAll, setMetaStripAll] = useState(true)
  const [metaEditTitle, setMetaEditTitle] = useState("")
  const [metaEditAuthor, setMetaEditAuthor] = useState("")
  const [metaEditSubject, setMetaEditSubject] = useState("")
  const [metaEditKeywords, setMetaEditKeywords] = useState("")

  // QR & Sharing tools state
  const [vcardWebsite, setVcardWebsite] = useState("")
  const [vcardAddress, setVcardAddress] = useState("")
  const [batchQrStyle] = useState(() => readStoredBatchQrStyle())
  const [batchQrDark, setBatchQrDark] = useState(batchQrStyle.dark)
  const [batchQrLight, setBatchQrLight] = useState(batchQrStyle.light)
  const [batchQrEcl, setBatchQrEcl] = useState<"L" | "M" | "Q" | "H">(
    batchQrStyle.ecl,
  )
  const [qrCamActive, setQrCamActive] = useState(false)
  const qrVideoRef = useRef<HTMLVideoElement | null>(null)
  const qrStreamRef = useRef<MediaStream | null>(null)

  const stopQrCamera = () => {
    if (qrStreamRef.current) {
      qrStreamRef.current.getTracks().forEach((t) => t.stop())
      qrStreamRef.current = null
    }
    setQrCamActive(false)
  }

  useEffect(() => {
    return () => {
      if (qrStreamRef.current) {
        qrStreamRef.current.getTracks().forEach((t) => t.stop())
        qrStreamRef.current = null
      }
    }
  }, [tool.id])

  // Keep the batch styling chosen on the QR batch tool for the next visit.
  useEffect(() => {
    if (tool.id !== "qr-batch") return
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(
          BATCH_QR_STYLE_KEY,
          JSON.stringify({
            dark: batchQrDark,
            light: batchQrLight,
            ecl: batchQrEcl,
          }),
        )
      }
    } catch {}
  }, [tool.id, batchQrDark, batchQrLight, batchQrEcl])

  // Auto-load visual state when PDF changes for organize-pdf, redact-pdf, metadata-pdf
  useEffect(() => {
    const f = files[0]
    if (!f) {
      setOrgPages([])
      setOrgThumbs([])
      setRedactPageImg(null)
      setRedactBoxes([])
      setPdfMeta(null)
      return
    }
    let cancelled = false
    if (tool.id === "organize-pdf") {
      setOrgLoading(true)
      ;(async () => {
        try {
          const { PDFDocument } = await import("pdf-lib")
          const { renderPdfPageToDataUrl } = await import("./pdfEngine")
          const buf = await f.arrayBuffer()
          const doc = await PDFDocument.load(buf, { ignoreEncryption: true })
          const count = doc.getPageCount()
          if (cancelled) return
          setOrgPages(Array.from({ length: count }, (_, i) => i + 1))
          const thumbs: string[] = []
          const maxPreview = Math.min(count, 24)
          for (let p = 1; p <= maxPreview; p++) {
            const url = await renderPdfPageToDataUrl(buf, p, 0.5).catch(() => null)
            thumbs.push(url || "")
          }
          if (!cancelled) setOrgThumbs(thumbs)
        } catch {
          if (!cancelled) setOrgPages([])
        } finally {
          if (!cancelled) setOrgLoading(false)
        }
      })()
    } else if (tool.id === "redact-pdf") {
      ;(async () => {
        try {
          const { PDFDocument } = await import("pdf-lib")
          const buf = await f.arrayBuffer()
          const doc = await PDFDocument.load(buf, { ignoreEncryption: true })
          if (!cancelled) {
            setRedactTotalPages(Math.max(1, doc.getPageCount()))
            setRedactPageNum(1)
            setRedactBoxes([])
          }
        } catch {}
      })()
    } else if (tool.id === "metadata-pdf") {
      inspectPDFMetadata(f)
        .then((m) => {
          if (cancelled) return
          setPdfMeta(m)
          setMetaEditTitle(m.title)
          setMetaEditAuthor(m.author)
          setMetaEditSubject(m.subject)
          setMetaEditKeywords(m.keywords)
        })
        .catch(() => {})
    }
    return () => {
      cancelled = true
    }
  }, [files, tool.id])

  useEffect(() => {
    if (tool.id !== "redact-pdf" || !files[0]) return
    let cancelled = false
    import("./pdfEngine")
      .then((m) => m.renderPdfPageToDataUrl(files[0], redactPageNum, 1.4))
      .then((url) => {
        if (!cancelled) setRedactPageImg(url || null)
      })
      .catch(() => {
        if (!cancelled) setRedactPageImg(null)
      })
    return () => {
      cancelled = true
    }
  }, [tool.id, files, redactPageNum])

  const [sigInkColor, setSigInkColor] = useState("#0f172a")

  const SIGNATURE_INK_COLORS = [
    { hex: "#0f172a", label: "Black" },
    { hex: "#1d4ed8", label: "Royal Blue" },
    { hex: "#0284c7", label: "Sky Blue" },
    { hex: "#4338ca", label: "Indigo" },
    { hex: "#7c3aed", label: "Purple" },
    { hex: "#dc2626", label: "Red" },
    { hex: "#059669", label: "Green" },
    { hex: "#d97706", label: "Amber" },
    { hex: "#be185d", label: "Pink" },
    { hex: "#475569", label: "Slate" },
  ]

  const handleSelectSigInkColor = (newColor: string) => {
    setSigInkColor(newColor)
    const canvas = sigCanvasRef.current
    if (!canvas || !sigHasDrawn) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.save()
    ctx.globalCompositeOperation = "source-in"
    ctx.fillStyle = newColor
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.restore()
  }

  // Interactive Meetings state

  const [inMeeting, setInMeeting] = useState(false)

  const [micMuted, setMicMuted] = useState(false)

  const [cameraOff, setCameraOff] = useState(false)

  const [isScreenSharing, setIsScreenSharing] = useState(false)

  const [meetingTimer, setMeetingTimer] = useState(0)

  const [meetingRoomKey, setMeetingRoomKey] = useState("masterfile-room-844")

  const [sidebarTab, setSidebarTab] = useState<"chat" | "participants">("chat")

  const [chatMessages, setChatMessages] = useState<Array<{
    id: string

    sender: string

    text: string

    time: string
  }>>(() => {
    if (typeof createMeetingState === "function") {
      try {
        return createMeetingState().chatMessages
      } catch {}
    }

    return [
      {
        id: "msg-1",

        sender: "System",

        text: "Room connected with peer-to-peer browser encryption.",

        time: "10:30 AM",
      },

      {
        id: "msg-2",

        sender: "Sarah Chen",

        text: "Hey team! Ready to review the document conversions and whiteboard.",

        time: "10:31 AM",
      },

      {
        id: "msg-3",

        sender: "Marcus Vance",

        text: "Audio transcription engine is running smoothly. Sharing notes shortly.",

        time: "10:32 AM",
      },
    ]
  })

  const [chatInput, setChatInput] = useState("")

  // Stored session documents for `documents`

  const [sessionDocs, setSessionDocs] = useState<SessionDocument[]>(() => {
    if (typeof getSessionDocuments === "function") {
      try {
        return getSessionDocuments()
      } catch {}
    }

    return [
      {
        id: "sample-doc-1",

        name: "Masterfilepro_Quickstart_Guide.pdf",

        size: "245.8 KB",

        rawSize: 251658,

        time: "10:00 AM",

        category: "pdf",

        toolSource: "Workspace Guide",

        contentSnippet:
          "Welcome to Masterfilepro Workspace. All creative and conversion tools run completely client-side in your browser.",
      },

      {
        id: "sample-doc-2",

        name: "Quarterly_Financial_Summary.xlsx",

        size: "84.2 KB",

        rawSize: 86220,

        time: "10:15 AM",

        category: "sheets",

        toolSource: "Excel to PDF",

        contentSnippet:
          "Q4 Financial Overview: Revenue grew 28% QoQ with operational margin expansion across all digital product lines.",
      },

      {
        id: "sample-doc-3",

        name: "Architecture_Design_Notes.docx",

        size: "112.5 KB",

        rawSize: 115200,

        time: "10:30 AM",

        category: "docs",

        toolSource: "PDF to Word",

        contentSnippet:
          "System Architecture & Security: Zero external API requirements, instant in-browser WebAssembly and Web Worker pipelines.",
      },

      {
        id: "sample-doc-4",

        name: "System_Architecture_Diagram.png",

        size: "320.0 KB",

        rawSize: 327680,

        time: "10:45 AM",

        category: "images",

        toolSource: "Whiteboards",

        contentSnippet:
          "PNG graphic export of collaboration whiteboard architecture diagram with multi-tiered client-side data flows.",
      },
    ]
  })

  const [docSearch, setDocSearch] = useState("")

  const [docCategory, setDocCategory] = useState("all")

  const [docViewMode, setDocViewMode] = useState<"table" | "grid">("table")

  const [previewDoc, setPreviewDoc] = useState<SessionDocument | null>(null)

  const [dbStats, setDbStats] = useState<DatabaseStats | null>(null)

  const [deleteConfirmDoc, setDeleteConfirmDoc] =
    useState<SessionDocument | null>(null)

  const [showClearConfirm, setShowClearConfirm] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") return

    const refreshDocuments = () => {
      jobGenerationRef.current += 1
      jobControllerRef.current?.abort()
      jobControllerRef.current = null
      setStatus("idle")
      setJobCancellable(false)

      const scope = getDocumentScope()
      setSessionDocs(getSessionDocuments())
      setPreviewDoc(null)
      setDeleteConfirmDoc(null)
      setDbStats(null)
      if (isDatabaseSupported()) {
        void refreshSessionDocuments()
          .then((docs) => {
            if (getDocumentScope() === scope) setSessionDocs(docs)
          })
          .catch(() => {})
        void dbGetStorageStats()
          .then((stats) => {
            if (getDocumentScope() === scope) setDbStats(stats)
          })
          .catch(() => {})
      }
    }

    window.addEventListener("masterfilepro-auth-change", refreshDocuments)
    return () =>
      window.removeEventListener("masterfilepro-auth-change", refreshDocuments)
  }, [])

  // Hydrate documents and storage stats from persistent IndexedDB database on mount

  useEffect(() => {
    trackToolEvent("tool_opened", tool.id)
  }, [tool.id])

  useEffect(() => {
    if (status !== "completed" || previousStatusRef.current === "completed") {
      previousStatusRef.current = status
      return
    }

    previousStatusRef.current = status
    const hasResult = Boolean(
      result || textOutput || qr || imageTableRun || ocrResult || extractedFiles.length,
    )
    if (!hasResult) return

    trackToolEvent("result_ready", tool.id)
    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const frame = requestAnimationFrame(() => {
      resultPanelRef.current?.focus({ preventScroll: true })
      resultPanelRef.current?.scrollIntoView({
        behavior: reduceMotion ? "auto" : "smooth",
        block: "start",
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [status, result, textOutput, qr, imageTableRun, ocrResult, extractedFiles.length, tool.id])

  useEffect(
    () => () => {
      jobGenerationRef.current += 1
    },
    [],
  )

  useEffect(() => {
    if (
      tool.id === "documents" &&
      typeof window !== "undefined" &&
      isDatabaseSupported()
    ) {
      const scope = getDocumentScope()
      void refreshSessionDocuments()
        .then((docs) => {
          if (getDocumentScope() === scope) setSessionDocs(docs)
        })
        .catch(() => {})

      void dbGetStorageStats()
        .then((stats) => {
          if (getDocumentScope() === scope) setDbStats(stats)
        })
        .catch(() => {})
    }
  }, [tool.id])

  // Pre-load staged files from quick-launch or routing

  useEffect(() => {
    if (initialFiles && initialFiles.length > 0) {
      const isSingleImageTool = ["passport-photo", "image-crop", "image-resize", "edit-image"].includes(tool.id)
      const stagedFiles = isSingleImageTool ? initialFiles.slice(0, 1) : initialFiles
      const stagedImage = stagedFiles[0]
      if (
        isSingleImageTool &&
        stagedImage &&
        (!(tool.id === "passport-photo" ? isPassportImageFile(stagedImage) : isEditableImageFile(stagedImage)) ||
          stagedImage.size > 25 * 1024 * 1024)
      ) {
        setFiles([])
        setError("Choose one JPG, PNG, WebP, or AVIF image smaller than 25 MB.")
        return
      }
      trackToolEvent("file_added", tool.id)
      const isFileTool = [
        "merge-pdf",
        "merge-word",

        "split-pdf",
        "organize-pdf",
        "page-numbers-pdf",
        "redact-pdf",
        "metadata-pdf",
        "crop-pdf",
        "flatten-pdf",

        "compress",

        "rotate-pdf",

        "watermark",

        "password",

        "sign-pdf",

        "edit-pdf",

        "pdf-to-word",

        "pdf-to-ppt",

        "pdf-to-excel",

        "image-to-excel",

        "image-crop",

        "image-resize",

        "edit-image",

        "passport-photo",

        "word-to-pdf",

        "ppt-to-pdf",

        "excel-to-pdf",

        "pdf-to-jpg",

        "jpg-to-pdf",

        "zip",

        "ocr",

        "convert",

        "convert-compress",

        "merge-compress",

        "split-compress",

        "documents",
      ].includes(tool.id)

      if (isFileTool) {
        setFiles(
          stagedFiles,
        )
        setImageTableRun(null)
      } else if (tool.category === "AI text tools") {
        const file = initialFiles[0]

        if (file) {
          setLoadedDocName(file.name)

          if (file.name.toLowerCase().endsWith(".pdf")) {
            setExtractingPdf(true)

            file

              .arrayBuffer()

              .then((buf) => extractPDFPages(buf))

              .then((pages) => {
                const fullText = pages

                  .map((p) => p.fullText)

                  .filter(Boolean)

                  .join("\n\n")

                if (fullText.trim()) setValue(fullText)
              })

              .catch(console.error)

              .finally(() => setExtractingPdf(false))
          } else if (
            file.type.startsWith("text/") ||
            file.name.endsWith(".txt") ||
            file.name.endsWith(".md")
          ) {
            file

              .text()

              .then((text) => setValue(text))

              .catch(console.error)
          }
        }
      }
    }
  }, [initialFiles, tool.id])

  // Timer for active meeting

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>

    if (inMeeting) {
      interval = setInterval(() => setMeetingTimer((t) => t + 1), 1000)
    }

    return () => clearInterval(interval)
  }, [inMeeting])

  // Whiteboard canvas setup

  useEffect(() => {
    if (tool.id !== "whiteboards") return

    const canvas = canvasRef.current

    if (!canvas || typeof canvas.getContext !== "function") return

    const ctx = canvas.getContext("2d")

    if (!ctx) return

    ctx.lineCap = "round"

    ctx.lineJoin = "round"

    if (whiteboardHistoryRef.current.getDepth() === 0) {
      ctx.fillStyle = "#ffffff"

      ctx.fillRect(0, 0, canvas.width, canvas.height)

      try {
        whiteboardHistoryRef.current.push(canvas.toDataURL("image/png"))
      } catch {}
    }
  }, [tool.id])

  // Whiteboard keyboard shortcuts (Ctrl+Z, Ctrl+Y)

  useEffect(() => {
    if (tool.id !== "whiteboards") return

    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) {
        e.preventDefault()

        if (e.shiftKey) {
          handleWhiteboardRedo()
        } else {
          handleWhiteboardUndo()
        }
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "y" || e.key === "Y")) {
        e.preventDefault()

        handleWhiteboardRedo()
      }
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [tool.id])

  function handleWhiteboardUndo() {
    const canvas = canvasRef.current

    if (!canvas) return

    const ctx = canvas.getContext("2d")

    if (!ctx) return

    const prev = whiteboardHistoryRef.current.undo()

    if (prev && typeof window !== "undefined" && window.Image) {
      const renderSeq = ++whiteboardRenderSeqRef.current

      const img = new window.Image()

      img.onload = () => {
        if (renderSeq !== whiteboardRenderSeqRef.current) return

        ctx.clearRect(0, 0, canvas.width, canvas.height)

        ctx.drawImage(img, 0, 0)
      }

      img.src = prev
    }

    setCanUndo(whiteboardHistoryRef.current.canUndo())

    setCanRedo(whiteboardHistoryRef.current.canRedo())
  }

  function handleWhiteboardRedo() {
    const canvas = canvasRef.current

    if (!canvas) return

    const ctx = canvas.getContext("2d")

    if (!ctx) return

    const next = whiteboardHistoryRef.current.redo()

    if (next && typeof window !== "undefined" && window.Image) {
      const renderSeq = ++whiteboardRenderSeqRef.current

      const img = new window.Image()

      img.onload = () => {
        if (renderSeq !== whiteboardRenderSeqRef.current) return

        ctx.clearRect(0, 0, canvas.width, canvas.height)

        ctx.drawImage(img, 0, 0)
      }

      img.src = next
    }

    setCanUndo(whiteboardHistoryRef.current.canUndo())

    setCanRedo(whiteboardHistoryRef.current.canRedo())
  }

  function handleSendMeetingChat(text: string) {
    const trimmed = text.trim()

    if (!trimmed) return

    try {
      if (typeof sendChatMessage === "function") {
        const currentState: MeetingState = {
          roomKey: meetingRoomKey,

          inMeeting,

          micMuted,

          cameraOff,

          isScreenSharing,

          activeSidebarTab: sidebarTab,

          chatMessages,

          participants: [],
        }

        const updated = sendChatMessage(currentState, "You", trimmed)

        setChatMessages(updated.chatMessages)

        setChatInput("")

        setTimeout(() => {
          setChatMessages((prev) => {
            const replyState: MeetingState = {
              ...currentState,

              chatMessages: prev,
            }

            return sendChatMessage(
              replyState,

              "Sarah Chen",

              "Received! Looking over the document conversions right now.",
            ).chatMessages
          })
        }, 1000)
      } else {
        const userMsg = {
          id: `msg-${Date.now()}`,

          sender: "You",

          text: trimmed,

          time: new Date().toLocaleTimeString([], {
            hour: "2-digit",

            minute: "2-digit",
          }),
        }

        setChatMessages((prev) => [...prev, userMsg])

        setChatInput("")

        setTimeout(() => {
          const replyMsg = {
            id: `msg-${Date.now() + 1}`,

            sender: "Sarah Chen",

            text: "Received! Looking over the document conversions right now.",

            time: new Date().toLocaleTimeString([], {
              hour: "2-digit",

              minute: "2-digit",
            }),
          }

          setChatMessages((prev) => [...prev, replyMsg])
        }, 1000)
      }
    } catch {}
  }

  // Signature canvas setup

  useEffect(() => {
    if (tool.id !== "sign-pdf") return

    const canvas = sigCanvasRef.current

    if (!canvas || typeof canvas.getContext !== "function") return

    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1

    if (dpr > 1) {
      canvas.width = Math.round(360 * dpr)

      canvas.height = Math.round(120 * dpr)
    }

    const ctx = canvas.getContext("2d")

    if (!ctx) return

    ctx.lineCap = "round"

    ctx.lineJoin = "round"
  }, [tool.id])

  function getAcceptedFileTypes(): string {
    const id = tool.id

    if (
      id === "pdf-to-word" ||
      id === "pdf-to-ppt" ||
      id === "pdf-to-excel" ||
      id === "pdf-to-jpg"
    ) {
      return ".pdf,application/pdf"
    }

    if (id === "password") {
      return optionA === "unlock"
        ? ".pdf,.mfpro,application/pdf,application/octet-stream"
        : ".pdf,application/pdf"
    }

    if (id === "word-to-pdf" || id === "merge-word") {
      return ".docx,.doc,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword"
    }

    if (id === "ppt-to-pdf") {
      return ".pptx,.ppt,.txt,text/plain,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/vnd.ms-powerpoint"
    }

    if (id === "excel-to-pdf") {
      return ".xlsx,.xls,.csv,.tsv,text/csv,text/tab-separated-values,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
    }

    if (id === "jpg-to-pdf" || id === "qr-scanner") {
      return ".jpg,.jpeg,.png,.webp,image/*"
    }

    if (id === "image-to-excel") {
      return ".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
    }

    if (id === "passport-photo" || id === "image-crop" || id === "image-resize" || id === "edit-image") {
      return ".jpg,.jpeg,.png,.webp,.avif,image/jpeg,image/png,image/webp,image/avif"
    }

    if (id === "image-convert") {
      return ".jpg,.jpeg,.png,image/jpeg,image/png"
    }

    if (id.includes("jpg") || id.includes("image")) {
      return ".jpg,.jpeg,.png,.webp,image/*,.pdf,application/pdf"
    }

    if (id.includes("word") || id.includes("doc")) {
      return ".docx,.doc,.pdf,application/*"
    }

    if (id.includes("ppt")) {
      return ".pptx,.ppt,.pdf,application/*"
    }

    if (id.includes("excel")) {
      return ".xlsx,.xls,.csv,.pdf,application/*"
    }

    if (id === "zip") {
      return zipMode === "extract"
        ? ".zip,application/zip,application/x-zip-compressed"
        : "*/*"
    }

    if (id === "ocr") {
      return ".pdf,.jpg,.jpeg,.png,.webp,image/*,application/pdf"
    }

    if (id === "edi-convert") {
      return ".edi,.x12,.edi.txt,.edifact,.txt,text/plain,application/octet-stream,*/*"
    }

    if (id === "csv-convert") {
      return ".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain"
    }

    if (id === "batch-convert") {
      return ".bat,.cmd,.sh,.ps1,.txt,text/plain,application/x-bat,application/x-msdos-program,*/*"
    }

    if (id === "convert" || id === "convert-compress") {
      return ".pdf,.docx,.doc,.pptx,.ppt,.xlsx,.xls,.csv,.tsv,.txt,.jpg,.jpeg,.png,.webp,image/*,application/*,text/*"
    }

    if (id === "merge-compress" || id === "split-compress") {
      return ".pdf,application/pdf"
    }

    if (id === "documents") {
      return "*/*"
    }

    return ".pdf,application/pdf"
  }

  function addFiles(incoming: FileList | null) {
    if (!incoming || isProcessing || jobControllerRef.current) return

    jobGenerationRef.current += 1

    if (tool.id === "image-to-excel" && incoming.length !== 1) {
      setError("Choose exactly one payslip or bank statement image.")
      setImageTableRun(null)
      return
    }

    if (["passport-photo", "image-crop", "image-resize", "edit-image"].includes(tool.id) && incoming.length !== 1) {
      setError("Choose exactly one image.")
      return
    }

    if (tool.id === "password" && incoming.length !== 1) {
      setError("Choose exactly one PDF or Masterfile Pro locked file.")
      return
    }

    const accepted: File[] = []

    const errors: string[] = []

    const isStrictPdf = [
      "merge-pdf",

      "split-pdf",
      "organize-pdf",
      "page-numbers-pdf",
      "redact-pdf",
      "metadata-pdf",
      "crop-pdf",
      "flatten-pdf",

      "rotate-pdf",

      "watermark",

      "sign-pdf",

      "compress",

      "pdf-to-word",

      "pdf-to-ppt",

      "pdf-to-excel",

      "pdf-to-jpg",

      "merge-compress",

      "split-compress",
    ].includes(tool.id)

    for (const file of Array.from(incoming)) {
      if (
        isStrictPdf &&
        (!file.name.toLowerCase().endsWith(".pdf") ||
          (file.type && file.type !== "application/pdf"))
      ) {
        errors.push(`${file.name}: only PDF files are supported.`)
      } else if (tool.id === "password") {
        const selection = resolvePdfLockFiles(optionA === "unlock" ? "unlock" : "lock", [file])

        accepted.push(...selection.accepted)

        errors.push(...selection.errors)
      } else if (
        tool.id === "merge-word" &&
        !/\.(docx|doc|txt)$/i.test(file.name) &&
        !file.type.includes("word") &&
        !file.type.includes("text")
      ) {
        errors.push(`${file.name}: choose a DOCX, DOC, or TXT Word document.`)
      } else if (
        tool.id === "image-to-excel" &&
        !["image/jpeg", "image/png", "image/webp"].includes(file.type)
      ) {
        errors.push(`${file.name}: choose a JPG, PNG, or WebP image.`)
      } else if (tool.id === "passport-photo" && !isPassportImageFile(file)) {
        errors.push(`${file.name}: choose a JPG, PNG, WebP, or AVIF image.`)
      } else if (["image-crop", "image-resize"].includes(tool.id) && !isEditableImageFile(file)) {
        errors.push(`${file.name}: choose a JPG, PNG, WebP, or AVIF image.`)
      } else if (tool.id === "image-convert" && !isConvertibleImageFile(file)) {
        errors.push(`${file.name}: choose a JPG, JPEG, or PNG image.`)
      } else if (file.size > 25 * 1024 * 1024) {
        errors.push(`${file.name}: maximum size is 25 MB.`)
      } else {
        accepted.push(file)
      }
    }

    if (tool.id === "zip" && accepted.length > 0) {
      const hasZip = accepted.some((f) => f.name.toLowerCase().endsWith(".zip"))

      if (hasZip && accepted.length === 1) {
        setZipMode("extract")
      }
    }

    setFiles((current) =>
      ["image-to-excel", "image-crop", "image-resize", "passport-photo", "password"].includes(tool.id)
        ? accepted
        : [...current, ...accepted],
    )

    setImageTableRun(null)

    setImageTableCloudError("")

    setError(errors.join(" "))

    setResultState(undefined)

    setTextOutput("")

    setStatus("idle")

    if (accepted.length > 0) {
      trackToolEvent("file_added", tool.id)
      if (dropSuccessTimerRef.current) {
        clearTimeout(dropSuccessTimerRef.current)
      }

      setDropSuccessState({
        count: accepted.length,

        names: accepted.map((f) => f.name),
      })

      dropSuccessTimerRef.current = setTimeout(() => {
        setDropSuccessState(null)
      }, 2500)
    }
  }

  // --- Client-Side AI & NLP Engine ---

  async function handleDocumentUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]

    if (!file) return

    try {
      setExtractingPdf(true)

      setLoadedDocName(file.name)

      if (file.name.toLowerCase().endsWith(".pdf")) {
        const pages = await extractPDFPages(await file.arrayBuffer())

        const fullText = pages

          .map((p) => p.fullText)

          .filter(Boolean)

          .join("\n\n")

        if (!fullText.trim()) {
          notify(
            "No embedded text found in PDF. Scanned PDFs require OCR Scanner (#ocr).",

            "warning",
          )
        } else {
          setValue(fullText)

          notify.success(
            `Extracted text from ${file.name} (${pages.length} pages).`,
          )
        }
      } else if (file.name.toLowerCase().endsWith(".docx")) {
        const jszipMod = await import("jszip")
        const JSZip = (jszipMod.default || jszipMod) as any
        const zip = await JSZip.loadAsync(await file.arrayBuffer())
        const docXmlFile = zip.file("word/document.xml")
        let fullText = ""
        if (docXmlFile) {
          const xml = await docXmlFile.async("text")
          const pMatches = xml.match(/<w:p\b[^>]*>[\s\S]*?<\/w:p>/gi) || []
          const paras: string[] = []
          for (const pXml of pMatches) {
            const tMatches = pXml.match(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/gi) || []
            const text = tMatches.map((t: string) => t.replace(/<[^>]+>/g, "")).join("").trim()
            if (text) paras.push(text)
          }
          fullText = paras.join("\n\n")
        }
        setValue(fullText || file.name)
        notify.success(`Extracted text from ${file.name}.`)
      } else {
        const text = await file.text()

        setValue(text)

        notify.success(`Loaded text from ${file.name}.`)
      }
    } catch (err: any) {
      notify(err?.message || "Failed to extract document text.", "error")
    } finally {
      setExtractingPdf(false)
    }
  }

  function executeAIProcessing(text: string): string {
    const t = text.trim()

    if (!t) return ""

    if (tool.id === "summarize") {
      const res = summarizeDocument(t, {
        mode: summaryMode,

        targetLength: summaryLength,

        format: summaryFormat,
      })

      setAiSummarizeResult(res)

      return res.formattedReport
    }

    if (tool.id === "rewrite") {
      const toneToUse = optionA as RewriteTone || rewriteTone || "Professional"

      const res = rewriteContent(t, {
        tone: toneToUse,
      })

      setAiRewriteResult(res)

      return res.formattedReport
    }

    if (tool.id === "translate") {
      const targetLang =
        optionA as SupportedLanguage || transTargetLang || "Spanish"

      const res = translateText(t, {
        targetLanguage: targetLang,

        sourceLanguage: transSourceLang,
      })

      setAiTranslationResult(res)

      return res.formattedReport
    }

    if (tool.id === "ask") {
      const q = askQuestion.trim() || extra.trim()

      if (!q) throw new Error("Please enter a question to ask the document.")

      const res = askDocumentAI(t, { question: q })

      setAiAskResult(res)

      return res.formattedReport
    }

    if (tool.id === "keywords") {
      const res = extractKeywords(t, {
        maxKeywords: keywordMax,

        includeNgrams: keywordNgrams,
      })

      setAiKeywordResult(res)

      return res.formattedReport
    }

    if (tool.id === "sentiment") {
      const res = analyzeSentiment(t, {
        detailed: sentimentDetailed,
      })

      setAiSentimentResult(res)

      return res.formattedReport
    }

    if (tool.id === "compare") {
      const compText = extra !== undefined ? extra : ""

      const res = compareTexts(t, compText, {
        granularity: compareGranularity,

        ignoreWhitespace: compareIgnoreWhitespace,
      })

      setAiCompareResult(res)

      return res.formattedReport
    }

    if (tool.id === "email") {
      const res = generateEmail(t, {
        purpose: emailPurpose,

        tone: emailTone,

        recipient: emailRecipient || optionA || "Team",

        subjectTopic: emailSubject || extra,

        callToAction: emailCTA,
      })

      setAiEmailResult(res)

      return res.formattedReport
    }

    if (tool.id === "grammar-check") {
      const focus = (
        optionA === "grammar" || optionA === "clarity" ? optionA : "all"
      ) as GrammarFocus

      const res = checkGrammarAndClarity(t, { focus })

      setAiGrammarResult(res)

      return res.formattedReport
    }

    if (tool.id === "tone-checker") {
      const res = analyzeTone(t)

      setAiToneResult(res)

      return res.formattedReport
    }

    if (tool.id === "subject-lines") {
      const messageType = (
        ["follow-up", "announcement", "request", "sales", "newsletter"].includes(
          optionA,
        )
          ? optionA
          : "follow-up"
      ) as EmailMessageType

      const res = generateSubjectLines(t, {
        messageType,

        recipient: title || optionB,
      })

      setAiSubjectResult(res)

      return res.formattedReport
    }

    if (tool.id === "blog-outline") {
      const audience = (
        ["general", "professionals", "beginners", "executives"].includes(optionA)
          ? optionA
          : "general"
      ) as BlogAudience

      const depth = (
        ["short", "standard", "comprehensive"].includes(optionB)
          ? optionB
          : "standard"
      ) as BlogDepth

      const res = generateBlogOutline(t, { audience, depth })

      setAiOutlineResult(res)

      return res.formattedReport
    }

    if (tool.id === "study-guide") {
      const res = generateStudyGuide(t)
      setStudyGuideResult(res)
      return res.formattedReport
    }

    if (tool.id === "flashcards") {
      const res = generateFlashcards(t, 10)
      setFlashcardsResult(res)
      return res.formattedReport
    }

    if (tool.id === "quiz") {
      const res = generateQuiz(t, 6)
      setQuizResult(res)
      return res.formattedReport
    }

    if (tool.id === "mind-map") {
      const res = generateMindMap(t)
      setMindMapResult(res)
      return res.formattedReport
    }

    if (tool.id === "video-summary") {
      const res = generateVideoSummary(t)
      setVideoSummaryResult(res)
      return res.formattedReport
    }

    if (tool.id === "pdf-space") {
      const q = askQuestion.trim() || extra.trim()
      if (!q) throw new Error("Ask a question about your files or notes.")
      const sources = [
        { label: files[0]?.name || "Pasted text", text: t },
      ]
      const res = answerFromSources(sources, q)
      setSpaceAnswerResult(res)
      return res.formattedReport
    }

    if (tool.id === "student-space") {
      const sources = [
        { label: files[0]?.name || "Study material", text: t },
      ]
      const res = buildStudentSpace(sources)
      setStudentSpaceResult(res)
      return res.formattedReport
    }

    return t
  }

  // --- Interactive Form Submit ---

  async function submit(e: FormEvent) {
    e.preventDefault()

    if (["passport-photo", "image-crop", "image-resize", "edit-image"].includes(tool.id) || isProcessing || jobControllerRef.current) return

    const generation = ++jobGenerationRef.current
    const isCurrentJob = () => jobGenerationRef.current === generation

    setError("")

    setResultState(undefined)

    setEngineRun(null)

    setTextOutput("")

    setQr("")
    setShowQRPrint(false)
    setStudyGuideResult(null)
    setFlashcardsResult(null)
    setQuizResult(null)
    setMindMapResult(null)
    setVideoSummaryResult(null)
    setSpaceAnswerResult(null)
    setStudentSpaceResult(null)

    setStatus("processing")

    jobStartedAtRef.current = Date.now()

    const controller = new AbortController()

    jobControllerRef.current = controller

    const { signal } = controller

    setJobCancellable(CANCELLABLE_TOOLS.has(tool.id))

    let out: any = undefined

    const setResult = (res: OutputResult | undefined) => {
      if (!isCurrentJob()) return
      out = res

      setEngineRun(getEngineRunSince(jobStartedAtRef.current))

      setResultState(res)
    }

    try {
      // 1. QR Code Studio

      if (tool.id === "qr") {
        let content = value.trim()

        if (!content) throw new Error("Enter content for your QR code.")

        if (kind === "URL") {
          let urlStr = content

          if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(urlStr)) {
            try {
              const parsed = new URL(urlStr)

              if (!["http:", "https:"].includes(parsed.protocol)) {
                throw new Error("Use a valid https:// or http:// URL.")
              }

              content = urlStr
            } catch {
              throw new Error("Use a valid https:// or http:// URL.")
            }
          } else {
            urlStr = `https://${urlStr}`

            try {
              const parsed = new URL(urlStr)

              if (!["http:", "https:"].includes(parsed.protocol)) {
                throw new Error("Use a valid https:// or http:// URL.")
              }

              content = urlStr
            } catch {
              throw new Error("Use a valid https:// or http:// URL.")
            }
          }
        }

        if (kind === "WhatsApp") {
          if (!/^\+?\d{7,15}$/.test(content)) {
            throw new Error(
              "Enter a phone number with country code (7–15 digits).",
            )
          }

          content = `https://wa.me/${content.replace("+", "")}?text=${encodeURIComponent(extra)}`
        }

        if (kind === "Wi-Fi") {
          const cleanSSID = content.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 64)

          const cleanPass = extra.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 128)

          const escape = (s: string) => s.replace(/([\\;,:"])/g, "\\$1")

          content = `WIFI:T:WPA;S:${escape(cleanSSID)};P:${escape(cleanPass)};;`
        }

        if (kind === "Email") {
          if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(content)) {
            throw new Error("Enter a valid email address.")
          }

          content = `mailto:${content}?subject=${encodeURIComponent(extra)}`
        }

        setRawQrPayload(content)

        if (typeof generateQR === "function") {
          const plainQr = await generateQR(content)
          setQr(await renderStyledQr(content, plainQr))
        }
      }
      // 2. Core PDF operations
      else if (tool.id === "merge-pdf") {
        if (files.length < 2)
          throw new Error("Choose at least two PDFs to merge.")

        setMergeProgress({
          current: 1,

          total: files.length,

          currentFileName: files[0]?.name || "Document 1",

          percentage: 12,

          stage: `Initializing merge engine for ${files.length} documents...`,
        })

        try {
          const [mergedRes] = await Promise.all([
            mergePDFs(files, (p) => setMergeProgress(p), signal),

            new Promise((resolve) => setTimeout(resolve, 800)),
          ])

          setMergeProgress({
            current: files.length,

            total: files.length,

            currentFileName: "Done",

            percentage: 100,

            stage: mergedRes.skipped
              ? `Stitched ${mergedRes.breakdown?.length || 0} of ${files.length} documents.`
              : "All files successfully stitched!",
          })

          await new Promise((resolve) => setTimeout(resolve, 450))

          setResult(mergedRes)
        } finally {
          setMergeProgress(null)
        }
      } else if (tool.id === "merge-word") {
        if (files.length < 2)
          throw new Error("Choose at least two Word documents to merge.")

        setMergeProgress({
          current: 1,
          total: files.length,
          currentFileName: files[0]?.name || "Document 1",
          percentage: 12,
          stage: `Initializing Word merge engine for ${files.length} documents...`,
        })

        try {
          const [mergedRes] = await Promise.all([
            mergeWordFiles(
              files,
              { pageBreakBetween: optionA !== "continuous" },
              (p) => setMergeProgress(p),
              signal,
            ),
            new Promise((resolve) => setTimeout(resolve, 600)),
          ])

          setMergeProgress({
            current: files.length,
            total: files.length,
            currentFileName: "Done",
            percentage: 100,
            stage: mergedRes.skipped
              ? `Merged ${mergedRes.breakdown?.length || 0} of ${files.length} documents.`
              : "All Word documents successfully stitched!",
          })

          await new Promise((resolve) => setTimeout(resolve, 450))

          setResult(mergedRes)
        } finally {
          setMergeProgress(null)
        }
      } else if (tool.id === "rotate-pdf") {
        if (files.length < 1)
          throw new Error("Choose at least one PDF to rotate.")

        const angle = parseInt(optionA || "90", 10) || 90

        setResult(await rotatePDF(files[0], angle))
      } else if (tool.id === "qr-scanner") {
        if (files.length < 1)
          throw new Error("Upload a QR code image (or use the camera) to scan.")

        const decoded = await decodeQRFromImage(files[0])
        setTextOutput(decoded.text)
        setRawQrPayload(decoded.text)
        notify("QR code decoded!", "success")
      } else if (tool.id === "qr-vcard") {
        const res = await generateVCardQR({
          fullName: title,
          organization: optionA,
          title: optionB,
          phone: value,
          email: extra,
          website: vcardWebsite,
          address: vcardAddress,
        })
        setRawQrPayload(res.payload)
        setQr(await renderStyledQr(res.payload, res.qrDataUrl))
        setResult(res.result)
      } else if (tool.id === "qr-event") {
        const res = await generateEventQR({
          summary: title,
          start: optionA,
          end: optionB,
          location: value,
          description: extra,
        })
        setRawQrPayload(res.payload)
        setQr(await renderStyledQr(res.payload, res.qrDataUrl))
        setResult(res.result)
      } else if (tool.id === "qr-batch") {
        setResult(
          await generateBatchQRs(value, {
            dark: batchQrDark,
            light: batchQrLight,
            errorCorrectionLevel: batchQrEcl,
          }),
        )
      } else if (tool.id === "text-pdf") {
        if (!value.trim())
          throw new Error("Add some text to create your document.")

        setResult(await textToPDF(value, title))
      } else if (tool.id === "markdown-pdf") {
        if (!value.trim())
          throw new Error("Paste Markdown or HTML content (or upload a .md/.html file).")

        setResult(
          await markdownHtmlToPDF(value, {
            mode: (optionA as "markdown" | "html") || undefined,
            title,
            pageSize: optionB === "letter" ? "letter" : "a4",
          }),
        )
      } else if (tool.id === "organize-pdf") {
        if (files.length < 1) throw new Error("Select a PDF file to organize.")
        if (orgPages.length === 0)
          throw new Error("Keep at least one page before exporting.")

        setResult(await organizePDF(files[0], { pageOrder: orgPages }))
      } else if (tool.id === "page-numbers-pdf") {
        if (files.length < 1) throw new Error("Select a PDF file to number.")

        setResult(
          await addPageNumbersPDF(files[0], {
            format: (optionA as any) || "page-x-of-y",
            position: (optionB as any) || "bottom-center",
            startNumber: parseInt(extra || "1", 10) || 1,
            skipFirstPage: title === "skip-first",
            headerText: value.trim() || undefined,
          }),
        )
      } else if (tool.id === "redact-pdf") {
        if (files.length < 1) throw new Error("Select a PDF file to redact.")
        if (redactBoxes.length === 0)
          throw new Error("Draw at least one redaction box on the PDF before exporting.")

        setResult(await redactPDF(files[0], { regions: redactBoxes }))
      } else if (tool.id === "metadata-pdf") {
        if (files.length < 1) throw new Error("Select a PDF file.")

        setResult(
          await cleanPDFMetadata(files[0], {
            stripAll: metaStripAll,
            title: metaEditTitle,
            author: metaEditAuthor,
            subject: metaEditSubject,
            keywords: metaEditKeywords,
          }),
        )
      } else if (tool.id === "crop-pdf") {
        if (files.length < 1) throw new Error("Select a PDF file to crop or resize.")

        const mode = optionA === "crop" ? "crop" : "resize"
        const [mT, mR, mB, mL] = (extra || "36,36,36,36")
          .split(",")
          .map((n) => parseFloat(n.trim()) || 0)

        setResult(
          await cropResizePDF(files[0], {
            mode,
            targetSize: (optionB as "a4" | "letter" | "legal") || "a4",
            marginTop: mT,
            marginRight: mR,
            marginBottom: mB,
            marginLeft: mL,
          }),
        )
      } else if (tool.id === "flatten-pdf") {
        if (files.length < 1) throw new Error("Select a PDF file to flatten.")

        setResult(await flattenPDF(files[0]))
      } else if (tool.id === "split-pdf") {
        if (files.length < 1) throw new Error("Select a PDF to split.")

        setPipelineStep({
          current: 1,

          total: 1,

          label: "Reading document pages...",
        })

        try {
          setResult(
            await splitPDF(files[0], extra, signal, {
              onProgress: (p) =>
                setPipelineStep({
                  current: p.current,

                  total: p.total,

                  label: p.stage,
                }),
            }),
          )
        } finally {
          setPipelineStep(null)
        }
      } else if (tool.id === "compress") {
        if (files.length < 1) throw new Error("Select a PDF to compress.")

        const level = optionA as "standard" | "high" | "extreme" || "standard"

        setResult(await compressPDF(files[0], { level, signal }))
      } else if (tool.id === "edit-pdf") {
        if (files.length < 1) throw new Error("Select a PDF to annotate.")

        const pageNum = parseInt(optionB || "1", 10) || 1

        const type = optionA as "note" | "highlight" | "callout" || "note"

        setResult(
          await editPDF(files[0], {
            annotation: extra,

            pageNumber: pageNum,

            type,
          }),
        )
      } else if (tool.id === "watermark") {
        if (files.length < 1) throw new Error("Select a PDF to watermark.")

        const opacity = parseFloat(optionA || "0.35") || 0.35

        const rotation = parseInt(optionB || "45", 10) ?? 45

        setResult(
          await watermarkPDF(files[0], {
            text: extra || "CONFIDENTIAL",

            opacity,

            rotation,
          }),
        )
      } else if (tool.id === "sign-pdf") {
        if (files.length < 1) throw new Error("Select a PDF to sign.")

        let signatureImageBytes: Uint8Array | undefined

        if (sigCanvasRef.current && sigHasDrawn) {
          const dataUrl = sigCanvasRef.current.toDataURL("image/png")

          const base64 = dataUrl.split(",")[1]

          if (base64) {
            const binary = atob(base64)

            const bytes = new Uint8Array(binary.length)

            for (let i = 0; i < binary.length; i++)
              bytes[i] = binary.charCodeAt(i)

            signatureImageBytes = bytes
          }
        }

        const parsedPage = Number(optionA)

        const pageNumber =
          Number.isFinite(parsedPage) && parsedPage >= 1
            ? Math.floor(parsedPage)
            : undefined

        const position =
          optionB === "bottom-left" || optionB === "top-right"
            ? optionB
            : "bottom-right"

        setResult(
          await signPDF(files[0], {
            signerName: extra.trim(),

            signatureImageBytes,

            pageNumber,

            position,
          }),
        )
      } else if (tool.id === "password") {
        if (files.length < 1)
          throw new Error("Select a PDF to protect or unlock.")

        const action = optionA as "lock" | "unlock" || "lock"

        if (action === "lock") {
          if (!extra || extra.length < 4) {
            throw new Error("Security password must be at least 4 characters.")
          }

          if (optionB && extra !== optionB) {
            throw new Error("Passwords do not match.")
          }
        }

        setResult(await securePDF(files[0], { action, password: extra }))
      }
      // 2.5 Milestone 3 Document & Format Conversions
      else if (tool.id === "pdf-to-word") {
        if (files.length < 1)
          throw new Error("Select a PDF to convert to Word.")

        const format = optionA as "docx" | "doc" | "txt" || "docx"

        const layout = optionB as "standard" | "clean" | "compact" || "standard"

        setResult(await pdfToWord(files[0], { format, layout, signal }))
      } else if (tool.id === "pdf-to-ppt") {
        if (files.length < 1)
          throw new Error("Select a PDF to convert to PowerPoint.")

        const aspectRatio = optionA as "16:9" | "4:3" || "16:9"

        const theme =
          optionB as "masterfilepro-dark" | "minimal-white" | "corporate-blue" ||
          "masterfilepro-dark"

        const layout =
          extra as "auto" | "editable-text" | "high-fidelity" || "auto"

        setResult(
          await pdfToPPT(files[0], { aspectRatio, theme, layout, signal }),
        )
      } else if (tool.id === "image-to-excel") {
        if (files.length !== 1) {
          throw new Error("Choose exactly one payslip or bank statement image.")
        }

        setImageTableRun(null)
        setImageTableCloudError("")
        const { extractImageTable } = await import("./imageTableService")
        try {
          const run = await extractImageTable(files[0], {
            signal,
            onProgress: (stage) =>
              setPipelineStep({ current: 1, total: 3, label: stage }),
          })
          setImageTableRun({ sourceFile: files[0], ...run })
          setStatus("completed")
          notify(
            run.needsCloud
              ? "Local reading needs review. Cloud help is optional and requires your consent."
              : "Table extracted locally. Review the cells before exporting.",
            "success",
          )
          return
        } finally {
          setPipelineStep(null)
        }
      } else if (tool.id === "pdf-to-excel") {
        if (files.length < 1)
          throw new Error("Select a PDF to extract into Excel.")

        const format = optionA as "xlsx" | "csv" | "tsv" || "xlsx"

        const strategy = optionB as "auto" | "whitespace" | "lines" || "auto"

        setResult(await pdfToExcel(files[0], { format, strategy, signal }))
      } else if (tool.id === "word-to-pdf") {
        if (files.length < 1 && !value.trim()) {
          throw new Error(
            "Select a Word document or enter text to convert to PDF.",
          )
        }

        const margins =
          optionA as "standard" | "compact" | "spacious" || "standard"

        const font = optionB as "helvetica" | "times" | "courier" || "helvetica"

        if (files.length > 0) {
          setResult(await wordToPDF(files[0], { margins, font, title }))
        } else {
          setResult(await wordToPDF(value, { margins, font, title }))
        }
      } else if (tool.id === "ppt-to-pdf") {
        if (files.length < 1 && !value.trim()) {
          throw new Error(
            "Select a presentation file or enter outline text to convert to PDF.",
          )
        }

        const orientation =
          optionA as "landscape-16-9" | "landscape-4-3" | "portrait" ||
          "landscape-16-9"

        const slidesPerPage = parseInt(optionB || "1", 10) || 1

        setResult(
          await pptToPDF(files[0] || value, {
            orientation,

            slidesPerPage,

            title,
            signal,
          }),
        )
      } else if (tool.id === "excel-to-pdf") {
        if (files.length < 1 && !value.trim()) {
          throw new Error("Select an Excel or CSV file to convert to PDF.")
        }

        const orientation = optionA as "landscape" | "portrait" || "landscape"

        const tableTheme =
          optionB as "grid-indigo" | "zebra" | "minimal" || "grid-indigo"

        setResult(
          await excelToPDF(files[0] || value, {
            orientation,

            theme: tableTheme,

            title,
          }),
        )
      } else if (tool.id === "pdf-to-jpg") {
        if (files.length < 1) throw new Error("Select a PDF to convert to JPG.")

        const quality = optionA as "high" | "standard" | "compact" || "high"

        const pageSelection = optionB as "first" | "all" | "custom" || "first"

        const pageNum = parseInt(extra || "1", 10) || 1

        setResult(
          await pdfToJPG(files[0], {
            quality,

            pageSelection,

            pageNumber: pageNum,

            signal,
          }),
        )
      } else if (tool.id === "jpg-to-pdf") {
        if (files.length < 1)
          throw new Error("Select at least one image to convert to PDF.")

        const orientation =
          optionA as "auto" | "portrait" | "landscape" || "auto"

        const margins =
          optionB as "fit-margins" | "no-margins" | "center-original" ||
          "fit-margins"

        setResult(await jpgToPDF(files, { orientation, margins, title }))
      } else if (tool.id === "zip") {
        if (files.length < 1) {
          throw new Error(
            zipMode === "extract"
              ? "Select a ZIP archive to extract."
              : "Select at least one file to archive.",
          )
        }

        if (zipMode === "extract") {
          setPipelineStep({
            current: 1,

            total: 1,

            label: "Extracting archive...",
          })

          const extracted = await extractZipArchive(files[0])

          setExtractedFiles(extracted)

          setPipelineStep(null)

          notify.success(
            `Extracted ${extracted.length} files from ${files[0].name}.`,
          )

          onComplete(`${files[0].name} (Extracted)`)

          setStatus("completed")

          return
        } else {
          setPipelineStep({
            current: 1,

            total: 1,

            label: "Packaging ZIP archive...",
          })

          const compLevel =
            optionA === "store" ? 0 : optionA === "maximum" ? 9 : 6

          const archName = extra.trim()
            ? extra.endsWith(".zip")
              ? extra
              : `${extra}.zip`
            : undefined

          const zipRes = await zipFiles(
            files.map((f) => ({ name: f.name, data: f })),

            {
              compressionLevel: compLevel,

              archiveName: archName,
            },
          )

          setResult({ name: zipRes.name, blob: zipRes.blob })

          setPipelineMetrics({
            blob: zipRes.blob,

            name: zipRes.name,

            filename: zipRes.name,

            originalSize: zipRes.uncompressedSize,

            finalSize: zipRes.compressedSize,

            savedPercentage: Math.round(zipRes.compressionRatio * 100),
          })

          setPipelineStep(null)

          notify.success(`Created ZIP archive with ${zipRes.totalFiles} files.`)

          onComplete(zipRes.name)

          setStatus("completed")

          return
        }
      } else if (tool.id === "ocr") {
        if (files.length < 1) {
          throw new Error("Select an image or PDF document to scan.")
        }

        setPipelineStep({
          current: 1,

          total: 1,

          label: "Scanning document & recognizing text...",
        })

        const ocr = await scanOCR(files[0], {
          language: optionA || "en",

          enhanceContrast: ocrContrast,

          invertColors: ocrInvert,

          cleanBackground: ocrClean,

          signal,
        })

        setOcrResult(ocr)

        setTextOutput(ocr.text)

        const baseName = files[0].name.replace(/\.[^/.]+$/, "")

        const txtBlob = new Blob([ocr.text], {
          type: "text/plain;charset=utf-8",
        })

        setResult({ name: `${baseName}-ocr.txt`, blob: txtBlob })

        setPipelineStep(null)

        notify.success(
          ocr.confidence === null
            ? `OCR complete: ${ocr.wordCount} words recognized.`
            : `OCR complete: ${ocr.wordCount} words recognized (${Math.round(ocr.confidence * 100)}% confidence).`,
        )

        onComplete(`${baseName}-ocr.txt`)

        setStatus("completed")

        return
      } else if (tool.id === "convert") {
        if (files.length < 1) {
          throw new Error("Select a file to convert.")
        }

        const targetFormat =
          optionA ||
          (files[0].name.toLowerCase().endsWith(".pdf") ? "docx" : "pdf")

        setPipelineStep({
          current: 1,

          total: 1,

          label: `Converting to ${targetFormat.toUpperCase()}...`,
        })

        const conv = await universalConvert(files[0], { targetFormat })

        setResult(conv)

        setPipelineStep(null)

        notify.success(
          `Converted ${files[0].name} to ${targetFormat.toUpperCase()}.`,
        )

        onComplete(conv.name)

        setStatus("completed")

        return
      } else if (tool.id === "edi-convert") {
        let rawEdi = ""

        let baseName = "edi-document"

        if (files.length > 0) {
          rawEdi = await files[0].text()

          baseName = files[0].name.replace(/\.[^/.]+$/, "")
        } else if (value.trim()) {
          rawEdi = value.trim()

          baseName = "pasted-edi"
        } else {
          throw new Error("Please upload an EDI file or paste EDI content.")
        }

        const targetFormat = optionA || "json"

        setPipelineStep({
          current: 1,

          total: 1,

          label: `Converting EDI to ${targetFormat.toUpperCase()}...`,
        })

        if (targetFormat === "json") {
          const jsonStr = convertEDIToJSON(rawEdi, true)

          const blob = new Blob([jsonStr], { type: "application/json" })

          const outName = `${baseName}.json`

          setResult({ name: outName, blob, extractedText: jsonStr })

          onComplete(outName)
        } else if (targetFormat === "csv") {
          const csvStr = convertEDIToCSV(rawEdi)

          const blob = new Blob([csvStr], { type: "text/csv" })

          const outName = `${baseName}.csv`

          setResult({ name: outName, blob, extractedText: csvStr })

          onComplete(outName)
        } else if (targetFormat === "xlsx") {
          const excelRes = await convertEDIToExcel(rawEdi, `${baseName}-edi`)

          setResult({ name: excelRes.name, blob: excelRes.blob })

          onComplete(excelRes.name)
        } else if (targetFormat === "xml") {
          const xmlStr = convertEDIToXML(rawEdi)

          const blob = new Blob([xmlStr], { type: "application/xml" })

          const outName = `${baseName}.xml`

          setResult({ name: outName, blob, extractedText: xmlStr })

          onComplete(outName)
        } else if (targetFormat === "report") {
          const reportStr = convertEDIToReadableReport(rawEdi)

          const blob = new Blob([reportStr], { type: "text/plain" })

          const outName = `${baseName}-report.txt`

          setResult({ name: outName, blob, extractedText: reportStr })

          onComplete(outName)
        } else if (targetFormat === "reverse_edi") {
          const isJson =
            rawEdi.trim().startsWith("{") || rawEdi.trim().startsWith("[")

          const ediStr = convertDataToEDIX12(rawEdi, isJson ? "json" : "csv")

          const blob = new Blob([ediStr], { type: "application/octet-stream" })

          const outName = `${baseName}.x12.edi`

          setResult({ name: outName, blob, extractedText: ediStr })

          onComplete(outName)
        }

        setPipelineStep(null)

        notify.success(
          `EDI conversion to ${targetFormat.toUpperCase()} completed.`,
        )

        setStatus("completed")

        return
      } else if (tool.id === "csv-convert") {
        let rawCsv = ""

        let baseName = "data"

        if (files.length > 0) {
          rawCsv = await files[0].text()

          baseName = files[0].name.replace(/\.[^/.]+$/, "")
        } else if (value.trim()) {
          rawCsv = value.trim()

          baseName = "pasted-table"
        } else {
          throw new Error(
            "Please upload a CSV / TSV file or paste tabular data.",
          )
        }

        const targetFormat = optionA || "xlsx"

        setPipelineStep({
          current: 1,

          total: 1,

          label: `Converting CSV to ${targetFormat.toUpperCase()}...`,
        })

        if (targetFormat === "xlsx") {
          const excelRes = await convertCSVToExcel(
            rawCsv,
            `${baseName}-spreadsheet`,
          )

          setResult({ name: excelRes.name, blob: excelRes.blob })

          onComplete(excelRes.name)
        } else if (targetFormat === "json") {
          const jsonStr = convertCSVToJSON(rawCsv, "objects")

          const blob = new Blob([jsonStr], { type: "application/json" })

          const outName = `${baseName}.json`

          setResult({ name: outName, blob, extractedText: jsonStr })

          onComplete(outName)
        } else if (targetFormat === "pdf") {
          const pdfRes = await convertCSVToPDF(rawCsv, `${baseName}-table`)

          setResult({ name: pdfRes.name, blob: pdfRes.blob })

          onComplete(pdfRes.name)
        } else if (targetFormat === "xml") {
          const xmlStr = convertCSVToXML(rawCsv)

          const blob = new Blob([xmlStr], { type: "application/xml" })

          const outName = `${baseName}.xml`

          setResult({ name: outName, blob, extractedText: xmlStr })

          onComplete(outName)
        } else if (targetFormat === "sql") {
          const sqlStr = convertCSVToSQL(
            rawCsv,
            baseName.replace(/[^a-zA-Z0-9_]/g, "_"),
          )

          const blob = new Blob([sqlStr], { type: "text/plain" })

          const outName = `${baseName}.sql`

          setResult({ name: outName, blob, extractedText: sqlStr })

          onComplete(outName)
        } else if (targetFormat === "markdown") {
          const mdStr = convertCSVToMarkdown(rawCsv)

          const blob = new Blob([mdStr], { type: "text/markdown" })

          const outName = `${baseName}.md`

          setResult({ name: outName, blob, extractedText: mdStr })

          onComplete(outName)
        } else if (targetFormat === "reformat") {
          const targetDelim = optionB as "," | ";" | "\t" | "|" || ";"

          const reformatted = reformatCSVDelimiter(rawCsv, targetDelim)

          const blob = new Blob([reformatted], { type: "text/csv" })

          const outName = `${baseName}-reformatted.csv`

          setResult({ name: outName, blob, extractedText: reformatted })

          onComplete(outName)
        }

        setPipelineStep(null)

        notify.success(
          `Spreadsheet converted to ${targetFormat.toUpperCase()}.`,
        )

        setStatus("completed")

        return
      } else if (tool.id === "batch-convert") {
        let batText = ""

        let baseName = "script"

        const mode = optionA || "ps1"

        if (mode === "template") {
          const tType =
            optionB as "backup" | "cleanup" | "launcher" | "system_info" ||
            "backup"

          const templateCode = generateBatchTemplate(tType)

          const blob = new Blob([templateCode], { type: "application/x-bat" })

          const outName = `masterfilepro-${tType}.bat`

          setResult({ name: outName, blob, extractedText: templateCode })

          onComplete(outName)

          notify.success(`Batch automation script created (${tType}).`)

          setStatus("completed")

          return
        }

        if (files.length > 0) {
          batText = await files[0].text()

          baseName = files[0].name.replace(/\.[^/.]+$/, "")
        } else if (value.trim()) {
          batText = value.trim()

          baseName = "batch-script"
        } else {
          throw new Error(
            "Please upload a .bat/.cmd file or paste batch script code.",
          )
        }

        setPipelineStep({
          current: 1,

          total: 1,

          label: `Transpiling Batch script...`,
        })

        if (mode === "ps1") {
          const psCode = convertBatchToPowerShell(batText)

          const blob = new Blob([psCode], { type: "text/plain" })

          const outName = `${baseName}.ps1`

          setResult({ name: outName, blob, extractedText: psCode })

          onComplete(outName)
        } else if (mode === "sh") {
          const shCode = convertBatchToBash(batText)

          const blob = new Blob([shCode], { type: "text/plain" })

          const outName = `${baseName}.sh`

          setResult({ name: outName, blob, extractedText: shCode })

          onComplete(outName)
        } else if (mode === "py") {
          const pyCode = convertBatchToPython(batText)

          const blob = new Blob([pyCode], { type: "text/plain" })

          const outName = `${baseName}.py`

          setResult({ name: outName, blob, extractedText: pyCode })

          onComplete(outName)
        } else if (mode === "analyze") {
          const analysis = analyzeBatchScript(batText)

          const report = [
            `=======================================================`,

            `MASTERFILE PRO BATCH SCRIPT AUDIT REPORT`,

            `=======================================================`,

            `Total Lines    : ${analysis.lineCount}`,

            `Total Commands : ${analysis.commandCount}`,

            `Has Loops (for): ${analysis.hasLoops ? "YES" : "NO"}`,

            `Has Conditionals: ${analysis.hasConditionals ? "YES" : "NO"}`,

            `Destructive Commands Detected: ${analysis.dangerousCommands.length}`,

            `-------------------------------------------------------`,

            ...(analysis.dangerousCommands.length > 0
              ? analysis.dangerousCommands.map((d) => `[!] ${d}`)
              : [`[✓] No destructive or high-risk system commands detected.`]),

            `-------------------------------------------------------`,

            ...(analysis.warnings.length > 0
              ? analysis.warnings.map((w) => `Warning: ${w}`)
              : []),
          ].join("\n")

          const blob = new Blob([report], { type: "text/plain" })

          const outName = `${baseName}-audit-report.txt`

          setResult({ name: outName, blob, extractedText: report })

          onComplete(outName)
        }

        setPipelineStep(null)

        notify.success(`Batch script transpilation completed.`)

        setStatus("completed")

        return
      } else if (tool.id === "convert-compress") {
        if (files.length < 1) {
          throw new Error("Select a file to convert and compress.")
        }

        const targetFormat = optionA || "pdf"

        const compressLevel =
          optionB as "standard" | "high" | "low" | "extreme" || "standard"

        const res = await convertAndCompress(files[0], {
          targetFormat,

          compressLevel,

          signal,

          onProgress: (evt) => {
            const stepNum = evt.stage === "converting" ? 1 : 2

            setPipelineStep({
              current: stepNum,

              total: 2,

              label: evt.message || `Step ${stepNum}: ${evt.stage}...`,
            })
          },
        })

        setResult({ name: res.name, blob: res.blob })

        setPipelineMetrics(res)

        setPipelineStep(null)

        notify.success(`Converted & compressed: saved ${res.savedPercentage}%.`)

        onComplete(res.name)

        setStatus("completed")

        return
      } else if (tool.id === "merge-compress") {
        if (files.length < 2) {
          throw new Error("Choose at least two PDFs to merge and compress.")
        }

        const compressLevel =
          optionA as "standard" | "high" | "low" | "extreme" || "standard"

        const res = await mergeAndCompress(files, {
          compressLevel,

          stripMetadata: stripMeta,

          signal,

          onProgress: (evt) => {
            const stepNum = evt.stage === "merging" ? 1 : 2

            setPipelineStep({
              current: stepNum,

              total: 2,

              label: evt.message || `Step ${stepNum}: ${evt.stage}...`,
            })
          },
        })

        setResult({
          name: res.name,

          blob: res.blob,

          skipped: res.skipped,
        })

        setPipelineMetrics(res)

        setPipelineStep(null)

        notify.success(
          res.skipped
            ? `Merged & compressed ${files.length - res.skipped.length} of ${
                files.length
              } PDFs: saved ${res.savedPercentage}%.`
            : `Merged & compressed ${files.length} PDFs: saved ${
                res.savedPercentage
              }%.`,
        )

        onComplete(res.name)

        setStatus("completed")

        return
      } else if (tool.id === "split-compress") {
        if (files.length < 1) {
          throw new Error("Select a PDF to split and compress.")
        }

        const splitMode =
          optionA as "ranges" | "range" | "all" | "all-pages" || "ranges"

        const compressLevel =
          optionB as "standard" | "high" | "low" | "extreme" || "standard"

        const res = await splitAndCompress(files[0], {
          splitMode,

          pageRange: extra,

          compressLevel,

          signal,

          onProgress: (evt) => {
            const total =
              splitMode === "all" || splitMode === "all-pages" ? 3 : 2

            const stepNum =
              evt.stage === "splitting"
                ? 1
                : evt.stage === "compressing"
                  ? 2
                  : 3

            setPipelineStep({
              current: stepNum,

              total,

              label: evt.message || `Step ${stepNum}: ${evt.stage}...`,
            })
          },
        })

        setResult({ name: res.name, blob: res.blob })

        setPipelineMetrics(res)

        setPipelineStep(null)

        notify.success(`Split & compressed PDF: saved ${res.savedPercentage}%.`)

        onComplete(res.name)

        setStatus("completed")

        return
      }
      // 3. AI Text Tools
      else if (tool.category === "AI text tools") {
        if (!value.trim())
          throw new Error("Enter some text or document content to process.")

        const output = executeAIProcessing(value)

        setTextOutput(output)

        setStatus("completed")

        return
      }
      // 4. Image format conversion
      else if (tool.id === "image-convert") {
        if (files.length < 1)
          throw new Error("Choose a JPG, JPEG, or PNG image to convert.")

        const source = files[0]
        const target: ImageConvertTarget =
          optionA === "jpg" || optionA === "png"
            ? optionA
            : detectImageFormat(source) === "png"
              ? "jpg"
              : "png"

        const converted = await convertImageFormat(source, target, {
          quality: (optionB || "high") as ImageConvertQuality,
        })

        setResult({ name: converted.name, blob: converted.blob })
      }
      // 5. File Tools (client-side processing)
      else if (tool.category === "File tools") {
        if (files.length < 1 && !value.trim()) {
          throw new Error(`Select or drop a file to process with ${tool.name}.`)
        } else if (files.length > 0) {
          // General conversion / document packaging

          const original = files[0]

          const targetExt = tool.id.includes("word")
            ? "docx"
            : tool.id.includes("ppt")
              ? "pptx"
              : tool.id.includes("excel")
                ? "xlsx"
                : tool.id.includes("jpg")
                  ? "jpg"
                  : tool.id.includes("zip")
                    ? "zip"
                    : "pdf"

          const outputName = `${original.name.replace(/\.[^/.]+$/, "")}-converted.${targetExt}`

          const blob = new Blob([await original.arrayBuffer()], {
            type:
              targetExt === "pdf"
                ? "application/pdf"
                : "application/octet-stream",
          })

          setResult({ name: outputName, blob })
        } else {
          // Text-based fallback creation

          setResult(await textToPDF(value, title || tool.name))
        }
      }
      // 5. Workspace tools
      else if (tool.id === "documents") {
        if (files.length > 0) {
          files.forEach((f) => {
            saveSessionDocument({
              name: f.name,

              toolSource: "Direct Upload",

              blob: f,

              rawSize: f.size,
            })
          })

          setSessionDocs(getSessionDocuments())

          setFiles([])
        }
      }

      if (!isCurrentJob()) return

      if (out) {
        setIsSavedInVault(true)

        const saved = saveSessionDocument({
          name: out.name,

          toolSource: tool.name,

          blob: out.blob,

          rawSize: out.blob?.size,
        })

        if (
          saved &&
          typeof isDatabaseSupported === "function" &&
          isDatabaseSupported() &&
          typeof dbSaveDocument === "function"
        ) {
          dbSaveDocument(saved).catch(() => {})
        }
      }

      setStatus("completed")

      onComplete(tool.name)

      notify(`${tool.name} completed. Your result is ready.`, "success")
    } catch (err) {
      if (!isCurrentJob()) return

      if (
        signal.aborted ||
        (err instanceof Error && err.message === JOB_CANCELLED)
      ) {
        setMergeProgress(null)

        setStatus("idle")

        notify(`${tool.name} cancelled.`, "info")

        return
      }

      setStatus("failed")

      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong. Please try again.",
      )
    } finally {
      if (jobControllerRef.current === controller) {
        jobControllerRef.current = null
      }
      if (isCurrentJob()) {
        setJobCancellable(false)
      }
    }
  }

  const handleUploadDocuments = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const fileList = e.target.files
    const scope = getDocumentScope()

    if (!fileList || !fileList.length) return

    try {
      for (let i = 0; i < fileList.length; i++) {
        if (getDocumentScope() !== scope) return
        const file = fileList[i]

        if (typeof saveSessionDocument === "function") {
          const saved = saveSessionDocument({
            name: file.name,

            toolSource: "Direct Upload",

            blob: file,

            rawSize: file.size,
          })

          if (
            saved &&
            typeof isDatabaseSupported === "function" &&
            isDatabaseSupported() &&
            typeof dbSaveDocument === "function"
          ) {
            await dbSaveDocument(saved)
          }
        }
      }

      if (getDocumentScope() !== scope) return

      if (
        typeof isDatabaseSupported === "function" &&
        isDatabaseSupported() &&
        typeof dbGetAllDocuments === "function"
      ) {
        const updated = await dbGetAllDocuments()

        if (getDocumentScope() !== scope) return
        setSessionDocs(updated)

        if (typeof dbGetStorageStats === "function") {
          const stats = await dbGetStorageStats()

          if (getDocumentScope() !== scope) return
          setDbStats(stats)
        }
      } else if (typeof getSessionDocuments === "function") {
        setSessionDocs(getSessionDocuments())
      }

      notify(
        `Saved ${fileList.length} document${
          fileList.length > 1 ? "s" : ""
        } to database.`,

        "success",
      )
    } finally {
      e.target.value = ""
    }
  }

  const handleDeleteDocument = async (docToDelete: SessionDocument) => {
    const scope = getDocumentScope()
    if (typeof deleteSessionDocument === "function") {
      deleteSessionDocument(docToDelete.id)
    }

    if (
      typeof isDatabaseSupported === "function" &&
      isDatabaseSupported() &&
      typeof dbDeleteDocument === "function"
    ) {
      await dbDeleteDocument(docToDelete.id)

      if (getDocumentScope() !== scope) return

      if (typeof dbGetAllDocuments === "function") {
        const updated = await dbGetAllDocuments()

        if (getDocumentScope() !== scope) return
        setSessionDocs(updated)
      }

      if (typeof dbGetStorageStats === "function") {
        const stats = await dbGetStorageStats()

        if (getDocumentScope() !== scope) return
        setDbStats(stats)
      }
    } else if (typeof getSessionDocuments === "function") {
      setSessionDocs(getSessionDocuments())
    } else {
      setSessionDocs((prev) => prev.filter((d) => d.id !== docToDelete.id))
    }

    setDeleteConfirmDoc(null)

    if (previewDoc?.id === docToDelete.id) {
      setPreviewDoc(null)
    }

    notify(`Permanently deleted ${docToDelete.name} from database.`, "info")
  }

  const handleClearDatabase = async () => {
    const scope = getDocumentScope()
    if (typeof clearSessionDocuments === "function") {
      clearSessionDocuments()
    }

    if (
      typeof isDatabaseSupported === "function" &&
      isDatabaseSupported() &&
      typeof dbClearAllDocuments === "function"
    ) {
      await dbClearAllDocuments()

      if (getDocumentScope() !== scope) return

      if (typeof markDatabaseInitialized === "function") {
        await markDatabaseInitialized()

        if (getDocumentScope() !== scope) return
      }
    }

    setSessionDocs([])

    setDbStats({ count: 0, totalBytes: 0, formattedSize: "0 B" })

    setShowClearConfirm(false)

    notify("Database cleared. All files permanently deleted.", "info")
  }

  const handleRestoreSamples = async () => {
    const scope = getDocumentScope()
    if (typeof reloadSampleDocuments === "function") {
      const samples = await reloadSampleDocuments()

      if (getDocumentScope() !== scope) return
      setSessionDocs(samples)

      if (
        typeof isDatabaseSupported === "function" &&
        isDatabaseSupported() &&
        typeof dbGetStorageStats === "function"
      ) {
        const stats = await dbGetStorageStats()

        if (getDocumentScope() !== scope) return
        setDbStats(stats)
      }
    } else if (typeof getSampleDocuments === "function") {
      setSessionDocs(getSampleDocuments())
    }

    notify("Sample starter documents restored to database.", "success")
  }

  const handleDownloadDoc = async (doc: SessionDocument) => {
    const scope = getDocumentScope()
    let blob = doc.blob

    if (
      !blob &&
      typeof isDatabaseSupported === "function" &&
      isDatabaseSupported() &&
      typeof dbGetDocument === "function"
    ) {
      const dbDoc = await dbGetDocument(doc.id)

      if (getDocumentScope() !== scope) return
      if (dbDoc?.blob) blob = dbDoc.blob
    }

    if (!blob) {
      blob = new Blob(
        [
          doc.contentSnippet ||
            `Masterfile Pro Saved Document: ${doc.name}\nSource: ${doc.toolSource}\nCategory: ${doc.category}`,
        ],

        { type: "application/octet-stream" },
      )
    }

    if (typeof download === "function") {
      trackToolEvent("download_started", tool.id)
      download({ name: doc.name, blob })
    }

    notify(`Downloading ${doc.name}`, "success")
  }

  return (
    <div className="page-enter tool-page">
      {navigate && (
        <button
          type="button"
          className="back-to-workspace"
          onClick={() => navigate("overview")}
          aria-label="Back to workspace"
        >
          <ArrowLeft size={16} /> Back to workspace
        </button>
      )}
      <div
        className="eyebrow"
        style={{
          display: "flex",
          alignItems: "center",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <span>{tool.category}</span>
        {(() => {
          const user = currentUser || getCurrentUser()
          const payStatus = getToolPaymentStatus(tool.id, user)
          if (payStatus.badgeType === "paid") {
            return (
              <span
                style={{
                  fontSize: "11px",
                  padding: "3px 10px",
                  borderRadius: "20px",
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  background: "rgba(16,185,129,0.15)",
                  color: "var(--ok-ink)",
                  border: "1px solid rgba(16,185,129,0.35)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <CheckCircle2 size={12} /> Paid · Active{" "}
                {payStatus.plan ? payStatus.plan.toUpperCase() : "MONTHLY"} Pass
                {payStatus.expiresAt && (
                  <span
                    style={{
                      opacity: 0.8,
                      fontWeight: 400,
                      textTransform: "none",
                    }}
                  >
                    (renews{" "}
                    {new Date(payStatus.expiresAt).toLocaleDateString([], {
                      month: "short",
                      day: "numeric",
                    })}
                    )
                  </span>
                )}
              </span>
            )
          }
          if (payStatus.badgeType === "all-access") {
            return (
              <span
                style={{
                  fontSize: "11px",
                  padding: "3px 10px",
                  borderRadius: "20px",
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  background: "rgba(168,85,247,0.15)",
                  color: "#c084fc",
                  border: "1px solid rgba(168,85,247,0.35)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <Sparkles size={12} /> All-Access Pro Unlocked
              </span>
            )
          }
          if (payStatus.badgeType === "admin") {
            return (
              <span
                style={{
                  fontSize: "11px",
                  padding: "3px 10px",
                  borderRadius: "20px",
                  fontWeight: 700,
                  letterSpacing: "0.04em",
                  textTransform: "uppercase",
                  background: "rgba(59,130,246,0.15)",
                  color: "#60a5fa",
                  border: "1px solid rgba(59,130,246,0.35)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <ShieldCheck size={12} /> Admin Access
              </span>
            )
          }
          return null
        })()}
      </div>
      <h1>{tool.name}</h1>
      <p className="page-subtitle">{tool.description}</p>

      {(() => {
        if (!navigate) return null
        const memberName = (id: string) =>
          allTools.find((t) => t.id === id)?.name ?? id
        const family = toolFamilyFor(tool.id)
        if (family) {
          return (
            <div
              className="tool-switch"
              role="group"
              aria-label={`${family.label} tools`}
              ref={toolSwitchRef}
            >
              {family.members
                .filter((id) => allTools.some((t) => t.id === id))
                .map((id) => {
                  const active = id === tool.id
                  return (
                    <button
                      key={id}
                      type="button"
                      className={
                        active
                          ? "tool-switch-option active"
                          : "tool-switch-option"
                      }
                      aria-pressed={active}
                      disabled={active}
                      onClick={() => navigate(id)}
                    >
                      {memberName(id)}
                    </button>
                  )
                })}
            </div>
          )
        }
        const group = converterGroupFor(tool.id)
        if (!group) return null
        return (
          <div
            className="tool-switch"
            role="group"
            aria-label={`${group.label} direction`}
            ref={toolSwitchRef}
          >
            {converterMemberIds(tool.id).map((id) => {
              const active = id === tool.id
              return (
                <button
                  key={id}
                  type="button"
                  className={
                    active ? "tool-switch-option active" : "tool-switch-option"
                  }
                  aria-pressed={active}
                  disabled={active}
                  onClick={() => navigate(id)}
                >
                  {converterDirectionLabel(memberName(id))}
                </button>
              )
            })}
          </div>
        )
      })()}

      {/* --- WORKSPACE SPECIAL VIEWS --- */}
      {["passport-photo", "image-crop", "image-resize", "edit-image"].includes(tool.id) && files[0] ? (
        <div className="mt-6">
          <div className="mb-4 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="break-words font-semibold text-slate-900">{files[0].name}</p>
              <p className="mt-1 text-xs text-slate-500">
                Your image stays on this device. Nothing is uploaded.
              </p>
            </div>
            <button
              type="button"
              className="text-button inline-flex items-center justify-center gap-2"
              onClick={() => {
                setFiles([])
                setError("")
                setResultState(undefined)
                setStatus("idle")
              }}
            >
              <X size={16} /> {tool.id === "passport-photo" ? "Change photo" : "Change image"}
            </button>
          </div>
          {tool.id === "passport-photo" ? (
            <PassportPhotoStudio file={files[0]} onComplete={onComplete} />
          ) : tool.id === "edit-image" ? (
            <ImageEnhanceStudio file={files[0]} onComplete={onComplete} />
          ) : (
            <ImageEditorStudio
              file={files[0]}
              mode={tool.id === "image-crop" ? "crop" : "resize"}
              onComplete={onComplete}
            />
          )}
        </div>
      ) : tool.id === "humanizer" ? (
        <HumanizerStudio toolId={tool.id} onComplete={onComplete} />
      ) : tool.id === "bulk-letters" ? (
        <BulkLettersStudio onComplete={onComplete} currentUser={currentUser} />
      ) : tool.id === "sign-pdf" ? (
        <SignStudio onComplete={onComplete} initialFile={files[0]} signedIn={Boolean(currentUser)} navigate={navigate} />
      ) : tool.id === "export-pdf" ? (
        <div className="panel" style={{ padding: "28px", maxWidth: "920px" }}>
          <h2 style={{ marginBottom: "8px" }}>Export your PDF</h2>
          <p style={{ color: "var(--muted)", fontSize: "13px", marginBottom: "20px" }}>
            Choose the format you need. Each option opens the right tool with your file.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
            {[
              { id: "pdf-to-word", label: "PDF to Word", desc: "Editable DOCX document", badge: "DOCX" },
              { id: "pdf-to-ppt", label: "PDF to PowerPoint", desc: "Editable slides", badge: "PPTX" },
              { id: "pdf-to-excel", label: "PDF to Excel", desc: "Extract tables to spreadsheet", badge: "XLSX" },
              { id: "pdf-to-jpg", label: "PDF to JPG", desc: "Export pages as images", badge: "JPG" },
              { id: "convert", label: "More conversions", desc: "Other formats and tools", badge: "MORE" },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className="tool-card"
                style={{ textAlign: "left", cursor: "pointer", minHeight: "unset" }}
                onClick={() => navigate?.(item.id)}
              >
                <div className="tool-card-top">
                  <span className="tool-badge-box color-teal"><FileOutput size={18} /></span>
                  <span className="badge-live">{item.badge}</span>
                </div>
                <h3>{item.label}</h3>
                <p>{item.desc}</p>
              </button>
            ))}
          </div>
        </div>
      ) : tool.id === "meetings" ? (
        <div
          className="tool-layout"
          style={{ gridTemplateColumns: "1.3fr 1fr", gap: "20px" }}
        >
          <div className="panel input-panel">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2>Virtual Meeting Studio</h2>
                <p style={{ color: "var(--muted)", fontSize: "12px" }}>
                  In-browser simulated HD virtual meeting stage with mock
                  stream, animated equalizer &amp; live collaboration.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="live-badge">
                  <span
                    style={{
                      width: 6,

                      height: 6,

                      borderRadius: "50%",

                      background: inMeeting ? "#10b981" : "#94a3b8",

                      display: "inline-block",

                      animation: inMeeting ? "pulse 1.2s infinite" : "none",
                    }}
                  />
                  {inMeeting
                    ? `LIVE · ${formatDisplayTimer(meetingTimer)}`
                    : "IDLE"}
                </span>
              </div>
            </div>

            {/* Video Viewport Stage */}
            <div
              style={{
                background: "#080c14",

                borderRadius: "10px",

                height: "280px",

                display: "flex",

                flexDirection: "column",

                alignItems: "center",

                justifyContent: "center",

                border: "1px solid var(--border)",

                position: "relative",

                overflow: "hidden",

                color: "#e2e8f0",
              }}
            >
              {isScreenSharing ? (
                <div
                  style={{
                    width: "100%",

                    height: "100%",

                    background: "#0f172a",

                    display: "flex",

                    flexDirection: "column",

                    alignItems: "center",

                    justifyContent: "center",

                    padding: "20px",

                    textAlign: "center",
                  }}
                >
                  <Monitor size={48} className="text-indigo-400 mb-2" />
                  <div className="font-semibold text-sm">
                    Sharing Screen: Masterfilepro Workspace Canvas
                  </div>
                  <small style={{ color: "var(--muted)", marginTop: 4 }}>
                    Live desktop presentation feed · 1080p 60fps
                  </small>
                  <button
                    type="button"
                    className="text-button"
                    style={{
                      marginTop: "12px",

                      background: "#ef444422",

                      color: "var(--danger-ink)",

                      border: "1px solid #ef444455",

                      padding: "4px 10px",

                      borderRadius: "4px",
                    }}
                    onClick={() => {
                      setIsScreenSharing(false)

                      notify("Screen sharing stopped.")
                    }}
                  >
                    Stop Sharing
                  </button>
                </div>
              ) : cameraOff ? (
                <div style={{ textAlign: "center", color: "var(--muted)" }}>
                  <div
                    style={{
                      width: 64,

                      height: 64,

                      borderRadius: "50%",

                      background: "#1e293b",

                      display: "grid",

                      placeItems: "center",

                      margin: "0 auto 10px",

                      border: "1px solid #334155",
                    }}
                  >
                    <CameraOff size={28} />
                  </div>
                  <div className="font-semibold text-sm">Camera Disabled</div>
                  <small>
                    Click 'Turn On Camera' to activate virtual studio feed
                  </small>
                </div>
              ) : (
                <div
                  style={{
                    width: "100%",

                    height: "100%",

                    display: "flex",

                    flexDirection: "column",

                    alignItems: "center",

                    justifyContent: "center",

                    background:
                      "radial-gradient(ellipse at center, #1e1b4b 0%, #080c14 70%)",

                    position: "relative",
                  }}
                >
                  <div
                    style={{
                      width: 72,

                      height: 72,

                      borderRadius: "50%",

                      background: "#06204D",

                      border: "2px solid var(--accent)",

                      display: "grid",

                      placeItems: "center",

                      color: "var(--accent-hover)",

                      fontSize: "20px",

                      fontWeight: 700,

                      boxShadow: "0 0 25px rgba(var(--accent-rgb), 0.4)",

                      marginBottom: 10,
                    }}
                  >
                    YO
                  </div>
                  <div className="font-semibold text-sm text-indigo-200">
                    You (Host) · HD 1080p Virtual Feed
                  </div>
                  {/* the simulated video tile stays dark in both themes */}
                  <small style={{ color: "#94a3b8", marginTop: 2 }}>
                    Masterfilepro Virtual Studio Feed · Simulated 30fps
                  </small>
                  {/* Active Equalizer animation when unmuted */}
                  {!micMuted && (
                    <div
                      style={{
                        display: "flex",

                        alignItems: "flex-end",

                        gap: 3,

                        height: 16,

                        marginTop: 10,
                      }}
                    >
                      {[12, 16, 8, 14, 10].map((h, i) => (
                        <div
                          key={i}
                          style={{
                            width: 3,

                            height: h,

                            backgroundColor: "#10b981",

                            borderRadius: 1,

                            animation: "pulse 0.8s infinite ease-in-out",

                            animationDelay: `${i * 0.15}s`,
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Live badge overlay in video viewport */}
              {inMeeting && (
                <div
                  style={{
                    position: "absolute",

                    top: "12px",

                    left: "12px",

                    background: "rgba(16, 185, 129, 0.25)",

                    border: "1px solid rgba(16, 185, 129, 0.5)",

                    color: "var(--ok-ink)",

                    padding: "3px 8px",

                    borderRadius: "4px",

                    fontSize: "11px",

                    fontWeight: 600,
                  }}
                >
                  REC · {formatDisplayTimer(meetingTimer)}
                </div>
              )}
            </div>

            {/* Media Controls Dock */}
            <div
              style={{
                display: "flex",

                flexWrap: "wrap",

                gap: "8px",

                marginTop: "14px",

                alignItems: "center",
              }}
            >
              <button
                type="button"
                className="text-button"
                style={{
                  border: "1px solid var(--border)",

                  padding: "8px 12px",

                  borderRadius: "6px",

                  display: "flex",

                  alignItems: "center",

                  gap: "6px",
                }}
                onClick={() => {
                  setMicMuted((m) => !m)

                  notify(micMuted ? "Microphone unmuted." : "Microphone muted.")
                }}
              >
                {micMuted ? (
                  <MicOff size={16} color="#ef4444" />
                ) : (
                  <Mic size={16} color="#10b981" />
                )}
                {micMuted ? "Unmute Mic" : "Mute Mic"}
              </button>

              <button
                type="button"
                className="text-button"
                style={{
                  border: "1px solid var(--border)",

                  padding: "8px 12px",

                  borderRadius: "6px",

                  display: "flex",

                  alignItems: "center",

                  gap: "6px",
                }}
                onClick={() => {
                  setCameraOff((c) => !c)

                  notify(cameraOff ? "Camera turned on." : "Camera turned off.")
                }}
              >
                {cameraOff ? (
                  <CameraOff size={16} color="#ef4444" />
                ) : (
                  <Camera size={16} />
                )}
                {cameraOff ? "Turn On Camera" : "Turn Off Camera"}
              </button>

              <button
                type="button"
                className="text-button"
                style={{
                  border: "1px solid var(--border)",

                  padding: "8px 12px",

                  borderRadius: "6px",

                  display: "flex",

                  alignItems: "center",

                  gap: "6px",

                  background: isScreenSharing
                    ? "rgba(99, 102, 241, 0.15)"
                    : "transparent",

                  color: isScreenSharing ? "#818cf8" : "inherit",
                }}
                onClick={() => {
                  setIsScreenSharing((s) => !s)

                  notify(
                    !isScreenSharing
                      ? "Screen sharing started."
                      : "Screen sharing stopped.",
                  )
                }}
              >
                <Monitor size={16} />
                {isScreenSharing ? "Stop Sharing" : "Share Screen"}
              </button>
            </div>

            {/* Room Key Input */}
            <div style={{ marginTop: "14px" }}>
              <label>
                Meeting Room Key
                <input
                  aria-label="Room name"
                  value={meetingRoomKey}
                  onChange={(e) => setMeetingRoomKey(e.target.value)}
                  placeholder="Enter room name"
                />
              </label>
            </div>

            <button
              type="button"
              className="primary"
              style={{
                marginTop: "14px",

                width: "100%",

                background: inMeeting ? "#ef4444" : "#4f46e5",

                color: "#ffffff",
              }}
              onClick={() => {
                setInMeeting(!inMeeting)

                if (!inMeeting) {
                  onComplete("Video Meetings")

                  notify("Connected to video meeting room.", "success")
                } else {
                  notify("Left meeting room.")
                }
              }}
            >
              <Video size={17} />
              {inMeeting ? "Leave Meeting" : "Start Meeting"}
            </button>
          </div>

          {/* Right Column: Interactive Sidebar (Chat & Participants) */}
          <div
            className="panel result-panel flex flex-col"
            style={{ padding: "18px" }}
          >
            <div
              className="flex items-center justify-between border-b pb-3 mb-3"
              style={{ borderColor: "var(--border)" }}
            >
              <div className="flex gap-2">
                <button
                  type="button"
                  className={sidebarTab === "chat" ? "primary" : "text-button"}
                  style={{ padding: "5px 10px", fontSize: "11px" }}
                  onClick={() => setSidebarTab("chat")}
                >
                  <MessageSquare size={13} /> Chat ({chatMessages.length})
                </button>
                <button
                  type="button"
                  className={
                    sidebarTab === "participants" ? "primary" : "text-button"
                  }
                  style={{ padding: "5px 10px", fontSize: "11px" }}
                  onClick={() => setSidebarTab("participants")}
                >
                  <Users size={13} /> People (4)
                </button>
              </div>
              <button
                type="button"
                className="text-button"
                style={{ fontSize: "11px" }}
                onClick={() => {
                  if (typeof navigator !== "undefined" && navigator.clipboard) {
                    navigator.clipboard.writeText(
                      `https://masterfilepro.com/#meetings?room=${meetingRoomKey}`,
                    )
                  }

                  notify("Meeting link copied to clipboard!", "success")
                }}
              >
                <Share2 size={13} /> Copy Link
              </button>
            </div>

            {sidebarTab === "chat" ? (
              <div
                className="flex flex-col flex-1"
                style={{ minHeight: "320px" }}
              >
                <div
                  className="flex-1 overflow-y-auto mb-3 space-y-2"
                  style={{ maxHeight: "280px", paddingRight: "4px" }}
                >
                  {chatMessages.map((msg) => (
                    <div
                      key={msg.id}
                      style={{
                        padding: "8px 10px",

                        borderRadius: "6px",

                        background:
                          msg.sender === "You"
                            ? "rgba(99, 102, 241, 0.15)"
                            : "var(--surface-hover)",

                        fontSize: "12px",

                        border: "1px solid var(--border)",
                      }}
                    >
                      <div
                        className="flex justify-between text-xs mb-1"
                        style={{ color: "var(--muted)" }}
                      >
                        <strong
                          style={{
                            color:
                              msg.sender === "You"
                                ? "var(--info-ink)"
                                : "var(--text)",
                          }}
                        >
                          {msg.sender}
                        </strong>
                        <span style={{ fontSize: "10px" }}>{msg.time}</span>
                      </div>
                      <p
                        style={{
                          margin: 0,

                          color: "var(--text)",

                          lineHeight: "1.4",
                        }}
                      >
                        {msg.text}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="flex gap-2 mt-auto">
                  <input
                    aria-label="Chat message"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()

                        handleSendMeetingChat(chatInput)
                      }
                    }}
                    placeholder="Type a message..."
                    style={{
                      flex: 1,

                      padding: "8px 10px",

                      borderRadius: "6px",

                      border: "1px solid var(--border)",

                      background: "var(--bg)",

                      color: "var(--text)",

                      fontSize: "12px",
                    }}
                  />
                  <button
                    type="button"
                    className="primary"
                    style={{ padding: "8px 12px", fontSize: "12px" }}
                    onClick={() => handleSendMeetingChat(chatInput)}
                  >
                    <Send size={14} /> Send
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {[
                  {
                    name: "You (Host)",

                    role: "Host",

                    mic: !micMuted,

                    cam: !cameraOff,
                  },

                  {
                    name: "Sarah Chen (Design Lead)",

                    role: "Collaborator",

                    mic: true,

                    cam: true,
                  },

                  {
                    name: "Marcus Vance (Engineer)",

                    role: "Collaborator",

                    mic: false,

                    cam: true,
                  },

                  {
                    name: "Elena Rostova (PM)",

                    role: "Collaborator",

                    mic: true,

                    cam: false,
                  },
                ].map((p, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2 rounded border"
                    style={{
                      borderColor: "var(--border)",

                      background: "var(--surface-hover)",
                    }}
                  >
                    <div>
                      <div className="font-medium text-xs text-white">
                        {p.name}
                      </div>
                      <small
                        style={{ color: "var(--muted)", fontSize: "10px" }}
                      >
                        {p.role}
                      </small>
                    </div>
                    <div className="flex gap-2 text-slate-400">
                      {p.mic ? (
                        <Mic size={14} color="#10b981" />
                      ) : (
                        <MicOff size={14} color="#ef4444" />
                      )}
                      {p.cam ? (
                        <Camera size={14} color="#60a5fa" />
                      ) : (
                        <CameraOff size={14} color="#ef4444" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : tool.id === "whiteboards" ? (
        <div className="tool-layout" style={{ gridTemplateColumns: "1fr" }}>
          <div className="panel input-panel">
            {/* Whiteboard Toolbar */}
            <div
              style={{
                display: "flex",

                flexWrap: "wrap",

                alignItems: "center",

                gap: "10px",

                marginBottom: "14px",

                paddingBottom: "12px",

                borderBottom: "1px solid var(--border)",
              }}
            >
              {/* Drawing Tools */}
              <div style={{ display: "flex", gap: "4px" }}>
                {[
                  { id: "pen", label: "Pen", icon: PenTool },

                  { id: "line", label: "Line", icon: Minus },

                  { id: "rect", label: "Rect", icon: Square },

                  { id: "circle", label: "Circle", icon: Circle },

                  { id: "eraser", label: "Eraser", icon: Trash2 },

                  { id: "text", label: "Text", icon: Type },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={
                      activeShapeTool === t.id ? "primary" : "text-button"
                    }
                    style={{
                      padding: "5px 9px",

                      fontSize: "12px",

                      display: "flex",

                      alignItems: "center",

                      gap: 4,
                    }}
                    onClick={() => setActiveShapeTool(t.id as any)}
                  >
                    <t.icon size={13} /> {t.label}
                  </button>
                ))}
              </div>

              {/* 10 Palette Color Swatches */}
              <div
                style={{
                  display: "flex",

                  alignItems: "center",

                  gap: "5px",

                  marginLeft: "6px",
                }}
              >
                {[
                  "#0f172a",

                  "#4f46e5",

                  "#059669",

                  "#dc2626",

                  "#d97706",

                  "#0284c7",

                  "#9333ea",

                  "#ec4899",

                  "#64748b",

                  "#ffffff",
                ].map((c) => (
                  <button
                    key={c}
                    type="button"
                    style={{
                      width: "20px",

                      height: "20px",

                      borderRadius: "50%",

                      background: c,

                      border:
                        brushColor === c
                          ? "2px solid #ffffff"
                          : "1px solid #475569",

                      boxShadow:
                        brushColor === c ? "0 0 0 2px #6366f1" : "none",

                      cursor: "pointer",

                      padding: 0,
                    }}
                    onClick={() => {
                      setBrushColor(c)

                      if (activeShapeTool === "eraser")
                        setActiveShapeTool("pen")
                    }}
                    aria-label={`Color ${c}`}
                  />
                ))}

                {/* Full Spectrum Color Picker (16M Colors) */}
                <label
                  title="Choose custom color from full spectrum"
                  style={{
                    position: "relative",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "24px",
                    height: "24px",
                    borderRadius: "50%",
                    cursor: "pointer",
                    background:
                      "conic-gradient(red, yellow, lime, aqua, blue, magenta, red)",
                    padding: "2px",
                    marginLeft: "4px",
                    boxShadow: ![
                      "#0f172a",
                      "#4f46e5",
                      "#059669",
                      "#dc2626",
                      "#d97706",
                      "#0284c7",
                      "#9333ea",
                      "#ec4899",
                      "#64748b",
                      "#ffffff",
                    ].includes(brushColor)
                      ? "0 0 0 2px #6366f1, 0 2px 8px rgba(99, 102, 241, 0.4)"
                      : "none",
                    transition: "transform 0.15s ease, box-shadow 0.15s ease",
                  }}
                >
                  <span
                    style={{
                      width: "100%",
                      height: "100%",
                      borderRadius: "50%",
                      background: brushColor,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      border: "1.5px solid rgba(255, 255, 255, 0.9)",
                      boxSizing: "border-box",
                    }}
                  >
                    <Palette
                      size={10}
                      color="#ffffff"
                      style={{
                        filter: "drop-shadow(0 1px 1px rgba(0,0,0,0.8))",
                      }}
                    />
                  </span>
                  <input
                    type="color"
                    value={brushColor}
                    onChange={(e) => {
                      setBrushColor(e.target.value)
                      if (activeShapeTool === "eraser")
                        setActiveShapeTool("pen")
                    }}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: "100%",
                      opacity: 0,
                      cursor: "pointer",
                      padding: 0,
                      border: "none",
                    }}
                    aria-label="Full color spectrum picker"
                  />
                </label>
              </div>

              {/* Brush Thickness Slider */}
              <div
                style={{
                  display: "flex",

                  alignItems: "center",

                  gap: "6px",

                  marginLeft: "8px",

                  fontSize: "11px",
                }}
              >
                <span>Size:</span>
                <input
                  aria-label="Size"
                  type="range"
                  min={1}
                  max={32}
                  value={brushSize}
                  onChange={(e) => setBrushSize(Number(e.target.value))}
                  style={{ width: "70px", accentColor: "#6366f1" }}
                />
                <span style={{ minWidth: "24px", color: "var(--muted)" }}>
                  {brushSize}px
                </span>
              </div>

              {/* Undo / Redo controls */}
              <div style={{ display: "flex", gap: "4px", marginLeft: "auto" }}>
                <button
                  type="button"
                  className="text-button"
                  disabled={!canUndo}
                  style={{ padding: "4px 8px", fontSize: "12px" }}
                  onClick={handleWhiteboardUndo}
                  title="Undo (Ctrl+Z)"
                >
                  <Undo2 size={14} /> Undo
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={!canRedo}
                  style={{ padding: "4px 8px", fontSize: "12px" }}
                  onClick={handleWhiteboardRedo}
                  title="Redo (Ctrl+Y)"
                >
                  <Redo2 size={14} /> Redo
                </button>
                <button
                  type="button"
                  className="text-button"
                  style={{ padding: "4px 8px", fontSize: "12px" }}
                  onClick={() => {
                    whiteboardRenderSeqRef.current++

                    const canvas = canvasRef.current

                    if (canvas) {
                      const ctx = canvas.getContext("2d")

                      if (ctx) {
                        ctx.fillStyle = "#ffffff"

                        ctx.fillRect(0, 0, canvas.width, canvas.height)

                        whiteboardHistoryRef.current.push(
                          canvas.toDataURL("image/png"),
                        )

                        setCanUndo(whiteboardHistoryRef.current.canUndo())

                        setCanRedo(whiteboardHistoryRef.current.canRedo())
                      }
                    }

                    notify("Whiteboard canvas cleared.")
                  }}
                >
                  Clear Board
                </button>
              </div>

              {/* Export actions */}
              <div style={{ display: "flex", gap: "6px" }}>
                <button
                  type="button"
                  className="primary"
                  style={{ fontSize: "12px", padding: "6px 12px" }}
                  onClick={() => {
                    const canvas = canvasRef.current

                    if (canvas) {
                      const dataUrl = canvas.toDataURL("image/png")

                      const a = document.createElement("a")

                      a.href = dataUrl

                      a.download = `masterfilepro-whiteboard-${Date.now()}.png`

                      a.click()

                      saveSessionDocument({
                        name: a.download,

                        toolSource: "Whiteboards",

                        category: "images",

                        dataUrl,
                      })

                      setSessionDocs(getSessionDocuments())

                      onComplete("Whiteboards")

                      notify(
                        "Whiteboard exported as PNG and saved to My Documents.",

                        "success",
                      )
                    }
                  }}
                >
                  <Download size={14} /> Export PNG
                </button>
                <button
                  type="button"
                  className="text-button"
                  style={{
                    fontSize: "12px",

                    padding: "6px 10px",

                    border: "1px solid var(--border)",

                    borderRadius: "6px",
                  }}
                  onClick={() => {
                    const canvas = canvasRef.current

                    if (canvas) {
                      const offscreen = document.createElement("canvas")

                      offscreen.width = canvas.width

                      offscreen.height = canvas.height

                      const offCtx = offscreen.getContext("2d")

                      if (offCtx) {
                        offCtx.fillStyle = "#ffffff"

                        offCtx.fillRect(0, 0, offscreen.width, offscreen.height)

                        offCtx.drawImage(canvas, 0, 0)
                      }

                      const dataUrl = offscreen.toDataURL("image/jpeg", 0.95)

                      const a = document.createElement("a")

                      a.href = dataUrl

                      a.download = `masterfilepro-whiteboard-${Date.now()}.jpg`

                      a.click()

                      saveSessionDocument({
                        name: a.download,

                        toolSource: "Whiteboards",

                        category: "images",

                        dataUrl,
                      })

                      setSessionDocs(getSessionDocuments())

                      onComplete("Whiteboards")

                      notify(
                        "Whiteboard exported as JPEG and saved to My Documents.",

                        "success",
                      )
                    }
                  }}
                >
                  <Download size={14} /> Export JPEG
                </button>
              </div>
            </div>

            {/* High-DPI Whiteboard Canvas */}
            <canvas
              ref={canvasRef}
              width={1200}
              height={650}
              style={{
                width: "100%",

                height: "auto",

                background: "#ffffff",

                borderRadius: "8px",

                border: "1px solid var(--border)",

                cursor: activeShapeTool === "text" ? "text" : "crosshair",

                touchAction: "none",
              }}
              onPointerDown={(e) => {
                const canvas = canvasRef.current

                if (!canvas) return

                const ctx = canvas.getContext("2d")

                if (!ctx) return

                const rect = canvas.getBoundingClientRect()

                const scaleX = canvas.width / rect.width

                const scaleY = canvas.height / rect.height

                const x = (e.clientX - rect.left) * scaleX

                const y = (e.clientY - rect.top) * scaleY

                if (activeShapeTool === "text") {
                  const input = window.prompt(
                    "Enter text annotation to place on whiteboard:",

                    "Note: ",
                  )

                  if (input) {
                    ctx.font = `bold ${Math.max(16, brushSize * 3)}px 'DM Sans', sans-serif`

                    ctx.fillStyle = brushColor

                    ctx.fillText(input, x, y)

                    whiteboardHistoryRef.current.push(
                      canvas.toDataURL("image/png"),
                    )

                    setCanUndo(whiteboardHistoryRef.current.canUndo())

                    setCanRedo(whiteboardHistoryRef.current.canRedo())
                  }

                  return
                }

                isDrawingRef.current = true

                startPosRef.current = { x, y }

                snapshotRef.current = ctx.getImageData(
                  0,

                  0,

                  canvas.width,

                  canvas.height,
                )

                ctx.lineWidth = brushSize

                ctx.strokeStyle =
                  activeShapeTool === "eraser" ? "#ffffff" : brushColor

                ctx.fillStyle = brushColor

                ctx.beginPath()

                ctx.moveTo(x, y)
              }}
              onPointerMove={(e) => {
                if (!isDrawingRef.current) return

                const canvas = canvasRef.current

                if (!canvas) return

                const ctx = canvas.getContext("2d")

                if (!ctx) return

                const rect = canvas.getBoundingClientRect()

                const scaleX = canvas.width / rect.width

                const scaleY = canvas.height / rect.height

                const currentX = (e.clientX - rect.left) * scaleX

                const currentY = (e.clientY - rect.top) * scaleY

                if (activeShapeTool === "pen" || activeShapeTool === "eraser") {
                  ctx.lineWidth =
                    activeShapeTool === "eraser" ? brushSize * 2 : brushSize

                  ctx.strokeStyle =
                    activeShapeTool === "eraser" ? "#ffffff" : brushColor

                  ctx.lineTo(currentX, currentY)

                  ctx.stroke()
                } else if (snapshotRef.current && startPosRef.current) {
                  ctx.putImageData(snapshotRef.current, 0, 0)

                  ctx.lineWidth = brushSize

                  ctx.strokeStyle = brushColor

                  const startX = startPosRef.current.x

                  const startY = startPosRef.current.y

                  if (activeShapeTool === "line") {
                    ctx.beginPath()

                    ctx.moveTo(startX, startY)

                    ctx.lineTo(currentX, currentY)

                    ctx.stroke()
                  } else if (activeShapeTool === "rect") {
                    const w = currentX - startX

                    const h = currentY - startY

                    ctx.strokeRect(startX, startY, w, h)
                  } else if (activeShapeTool === "circle") {
                    const radius = Math.hypot(
                      currentX - startX,

                      currentY - startY,
                    )

                    ctx.beginPath()

                    ctx.arc(startX, startY, radius, 0, 2 * Math.PI)

                    ctx.stroke()
                  }
                }
              }}
              onPointerUp={() => {
                if (!isDrawingRef.current) return

                isDrawingRef.current = false

                const canvas = canvasRef.current

                if (!canvas) return

                whiteboardHistoryRef.current.push(canvas.toDataURL("image/png"))

                setCanUndo(whiteboardHistoryRef.current.canUndo())

                setCanRedo(whiteboardHistoryRef.current.canRedo())
              }}
              onPointerLeave={() => {
                if (!isDrawingRef.current) return

                isDrawingRef.current = false

                const canvas = canvasRef.current

                if (!canvas) return

                whiteboardHistoryRef.current.push(canvas.toDataURL("image/png"))

                setCanUndo(whiteboardHistoryRef.current.canUndo())

                setCanRedo(whiteboardHistoryRef.current.canRedo())
              }}
            />
          </div>
        </div>
      ) : tool.id === "documents" ? (
        <div className="tool-layout" style={{ gridTemplateColumns: "1fr" }}>
          <div className="panel input-panel">
            {/* In-Browser Storage Vault Card */}
            <div
              style={{
                borderRadius: "12px",

                border: "1px solid rgba(16, 185, 129, 0.35)",

                background:
                  "linear-gradient(135deg, rgba(16, 185, 129, 0.08) 0%, rgba(59, 130, 246, 0.04) 100%)",

                padding: "16px 20px",

                marginBottom: "18px",

                display: "flex",

                flexDirection: "column",

                gap: "12px",
              }}
            >
              <div
                style={{
                  display: "flex",

                  justifyContent: "space-between",

                  alignItems: "center",

                  flexWrap: "wrap",

                  gap: "12px",
                }}
              >
                <div
                  style={{ display: "flex", alignItems: "center", gap: "12px" }}
                >
                  <div
                    style={{
                      width: "42px",

                      height: "42px",

                      borderRadius: "10px",

                      background: "var(--surface)",

                      display: "flex",

                      alignItems: "center",

                      justifyContent: "center",

                      border: "1px solid var(--border)",

                      boxShadow: "0 2px 6px rgba(0,0,0,0.06)",
                    }}
                  >
                    <Database size={22} style={{ color: "var(--ok-ink)" }} />
                  </div>
                  <div>
                    <h3
                      style={{
                        margin: 0,

                        fontSize: "15px",

                        fontWeight: 700,

                        color: "var(--text)",

                        display: "flex",

                        alignItems: "center",

                        gap: "8px",

                        flexWrap: "wrap",
                      }}
                    >
                      <span>In-Browser Private Vault</span>
                      <span
                        style={{
                          fontSize: "11px",

                          padding: "2px 8px",

                          borderRadius: "10px",

                          background: "rgba(16, 185, 129, 0.15)",

                          color: "var(--ok-ink)",

                          fontWeight: 650,

                          border: "1px solid rgba(16, 185, 129, 0.3)",
                        }}
                      >
                        100% Private to Your Device · No Cross-User Sharing
                      </span>
                    </h3>
                    <p
                      style={{
                        margin: "3px 0 0 0",

                        fontSize: "12px",

                        color: "var(--muted)",
                      }}
                    >
                      All files and conversions exist strictly inside your
                      personal browser&apos;s local IndexedDB storage. No other
                      user or external server can ever see or access your
                      documents.
                    </p>
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    flexWrap: "wrap",
                  }}
                >
                  <span
                    style={{
                      fontSize: "12px",

                      color: "var(--muted)",

                      display: "inline-flex",

                      alignItems: "center",

                      gap: "6px",

                      background: "var(--surface)",

                      padding: "6px 12px",

                      borderRadius: "8px",

                      border: "1px solid var(--border)",
                    }}
                  >
                    <span
                      style={{
                        width: "8px",

                        height: "8px",

                        borderRadius: "50%",

                        background: "#10b981",

                        display: "inline-block",

                        boxShadow: "0 0 6px #10b981",
                      }}
                    />
                    IndexedDB Local Storage Active
                  </span>
                </div>
              </div>
            </div>

            {/* Top Stats Banner */}
            <div
              style={{
                display: "flex",

                flexWrap: "wrap",

                alignItems: "center",

                justifyContent: "space-between",

                padding: "14px 18px",

                borderRadius: "8px",

                background: "var(--surface-hover)",

                border: "1px solid var(--border)",

                marginBottom: "16px",

                gap: "12px",
              }}
            >
              <div
                style={{
                  display: "flex",

                  flexWrap: "wrap",

                  gap: "20px",

                  fontSize: "13.5px",

                  alignItems: "center",
                }}
              >
                <div>
                  <span style={{ color: "var(--muted)" }}>
                    Total Documents:{" "}
                  </span>
                  <strong style={{ color: "var(--text)" }}>
                    {sessionDocs.length}
                  </strong>
                </div>
                <div>
                  <span style={{ color: "var(--muted)" }}>Active Filter: </span>
                  <strong
                    style={{
                      color: "var(--info-ink)",
                      textTransform: "uppercase",
                    }}
                  >
                    {docCategory}
                  </strong>
                </div>
                <div
                  style={{ display: "flex", alignItems: "center", gap: "6px" }}
                >
                  <span style={{ color: "var(--muted)" }}>Storage: </span>
                  <span
                    style={{
                      display: "inline-flex",

                      alignItems: "center",

                      gap: "6px",

                      color: "var(--ok-ink)",

                      fontWeight: 600,
                    }}
                  >
                    <span
                      style={{
                        width: "8px",

                        height: "8px",

                        borderRadius: "50%",

                        background: "#10b981",

                        display: "inline-block",

                        boxShadow: "0 0 6px #10b981",
                      }}
                    />
                    IndexedDB Persistent Database
                  </span>
                </div>
                <div>
                  <span style={{ color: "var(--muted)" }}>Total Size: </span>
                  <strong style={{ color: "var(--text)" }}>
                    {dbStats?.formattedSize ||
                      safeFormatByteSize(
                        sessionDocs.reduce(
                          (acc, d) =>
                            acc +
                            (d.rawSize ||
                              (d.blob
                                ? d.blob.size
                                : d.contentSnippet?.length || 1024)),

                          0,
                        ),
                      )}
                  </strong>
                </div>
              </div>

              {/* Upload Document Action & Clear All */}
              <div
                style={{ display: "flex", alignItems: "center", gap: "10px" }}
              >
                <label
                  className="primary"
                  style={{
                    padding: "8px 14px",

                    fontSize: "13.5px",

                    cursor: "pointer",

                    margin: 0,

                    display: "inline-flex",

                    alignItems: "center",

                    gap: "6px",
                  }}
                >
                  <Upload size={15} /> Upload Document
                  <input
                    type="file"
                    multiple
                    style={{ display: "none" }}
                    onChange={handleUploadDocuments}
                  />
                </label>

                {sessionDocs.length > 0 && (
                  <button
                    type="button"
                    className="text-button"
                    style={{
                      padding: "7px 12px",

                      border: "1px solid var(--border)",

                      borderRadius: "6px",

                      fontSize: "12.5px",

                      color: "var(--danger-ink)",
                    }}
                    onClick={() => setShowClearConfirm(true)}
                  >
                    <Trash2 size={14} /> Clear Library
                  </button>
                )}
              </div>
            </div>

            {/* Toolbar: Search & Category Filter Pills */}
            <div
              style={{
                display: "flex",

                flexWrap: "wrap",

                alignItems: "center",

                gap: "10px",

                marginBottom: "16px",
              }}
            >
              {/* Search Bar */}
              <div
                style={{
                  display: "flex",

                  alignItems: "center",

                  gap: "9px",

                  background: "var(--bg)",

                  border: "1px solid var(--border)",

                  borderRadius: "7px",

                  padding: "8px 14px",

                  flex: "1 1 240px",
                }}
              >
                <Search size={16} color="var(--muted)" />
                <input
                  aria-label="Search documents"
                  value={docSearch}
                  onChange={(e) => setDocSearch(e.target.value)}
                  placeholder="Search documents by name or tool source..."
                  style={{
                    background: "none",

                    border: "none",

                    outline: "none",

                    color: "var(--text)",

                    fontSize: "13.5px",

                    width: "100%",
                  }}
                />
                {docSearch && (
                  <button
                    type="button"
                    onClick={() => setDocSearch("")}
                    style={{ color: "var(--muted)", padding: 0 }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Category Filter Pills */}
              <div style={{ display: "flex", flexWrap: "wrap", gap: "7px" }}>
                {[
                  { id: "all", label: "All" },

                  { id: "pdf", label: "PDFs" },

                  { id: "sheets", label: "Sheets" },

                  { id: "slides", label: "Slides" },

                  { id: "images", label: "Images" },

                  { id: "audio-text", label: "Audio / Text" },

                  { id: "docs", label: "Documents" },
                ].map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={
                      docCategory === cat.id ? "primary" : "text-button"
                    }
                    style={{
                      padding: "6px 12px",

                      fontSize: "12.5px",

                      borderRadius: "6px",

                      border:
                        docCategory === cat.id
                          ? "none"
                          : "1px solid var(--border)",
                    }}
                    onClick={() => setDocCategory(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              {/* View Mode Toggle */}
              <div style={{ display: "flex", gap: "6px", marginLeft: "auto" }}>
                <button
                  type="button"
                  className={
                    docViewMode === "table" ? "primary" : "text-button"
                  }
                  style={{ padding: "6px 11px", fontSize: "12.5px" }}
                  onClick={() => setDocViewMode("table")}
                  title="Table View"
                >
                  <List size={15} /> Table
                </button>
                <button
                  type="button"
                  className={docViewMode === "grid" ? "primary" : "text-button"}
                  style={{ padding: "6px 11px", fontSize: "12.5px" }}
                  onClick={() => setDocViewMode("grid")}
                  title="Grid Cards"
                >
                  <LayoutGrid size={15} /> Grid
                </button>
              </div>
            </div>

            {/* Document Listing Surface */}
            {(() => {
              const displayed =
                typeof filterDocuments === "function"
                  ? filterDocuments(docSearch, docCategory, sessionDocs)
                  : sessionDocs.filter(
                      (d) =>
                        (!docSearch ||
                          d.name

                            .toLowerCase()

                            .includes(docSearch.toLowerCase())) &&
                        (docCategory === "all" || d.category === docCategory),
                    )

              if (displayed.length === 0) {
                if (sessionDocs.length === 0) {
                  return (
                    <div
                      style={{
                        padding: "48px 24px",

                        textAlign: "center",

                        color: "var(--muted)",

                        border: "1px dashed var(--border)",

                        borderRadius: "8px",

                        marginTop: "16px",
                      }}
                    >
                      <Database
                        size={40}
                        style={{
                          margin: "0 auto 12px",

                          opacity: 0.6,

                          color: "var(--accent-text)",
                        }}
                      />
                      <h3
                        style={{
                          fontSize: "16px",

                          color: "var(--text)",

                          marginBottom: "6px",
                        }}
                      >
                        Database is empty
                      </h3>
                      <p
                        style={{
                          fontSize: "13px",

                          maxWidth: "440px",

                          margin: "0 auto 18px",

                          lineHeight: "1.5",
                        }}
                      >
                        All files and documents have been permanently deleted
                        from the database. Upload a document or complete a
                        conversion task to populate your library.
                      </p>
                      <div
                        style={{
                          display: "flex",

                          justifyContent: "center",

                          gap: "10px",

                          flexWrap: "wrap",
                        }}
                      >
                        <label
                          className="primary"
                          style={{
                            padding: "8px 16px",

                            fontSize: "13px",

                            cursor: "pointer",

                            margin: 0,

                            display: "inline-flex",

                            alignItems: "center",

                            gap: "6px",
                          }}
                        >
                          <Upload size={15} /> Upload Document
                          <input
                            type="file"
                            multiple
                            style={{ display: "none" }}
                            onChange={handleUploadDocuments}
                          />
                        </label>
                        <button
                          type="button"
                          className="text-button"
                          style={{
                            border: "1px solid var(--border)",

                            borderRadius: "6px",

                            padding: "8px 16px",

                            fontSize: "13px",

                            display: "inline-flex",

                            alignItems: "center",

                            gap: "6px",
                          }}
                          onClick={handleRestoreSamples}
                        >
                          <RefreshCw size={14} /> Restore Sample Documents
                        </button>
                      </div>
                    </div>
                  )
                }

                return (
                  <div
                    style={{
                      padding: "40px",

                      textAlign: "center",

                      color: "var(--muted)",

                      border: "1px dashed var(--border)",

                      borderRadius: "8px",

                      marginTop: "16px",
                    }}
                  >
                    <FileText
                      size={36}
                      style={{ margin: "0 auto 10px", opacity: 0.5 }}
                    />
                    <h3 style={{ fontSize: "14px", color: "var(--text)" }}>
                      No documents found
                    </h3>
                    <p style={{ fontSize: "11px", marginTop: "4px" }}>
                      {docSearch || docCategory !== "all"
                        ? "No files match your search criteria. Try resetting filters."
                        : "Upload a document or complete a conversion task to populate your library."}
                    </p>
                    {(docSearch || docCategory !== "all") && (
                      <button
                        type="button"
                        className="text-button"
                        style={{
                          marginTop: "12px",
                          color: "var(--accent-text)",
                        }}
                        onClick={() => {
                          setDocSearch("")

                          setDocCategory("all")
                        }}
                      >
                        Reset Search &amp; Filters
                      </button>
                    )}
                  </div>
                )
              }

              if (docViewMode === "table") {
                return (
                  <div style={{ overflowX: "auto", marginTop: "12px" }}>
                    <table
                      style={{
                        width: "100%",

                        borderCollapse: "collapse",

                        fontSize: "13.5px",

                        textAlign: "left",
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            borderBottom: "1px solid var(--border)",

                            color: "var(--muted)",

                            fontSize: "12.5px",

                            fontWeight: 650,

                            letterSpacing: "0.02em",
                          }}
                        >
                          <th style={{ padding: "12px 14px" }}>
                            Document Name
                          </th>
                          <th style={{ padding: "12px 14px" }}>Tool Source</th>
                          <th style={{ padding: "12px 14px" }}>Category</th>
                          <th style={{ padding: "12px 14px" }}>Size</th>
                          <th style={{ padding: "12px 14px" }}>Added</th>
                          <th
                            style={{ padding: "12px 14px", textAlign: "right" }}
                          >
                            Actions
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {displayed.map((doc) => (
                          <tr
                            key={doc.id}
                            style={{
                              borderBottom: "1px solid var(--border)",

                              transition: "background 0.15s ease",
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.background =
                                "var(--surface-hover)"
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.background = "transparent"
                            }}
                          >
                            <td
                              style={{
                                padding: "13px 14px",

                                fontWeight: 550,

                                color: "var(--text)",
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",

                                  alignItems: "center",

                                  gap: "10px",
                                }}
                              >
                                <FileText size={18} color="var(--accent)" />
                                <span>{doc.name}</span>
                                {doc.id.startsWith("sample-doc") && (
                                  <span
                                    style={{
                                      fontSize: "10px",

                                      padding: "1px 6px",

                                      borderRadius: "4px",

                                      background: "rgba(245, 158, 11, 0.15)",

                                      color: "var(--warn-ink)",

                                      border:
                                        "1px solid rgba(245, 158, 11, 0.3)",

                                      fontWeight: 700,

                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    Starter Sample
                                  </span>
                                )}
                              </div>
                            </td>
                            <td
                              style={{
                                padding: "13px 14px",

                                color: "var(--muted)",

                                fontSize: "13px",
                              }}
                            >
                              {doc.toolSource}
                            </td>
                            <td style={{ padding: "13px 14px" }}>
                              <span
                                style={{
                                  fontSize: "11px",

                                  padding: "3px 8px",

                                  borderRadius: "5px",

                                  background: "rgba(99, 102, 241, 0.15)",

                                  color: "var(--info-ink)",

                                  textTransform: "uppercase",

                                  fontWeight: 650,
                                }}
                              >
                                {doc.category}
                              </span>
                            </td>
                            <td
                              style={{
                                padding: "13px 14px",

                                color: "var(--muted)",

                                fontSize: "13px",
                              }}
                            >
                              {doc.size}
                            </td>
                            <td
                              style={{
                                padding: "13px 14px",

                                color: "var(--muted)",

                                fontSize: "13px",
                              }}
                            >
                              {doc.time}
                            </td>
                            <td
                              style={{
                                padding: "13px 14px",

                                textAlign: "right",
                              }}
                            >
                              <div
                                style={{
                                  display: "inline-flex",

                                  alignItems: "center",

                                  gap: "6px",
                                }}
                              >
                                <button
                                  type="button"
                                  className="text-button"
                                  style={{
                                    padding: "5px 10px",

                                    fontSize: "12.5px",
                                  }}
                                  onClick={() => setPreviewDoc(doc)}
                                  title="Preview Document"
                                >
                                  <Eye size={14} /> View
                                </button>
                                <button
                                  type="button"
                                  className="text-button"
                                  style={{
                                    padding: "5px 10px",

                                    fontSize: "12.5px",
                                  }}
                                  onClick={() => handleDownloadDoc(doc)}
                                  title="Download Document"
                                >
                                  <Download size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="text-button"
                                  style={{
                                    padding: "5px 10px",

                                    fontSize: "12.5px",

                                    color: "var(--danger-ink)",
                                  }}
                                  onClick={() => setDeleteConfirmDoc(doc)}
                                  title="Delete Document"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              }

              return (
                <div
                  style={{
                    display: "grid",

                    gridTemplateColumns:
                      "repeat(auto-fill, minmax(260px, 1fr))",

                    gap: "14px",

                    marginTop: "14px",
                  }}
                >
                  {displayed.map((doc) => (
                    <div
                      key={doc.id}
                      style={{
                        background: "var(--surface-hover)",

                        border: "1px solid var(--border)",

                        borderRadius: "8px",

                        padding: "14px",

                        display: "flex",

                        flexDirection: "column",

                        gap: "10px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",

                          alignItems: "flex-start",

                          justifyContent: "space-between",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",

                            alignItems: "center",

                            gap: "9px",
                          }}
                        >
                          <FileText size={20} color="var(--accent)" />
                          <strong
                            style={{
                              fontSize: "13.5px",

                              color: "var(--text)",

                              maxWidth: "160px",

                              overflow: "hidden",

                              textOverflow: "ellipsis",

                              whiteSpace: "nowrap",
                            }}
                            title={doc.name}
                          >
                            {doc.name}
                          </strong>
                          {doc.id.startsWith("sample-doc") && (
                            <span
                              style={{
                                fontSize: "9px",

                                padding: "1px 5px",

                                borderRadius: "4px",

                                background: "rgba(245, 158, 11, 0.15)",

                                color: "var(--warn-ink)",

                                border: "1px solid rgba(245, 158, 11, 0.3)",

                                fontWeight: 700,

                                whiteSpace: "nowrap",
                              }}
                            >
                              Sample
                            </span>
                          )}
                        </div>
                        <span
                          style={{
                            fontSize: "11px",

                            padding: "3px 8px",

                            borderRadius: "5px",

                            background: "rgba(99, 102, 241, 0.2)",

                            color: "var(--info-ink)",

                            textTransform: "uppercase",

                            fontWeight: 650,
                          }}
                        >
                          {doc.category}
                        </span>
                      </div>

                      <div
                        style={{
                          fontSize: "12.5px",

                          color: "var(--muted)",

                          lineHeight: "1.45",
                        }}
                      >
                        <p style={{ margin: "2px 0" }}>
                          Source: {doc.toolSource}
                        </p>
                        <p style={{ margin: "2px 0" }}>
                          Size: {doc.size} · Added: {doc.time}
                        </p>
                        {doc.contentSnippet && (
                          <p
                            style={{
                              margin: "6px 0 0",

                              fontSize: "11px",

                              color: "var(--text)",

                              fontStyle: "italic",

                              maxHeight: "36px",

                              overflow: "hidden",
                            }}
                          >
                            "{doc.contentSnippet.slice(0, 100)}..."
                          </p>
                        )}
                      </div>

                      <div
                        style={{
                          display: "flex",

                          alignItems: "center",

                          justifyContent: "space-between",

                          marginTop: "auto",

                          paddingTop: "10px",

                          borderTop: "1px solid var(--border)",
                        }}
                      >
                        <button
                          type="button"
                          className="text-button"
                          style={{ fontSize: "12px", padding: "5px 8px" }}
                          onClick={() => setPreviewDoc(doc)}
                        >
                          <Eye size={13} /> Preview
                        </button>
                        <div style={{ display: "flex", gap: "6px" }}>
                          <button
                            type="button"
                            className="text-button"
                            style={{ fontSize: "12px", padding: "5px 8px" }}
                            onClick={() => handleDownloadDoc(doc)}
                            title="Download Document"
                          >
                            <Download size={13} />
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            style={{
                              fontSize: "11px",

                              padding: "4px 6px",

                              color: "var(--danger-ink)",
                            }}
                            onClick={() => setDeleteConfirmDoc(doc)}
                            title="Delete Document"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )
            })()}

            {/* Document Preview Modal */}
            {previewDoc && (
              <div
                style={{
                  position: "fixed",

                  inset: 0,

                  background: "rgba(0, 0, 0, 0.75)",

                  display: "flex",

                  alignItems: "center",

                  justifyContent: "center",

                  zIndex: 9999,

                  padding: "20px",
                }}
              >
                <div
                  style={{
                    background: "var(--surface)",

                    border: "1px solid var(--border)",

                    borderRadius: "10px",

                    maxWidth: "600px",

                    width: "100%",

                    padding: "24px",

                    color: "var(--text)",

                    boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",

                      alignItems: "center",

                      justifyContent: "space-between",

                      marginBottom: "16px",

                      borderBottom: "1px solid var(--border)",

                      paddingBottom: "12px",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",

                        alignItems: "center",

                        gap: "8px",
                      }}
                    >
                      <FileText size={20} color="var(--accent)" />
                      <h3 style={{ fontSize: "16px", margin: 0 }}>
                        {previewDoc.name}
                      </h3>
                    </div>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setPreviewDoc(null)}
                      style={{ padding: "4px" }}
                    >
                      <X size={18} />
                    </button>
                  </div>

                  <div
                    style={{
                      fontSize: "12px",

                      color: "var(--muted)",

                      marginBottom: "14px",
                    }}
                  >
                    <p style={{ margin: "4px 0" }}>
                      <strong>Source Tool:</strong> {previewDoc.toolSource}
                    </p>
                    <p style={{ margin: "4px 0" }}>
                      <strong>Category:</strong>{" "}
                      {previewDoc.category.toUpperCase()}
                    </p>
                    <p style={{ margin: "4px 0" }}>
                      <strong>File Size:</strong> {previewDoc.size}
                    </p>
                    <p style={{ margin: "4px 0" }}>
                      <strong>Date Added:</strong> {previewDoc.time}
                    </p>
                    <p style={{ margin: "4px 0" }}>
                      <strong>Storage:</strong> IndexedDB Persistent Database
                    </p>
                  </div>

                  {previewDoc.dataUrl ? (
                    <div
                      style={{
                        maxHeight: "240px",

                        overflow: "hidden",

                        borderRadius: "6px",

                        border: "1px solid var(--border)",

                        marginBottom: "16px",

                        textAlign: "center",
                      }}
                    >
                      <img
                        src={previewDoc.dataUrl}
                        alt={previewDoc.name}
                        style={{
                          maxWidth: "100%",

                          maxHeight: "240px",

                          objectFit: "contain",
                        }}
                      />
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: "16px",

                        background: "var(--bg)",

                        borderRadius: "6px",

                        border: "1px solid var(--border)",

                        fontSize: "12px",

                        lineHeight: "1.6",

                        maxHeight: "180px",

                        overflowY: "auto",

                        marginBottom: "16px",

                        color: "var(--text)",
                      }}
                    >
                      {previewDoc.contentSnippet ||
                        "Binary artifact document. Click download to access full content."}
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",

                      justifyContent: "space-between",

                      alignItems: "center",

                      gap: "10px",
                    }}
                  >
                    <button
                      type="button"
                      className="text-button"
                      style={{ color: "var(--danger-ink)" }}
                      onClick={() => setDeleteConfirmDoc(previewDoc)}
                    >
                      <Trash2 size={14} /> Delete from Database
                    </button>
                    <div style={{ display: "flex", gap: "10px" }}>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => {
                          if (
                            typeof navigator !== "undefined" &&
                            navigator.clipboard
                          ) {
                            navigator.clipboard.writeText(
                              `Document: ${previewDoc.name} | Size: ${previewDoc.size} | Source: ${previewDoc.toolSource}`,
                            )
                          }

                          notify(
                            "Document info copied to clipboard!",

                            "success",
                          )
                        }}
                      >
                        <Copy size={14} /> Copy Details
                      </button>
                      <button
                        type="button"
                        className="primary"
                        onClick={() => handleDownloadDoc(previewDoc)}
                      >
                        <Download size={14} /> Download File
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Permanent Document Delete Confirmation Modal */}
            {deleteConfirmDoc && (
              <div
                style={{
                  position: "fixed",

                  inset: 0,

                  background: "rgba(0, 0, 0, 0.75)",

                  display: "flex",

                  alignItems: "center",

                  justifyContent: "center",

                  zIndex: 10000,

                  padding: "20px",
                }}
              >
                <div
                  style={{
                    background: "var(--surface)",

                    border: "1px solid var(--border)",

                    borderRadius: "10px",

                    maxWidth: "460px",

                    width: "100%",

                    padding: "24px",

                    color: "var(--text)",

                    boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",

                      alignItems: "center",

                      gap: "12px",

                      marginBottom: "16px",
                    }}
                  >
                    <div
                      style={{
                        width: "40px",

                        height: "40px",

                        borderRadius: "8px",

                        background: "rgba(239, 68, 68, 0.15)",

                        display: "flex",

                        alignItems: "center",

                        justifyContent: "center",

                        color: "var(--danger-ink)",
                      }}
                    >
                      <Trash2 size={20} />
                    </div>
                    <div>
                      <h3
                        style={{
                          fontSize: "16px",

                          margin: 0,

                          fontWeight: 650,
                        }}
                      >
                        Permanently Delete Document?
                      </h3>
                      <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                        IndexedDB Database Deletion
                      </span>
                    </div>
                  </div>
                  <p
                    style={{
                      fontSize: "13.5px",

                      lineHeight: "1.5",

                      color: "var(--muted)",

                      marginBottom: "20px",
                    }}
                  >
                    Are you sure you want to permanently delete{" "}
                    <strong style={{ color: "var(--text)" }}>
                      {deleteConfirmDoc.name}
                    </strong>{" "}
                    from the database? This file and all its data will be
                    completely removed. This action cannot be undone.
                  </p>
                  <div
                    style={{
                      display: "flex",

                      justifyContent: "flex-end",

                      gap: "10px",
                    }}
                  >
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setDeleteConfirmDoc(null)}
                      style={{ padding: "8px 16px", fontSize: "13px" }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      style={{
                        padding: "8px 16px",

                        fontSize: "13px",

                        background: "#ef4444",

                        color: "#fff",

                        border: "none",

                        borderRadius: "6px",

                        fontWeight: 600,

                        cursor: "pointer",

                        display: "inline-flex",

                        alignItems: "center",

                        gap: "6px",
                      }}
                      onClick={() => handleDeleteDocument(deleteConfirmDoc)}
                    >
                      <Trash2 size={14} /> Permanently Delete
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Clear Entire Database Confirmation Modal */}
            {showClearConfirm && (
              <div
                style={{
                  position: "fixed",

                  inset: 0,

                  background: "rgba(0, 0, 0, 0.75)",

                  display: "flex",

                  alignItems: "center",

                  justifyContent: "center",

                  zIndex: 10000,

                  padding: "20px",
                }}
              >
                <div
                  style={{
                    background: "var(--surface)",

                    border: "1px solid var(--border)",

                    borderRadius: "10px",

                    maxWidth: "460px",

                    width: "100%",

                    padding: "24px",

                    color: "var(--text)",

                    boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",

                      alignItems: "center",

                      gap: "12px",

                      marginBottom: "16px",
                    }}
                  >
                    <div
                      style={{
                        width: "40px",

                        height: "40px",

                        borderRadius: "8px",

                        background: "rgba(239, 68, 68, 0.15)",

                        display: "flex",

                        alignItems: "center",

                        justifyContent: "center",

                        color: "var(--danger-ink)",
                      }}
                    >
                      <Trash2 size={20} />
                    </div>
                    <div>
                      <h3
                        style={{
                          fontSize: "16px",

                          margin: 0,

                          fontWeight: 650,
                        }}
                      >
                        Clear Entire Database?
                      </h3>
                      <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                        Permanently delete all files
                      </span>
                    </div>
                  </div>
                  <p
                    style={{
                      fontSize: "13.5px",

                      lineHeight: "1.5",

                      color: "var(--muted)",

                      marginBottom: "20px",
                    }}
                  >
                    This will permanently erase all{" "}
                    <strong style={{ color: "var(--text)" }}>
                      {sessionDocs.length}
                    </strong>{" "}
                    saved document{sessionDocs.length > 1 ? "s" : ""} from your
                    IndexedDB database. All binary files and previews will be
                    permanently removed. This cannot be undone.
                  </p>
                  <div
                    style={{
                      display: "flex",

                      justifyContent: "flex-end",

                      gap: "10px",
                    }}
                  >
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setShowClearConfirm(false)}
                      style={{ padding: "8px 16px", fontSize: "13px" }}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      style={{
                        padding: "8px 16px",

                        fontSize: "13px",

                        background: "#ef4444",

                        color: "#fff",

                        border: "none",

                        borderRadius: "6px",

                        fontWeight: 600,

                        cursor: "pointer",

                        display: "inline-flex",

                        alignItems: "center",

                        gap: "6px",
                      }}
                      onClick={handleClearDatabase}
                    >
                      <Trash2 size={14} /> Clear All Documents
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* --- GENERAL TOOL WORKSPACE (FILE, AI, QR) --- */

        <div className="tool-layout">
          <form
            ref={formRef}
            className="panel input-panel"
            onSubmit={submit}
            aria-busy={isProcessing}
          >
            <h2>
              {tool.id === "qr"
                ? "Configure QR Connection"
                : tool.category === "AI text tools"
                  ? "Input Content & Guidance"
                  : tool.category === "File tools"
                    ? tool.id === "passport-photo"
                      ? "Add a Passport Photo"
                      : "Add Source Documents"
                    : "Configure Workspace Tool"}
            </h2>

            {/* 1. QR Code Inputs */}
            {tool.id === "qr" ? (
              <>
                <label>
                  Content type
                  <select
                    value={kind}
                    onChange={(e) => {
                      setKind(e.target.value)

                      setValue("")

                      setExtra("")

                      setQr("")
                    }}
                  >
                    {[
                      "URL",

                      "Image / Photo Showcase",

                      "Text",

                      "WhatsApp",

                      "Wi-Fi",

                      "Email",
                    ].map((k) => (
                      <option key={k}>{k}</option>
                    ))}
                  </select>
                </label>

                {kind === "Image / Photo Showcase" ? (
                  <div style={{ marginTop: "14px" }}>
                    <ImageShowcaseDesigner
                      onPreviewChange={setShowcasePreviewData}
                      onGenerated={async ({ url, openCustomizer }) => {
                        setValue(url)

                        setRawQrPayload(url)

                        setStatus("processing")

                        setShowcaseResultTab("qr")

                        try {
                          if (typeof generateQR === "function") {
                            const qrImg = qrStudioRef.current
                              ? await qrStudioRef.current.renderValue(url)
                              : await generateQR(url)

                            setQr(qrImg)

                            setStatus("completed")

                            if (openCustomizer) {
                              setShowQRStudio(true)

                              notify(
                                "Showcase created! Customize your QR colors and design in QR Studio.",
                                "success",
                              )
                            } else {
                              notify(
                                "Image Showcase QR Code generated! Anyone who scans it will see your custom landing page.",
                                "success",
                              )
                            }
                          }
                        } catch (err: any) {
                          setError(
                            err?.message || "Failed to generate QR code.",
                          )

                          setStatus("idle")
                        }
                      }}
                    />
                  </div>
                ) : (
                  <>
                    <label>
                      {kind === "Wi-Fi"
                        ? "Network name (SSID)"
                        : kind === "WhatsApp"
                          ? "Phone number with country code"
                          : kind === "Email"
                            ? "Email address"
                            : kind === "URL"
                              ? "Website URL"
                              : "Your text"}
                      <textarea
                        required
                        maxLength={2000}
                        value={value}
                        placeholder={
                          kind === "URL"
                            ? "https://example.com"
                            : "Enter your content…"
                        }
                        onChange={(e) => setValue(e.target.value)}
                      />
                    </label>
                    {["WhatsApp", "Wi-Fi", "Email"].includes(kind) && (
                      <label>
                        {kind === "Wi-Fi"
                          ? "Wi-Fi password (WPA/WPA2)"
                          : kind === "Email"
                            ? "Subject (optional)"
                            : "Message (optional)"}
                        {kind === "Wi-Fi" ? (
                          <div style={{ position: "relative", width: "100%" }}>
                            <input
                              type={showWifiPassword ? "text" : "password"}
                              value={extra}
                              onChange={(e) => setExtra(e.target.value)}
                              autoComplete="off"
                              style={{ width: "100%", paddingRight: "40px" }}
                            />
                            <button
                              type="button"
                              aria-label={
                                showWifiPassword
                                  ? "Hide Wi-Fi password"
                                  : "Show Wi-Fi password"
                              }
                              title={
                                showWifiPassword
                                  ? "Hide password"
                                  : "Show password"
                              }
                              onClick={() =>
                                setShowWifiPassword((prev) => !prev)
                              }
                              style={{
                                position: "absolute",
                                right: "10px",
                                top: "50%",
                                transform: "translateY(-50%)",
                                background: "transparent",
                                border: "none",
                                padding: "4px",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                color: "var(--muted)",
                                cursor: "pointer",
                              }}
                            >
                              {showWifiPassword ? (
                                <EyeOff size={16} />
                              ) : (
                                <Eye size={16} />
                              )}
                            </button>
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={extra}
                            onChange={(e) => setExtra(e.target.value)}
                          />
                        )}
                      </label>
                    )}
                  </>
                )}
              </>
            ) : tool.category === "AI text tools" ? (
              /* 2. AI Text Tools Inputs */

              <>
                {/* Document Upload Bar */}
                <div
                  style={{
                    display: "flex",

                    alignItems: "center",

                    justifyContent: "space-between",

                    padding: "10px 14px",

                    background: "var(--card-bg, rgba(255, 255, 255, 0.05))",

                    borderRadius: "8px",

                    border: "1px dashed var(--border)",

                    marginBottom: "12px",
                  }}
                >
                  <label
                    style={{
                      display: "flex",

                      alignItems: "center",

                      gap: "8px",

                      cursor: "pointer",

                      fontSize: "13px",

                      fontWeight: 500,

                      color: "var(--info-ink)",

                      margin: 0,
                    }}
                  >
                    <Upload size={15} />
                    <span>
                      {extractingPdf
                        ? "Extracting text from PDF..."
                        : "Load text from file (.txt, .md, .pdf)"}
                    </span>
                    <input
                      aria-label="Text file or PDF to load"
                      type="file"
                      accept=".txt,.text,.md,.csv,.pdf,application/pdf"
                      onChange={handleDocumentUpload}
                      style={{ display: "none" }}
                    />
                  </label>
                  {loadedDocName && (
                    <div
                      style={{
                        display: "flex",

                        alignItems: "center",

                        gap: "6px",

                        fontSize: "12px",

                        padding: "3px 8px",

                        borderRadius: "12px",

                        background: "var(--badge-bg, rgba(59, 130, 246, 0.15))",
                      }}
                    >
                      <FileText size={12} />
                      <span>{loadedDocName}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setLoadedDocName("")

                          setValue("")
                        }}
                        style={{
                          background: "none",

                          border: "none",

                          cursor: "pointer",

                          padding: 0,
                        }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Tool #26: Summarize Document Options */}
                {tool.id === "summarize" && (
                  <div
                    style={{
                      display: "grid",

                      gridTemplateColumns: "1fr 1fr 1fr",

                      gap: "12px",

                      marginBottom: "12px",
                    }}
                  >
                    <label>
                      Length Mode
                      <select
                        value={summaryMode}
                        onChange={(e) => {
                          const m = e.target.value as "sentences" | "percentage"

                          setSummaryMode(m)

                          if (m === "percentage" && summaryLength <= 10) {
                            setSummaryLength(25)
                          } else if (m === "sentences" && summaryLength > 10) {
                            setSummaryLength(3)
                          }
                        }}
                      >
                        <option value="sentences">Sentence Count</option>
                        <option value="percentage">Document Percentage</option>
                      </select>
                    </label>
                    <label>
                      {summaryMode === "percentage"
                        ? "Target Percentage"
                        : "Summary Length"}
                      <select
                        value={summaryLength}
                        onChange={(e) =>
                          setSummaryLength(Number(e.target.value))
                        }
                      >
                        {summaryMode === "percentage" ? (
                          <>
                            <option value={15}>Brief (~15% of doc)</option>
                            <option value={25}>Standard (~25% of doc)</option>
                            <option value={50}>Detailed (~50% of doc)</option>
                          </>
                        ) : (
                          <>
                            <option value={3}>Short (3 key sentences)</option>
                            <option value={5}>
                              Standard (5 key sentences)
                            </option>
                            <option value={10}>
                              Comprehensive (10 key sentences)
                            </option>
                          </>
                        )}
                      </select>
                    </label>
                    <label>
                      Output Format
                      <select
                        value={summaryFormat}
                        onChange={(e) =>
                          setSummaryFormat(e.target.value as any)
                        }
                      >
                        <option value="bullet">Bullet Points</option>
                        <option value="narrative">Executive Paragraph</option>
                        <option value="executive">Full Executive Report</option>
                      </select>
                    </label>
                  </div>
                )}

                {/* Tool #27: Rewrite Content Options */}
                {tool.id === "rewrite" && (
                  <label>
                    Target Tone & Voice
                    <select
                      value={optionA || rewriteTone}
                      onChange={(e) => {
                        setOptionA(e.target.value)

                        setRewriteTone(e.target.value as RewriteTone)
                      }}
                    >
                      <option value="Professional">
                        Professional & Polished
                      </option>
                      <option value="Concise">Concise & Direct</option>
                      <option value="Casual">Casual & Conversational</option>
                      <option value="Academic">Academic & Scholarly</option>
                      <option value="Persuasive">Persuasive & Engaging</option>
                    </select>
                  </label>
                )}

                {/* Tool #28: Translate Text Options */}
                {tool.id === "translate" && (
                  <div
                    style={{
                      display: "grid",

                      gridTemplateColumns: "1fr auto 1fr",

                      gap: "8px",

                      alignItems: "end",

                      marginBottom: "12px",
                    }}
                  >
                    <label>
                      Source Language
                      <select
                        value={transSourceLang}
                        onChange={(e) =>
                          setTransSourceLang(e.target.value as any)
                        }
                      >
                        <option value="auto">Auto-Detect</option>
                        <option value="English">English</option>
                        <option value="Spanish">Spanish (Español)</option>
                        <option value="French">French (Français)</option>
                        <option value="German">German (Deutsch)</option>
                        <option value="Italian">Italian (Italiano)</option>
                        <option value="Portuguese">
                          Portuguese (Português)
                        </option>
                        <option value="Chinese">Chinese (中文)</option>
                        <option value="Japanese">Japanese (日本語)</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      title="Swap Languages"
                      onClick={() => {
                        if (transSourceLang !== "auto") {
                          const prevSrc = transSourceLang

                          const prevTgt =
                            optionA as SupportedLanguage || transTargetLang

                          setTransSourceLang(prevTgt)

                          setTransTargetLang(prevSrc)

                          setOptionA(prevSrc)
                        }
                      }}
                      style={{
                        padding: "10px",

                        borderRadius: "8px",

                        border: "1px solid var(--border)",

                        background: "var(--card-bg)",

                        cursor: "pointer",

                        marginBottom: "2px",
                      }}
                    >
                      <ArrowLeftRight size={16} />
                    </button>
                    <label>
                      Target Language
                      <select
                        value={optionA || transTargetLang}
                        onChange={(e) => {
                          setOptionA(e.target.value)

                          setTransTargetLang(
                            e.target.value as SupportedLanguage,
                          )
                        }}
                      >
                        <option value="Spanish">Spanish (Español)</option>
                        <option value="French">French (Français)</option>
                        <option value="German">German (Deutsch)</option>
                        <option value="Italian">Italian (Italiano)</option>
                        <option value="Portuguese">
                          Portuguese (Português)
                        </option>
                        <option value="Chinese">Chinese (中文)</option>
                        <option value="Japanese">Japanese (日本語)</option>
                        <option value="English">English</option>
                      </select>
                    </label>
                  </div>
                )}

                {/* Tool #29: Ask Document AI / PDF Space options */}
                {(tool.id === "ask" || tool.id === "pdf-space") && (
                  <div style={{ marginBottom: "12px" }}>
                    <label>
                      {tool.id === "pdf-space"
                        ? "Ask your PDF Space"
                        : "Question to Ask Document"}
                      <input
                        required
                        placeholder={
                          tool.id === "pdf-space"
                            ? "e.g. What are the key points across these files?"
                            : "e.g. What is the project deadline and key deliverables?"
                        }
                        value={askQuestion || extra}
                        onChange={(e) => {
                          setAskQuestion(e.target.value)

                          setExtra(e.target.value)
                        }}
                      />
                    </label>
                    {tool.id === "pdf-space" && (
                      <p style={{ fontSize: "11px", color: "var(--muted)", marginTop: "6px" }}>
                        Add text or upload files above. Answers stay on this device.
                      </p>
                    )}
                    <div
                      style={{
                        display: "flex",

                        gap: "6px",

                        flexWrap: "wrap",

                        marginTop: "6px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "11px",

                          color: "var(--muted)",

                          alignSelf: "center",
                        }}
                      >
                        Suggested:
                      </span>
                      {[
                        "What is the main summary?",

                        "What are the deadlines?",

                        "Who leads the team?",

                        "What are the key metrics?",
                      ].map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => {
                            setAskQuestion(prompt)

                            setExtra(prompt)
                          }}
                          style={{
                            fontSize: "11px",

                            padding: "3px 8px",

                            borderRadius: "12px",

                            border: "1px solid var(--border)",

                            background:
                              "var(--badge-bg, rgba(255,255,255,0.06))",

                            cursor: "pointer",
                          }}
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Tool #30: Extract Keywords Options */}
                {tool.id === "keywords" && (
                  <div
                    style={{
                      display: "grid",

                      gridTemplateColumns: "1fr 1fr",

                      gap: "12px",

                      marginBottom: "12px",
                    }}
                  >
                    <label>
                      Maximum Keywords
                      <select
                        value={keywordMax}
                        onChange={(e) => setKeywordMax(Number(e.target.value))}
                      >
                        <option value={5}>Top 5 Keywords</option>
                        <option value={10}>Top 10 Keywords (Standard)</option>
                        <option value={15}>Top 15 Keywords</option>
                        <option value={20}>Top 20 Keywords (Detailed)</option>
                      </select>
                    </label>
                    <label
                      style={{
                        display: "flex",

                        alignItems: "center",

                        gap: "8px",

                        marginTop: "24px",

                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={keywordNgrams}
                        onChange={(e) => setKeywordNgrams(e.target.checked)}
                      />
                      <span>Include 2-word collocations</span>
                    </label>
                  </div>
                )}

                {/* Tool #31: Analyze Sentiment Options */}
                {tool.id === "sentiment" && (
                  <div style={{ marginBottom: "12px" }}>
                    <label
                      style={{
                        display: "flex",

                        alignItems: "center",

                        gap: "8px",

                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={sentimentDetailed}
                        onChange={(e) => setSentimentDetailed(e.target.checked)}
                      />
                      <span>
                        Show detailed word-by-word valence ratings & context
                        breakdown
                      </span>
                    </label>
                  </div>
                )}

                {/* Tool #32: Compare Texts Options */}
                {tool.id === "compare" && (
                  <>
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginBottom: "12px",
                      }}
                    >
                      <label>
                        Diff Granularity
                        <select
                          value={compareGranularity}
                          onChange={(e) =>
                            setCompareGranularity(e.target.value as any)
                          }
                        >
                          <option value="lines">
                            Line by Line (Recommended)
                          </option>
                          <option value="words">Word by Word (Detailed)</option>
                          <option value="characters">
                            Character by Character
                          </option>
                        </select>
                      </label>
                      <label
                        style={{
                          display: "flex",

                          alignItems: "center",

                          gap: "8px",

                          marginTop: "24px",

                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={compareIgnoreWhitespace}
                          onChange={(e) =>
                            setCompareIgnoreWhitespace(e.target.checked)
                          }
                        />
                        <span>Ignore Whitespace Differences</span>
                      </label>
                    </div>
                    <label>
                      Comparison Text (Version B)
                      <textarea
                        aria-label="Ignore Whitespace Differences"
                        rows={5}
                        placeholder="Paste second version of text to compare…"
                        value={extra}
                        onChange={(e) => setExtra(e.target.value)}
                      />
                    </label>
                  </>
                )}

                {/* Tool #33: Generate Email Options */}
                {tool.id === "email" && (
                  <>
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginBottom: "8px",
                      }}
                    >
                      <label>
                        Email Purpose
                        <select
                          value={emailPurpose}
                          onChange={(e) =>
                            setEmailPurpose(e.target.value as EmailPurpose)
                          }
                        >
                          <option value="follow-up">Follow-up</option>
                          <option value="proposal">Business Proposal</option>
                          <option value="thank-you">Thank You</option>
                          <option value="inquiry">Inquiry / Question</option>
                          <option value="announcement">Announcement</option>
                          <option value="meeting-request">
                            Meeting Request
                          </option>
                          <option value="status-update">
                            Project Status Update
                          </option>
                          <option value="apology">Formal Apology</option>
                        </select>
                      </label>
                      <label>
                        Tone & Style
                        <select
                          value={emailTone}
                          onChange={(e) =>
                            setEmailTone(e.target.value as EmailTone)
                          }
                        >
                          <option value="professional">
                            Professional & Balanced
                          </option>
                          <option value="friendly">Friendly & Warm</option>
                          <option value="urgent">Urgent & Direct</option>
                          <option value="persuasive">
                            Persuasive & Engaging
                          </option>
                          <option value="concise">Concise & Bulleted</option>
                          <option value="formal">Formal & Traditional</option>
                        </select>
                      </label>
                    </div>
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginBottom: "8px",
                      }}
                    >
                      <label>
                        Recipient or Audience
                        <input
                          placeholder="e.g. Sarah Connor / Project Team"
                          value={emailRecipient || optionA}
                          onChange={(e) => {
                            setEmailRecipient(e.target.value)

                            setOptionA(e.target.value)
                          }}
                        />
                      </label>
                      <label>
                        Subject Topic
                        <input
                          placeholder="e.g. Q4 Deliverables & Next Steps"
                          value={emailSubject || extra}
                          onChange={(e) => {
                            setEmailSubject(e.target.value)

                            setExtra(e.target.value)
                          }}
                        />
                      </label>
                    </div>
                    <label style={{ marginBottom: "8px" }}>
                      Call to Action (Optional)
                      <input
                        placeholder="e.g. Please confirm your availability by Friday 5 PM"
                        value={emailCTA}
                        onChange={(e) => setEmailCTA(e.target.value)}
                      />
                    </label>
                  </>
                )}

                {tool.id === "grammar-check" && (
                  <label style={{ marginBottom: "8px" }}>
                    Review focus
                    <select
                      value={optionA || "all"}
                      onChange={(e) => setOptionA(e.target.value)}
                    >
                      <option value="all">Grammar, clarity & style</option>
                      <option value="grammar">Mechanical grammar only</option>
                      <option value="clarity">Clarity & readability only</option>
                    </select>
                  </label>
                )}

                {tool.id === "subject-lines" && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "12px",
                      marginBottom: "8px",
                    }}
                  >
                    <label>
                      Message type
                      <select
                        value={optionA || "follow-up"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="follow-up">Follow-up</option>
                        <option value="announcement">Announcement</option>
                        <option value="request">Request</option>
                        <option value="sales">Sales outreach</option>
                        <option value="newsletter">Newsletter</option>
                      </select>
                    </label>
                    <label>
                      Recipient name (optional)
                      <input
                        placeholder="e.g. Ama"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </label>
                  </div>
                )}

                {tool.id === "blog-outline" && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "12px",
                      marginBottom: "8px",
                    }}
                  >
                    <label>
                      Audience
                      <select
                        value={optionA || "general"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="general">General readers</option>
                        <option value="professionals">Working professionals</option>
                        <option value="beginners">Beginners</option>
                        <option value="executives">Executives</option>
                      </select>
                    </label>
                    <label>
                      Depth
                      <select
                        value={optionB || "standard"}
                        onChange={(e) => setOptionB(e.target.value)}
                      >
                        <option value="short">Short (~800 words)</option>
                        <option value="standard">Standard (~1,400 words)</option>
                        <option value="comprehensive">
                          Comprehensive (~2,200 words)
                        </option>
                      </select>
                    </label>
                  </div>
                )}

                <label>
                  {tool.id === "compare"
                    ? "Base Text (Version A)"
                    : tool.id === "email"
                      ? "Key points or notes to include"
                      : tool.id === "grammar-check"
                        ? "Draft to check"
                        : tool.id === "tone-checker"
                          ? "Message to check the tone of"
                          : tool.id === "subject-lines"
                            ? "Email context or summary"
                            : tool.id === "blog-outline"
                              ? "Blog topic or working title"
                              : "Source Text or Document Content"}
                  <textarea
                    required
                    rows={8}
                    maxLength={50000}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder={
                      tool.id === "email"
                        ? "Enter notes or bullet points to synthesize into an email…"
                        : tool.id === "grammar-check"
                          ? "Paste a paragraph, article, or email you want checked…"
                          : tool.id === "tone-checker"
                            ? "Paste the message you are about to send…"
                            : tool.id === "subject-lines"
                              ? "Summarize the email in a sentence or two…"
                              : tool.id === "blog-outline"
                                ? "e.g. remote onboarding for small teams"
                                : "Enter or paste text, or load a document from file above…"
                    }
                  />
                </label>
              </>
            ) : tool.id === "text-pdf" ? (
              /* 3. Text to PDF */

              <>
                <label>
                  Document title
                  <input
                    maxLength={100}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Untitled document"
                  />
                </label>
                <label>
                  Your text
                  <textarea
                    required
                    rows={10}
                    maxLength={50000}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder="A blank page. Endless possibilities."
                  />
                </label>
              </>
            ) : tool.id === "markdown-pdf" ? (
              /* 3b. HTML / Markdown to PDF */
              <>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                  }}
                >
                  <label>
                    Input Format
                    <select
                      value={optionA || "markdown"}
                      onChange={(e) => setOptionA(e.target.value)}
                    >
                      <option value="markdown">Markdown (.md)</option>
                      <option value="html">HTML (.html)</option>
                    </select>
                  </label>
                  <label>
                    Page Size
                    <select
                      value={optionB || "a4"}
                      onChange={(e) => setOptionB(e.target.value)}
                    >
                      <option value="a4">A4 (210 × 297 mm)</option>
                      <option value="letter">US Letter (8.5 × 11 in)</option>
                    </select>
                  </label>
                </div>
                <label style={{ marginTop: "10px" }}>
                  Document Title (optional)
                  <input
                    maxLength={120}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Project Specification"
                  />
                </label>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    marginTop: "10px",
                    marginBottom: "4px",
                  }}
                >
                  <span style={{ fontSize: "13px", fontWeight: 600 }}>
                    {optionA === "html" ? "HTML Source" : "Markdown Content"}
                  </span>
                  <label
                    className="text-button"
                    style={{
                      fontSize: "12px",
                      cursor: "pointer",
                      padding: "4px 10px",
                      border: "1px solid var(--border)",
                      borderRadius: "6px",
                    }}
                  >
                    Upload .md / .html
                    <input
                      type="file"
                      accept=".md,.markdown,.html,.htm,.txt"
                      style={{ display: "none" }}
                      onChange={async (e) => {
                        const f = e.target.files?.[0]
                        if (!f) return
                        const txt = await f.text()
                        setValue(txt)
                        if (/\.html?$/i.test(f.name)) setOptionA("html")
                        else if (/\.md|\.markdown/i.test(f.name)) setOptionA("markdown")
                        if (!title) setTitle(f.name.replace(/\.[^/.]+$/, ""))
                        notify(`Loaded ${f.name}`, "success")
                        e.target.value = ""
                      }}
                    />
                  </label>
                </div>
                <textarea
                  required
                  rows={11}
                  maxLength={100000}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={
                    optionA === "html"
                      ? "<h1>Quarterly Report</h1>\n<p>Executive summary...</p>"
                      : "# Quarterly Report\n\n## Highlights\n- Revenue grew **24%** YoY\n- Zero downtime"
                  }
                  style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "12.5px" }}
                />
              </>
            ) : tool.id === "qr-vcard" ? (
              /* 3c. vCard Business Card QR */
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <label>
                  Full Name *
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Jordan Taylor"
                    autoComplete="off"
                  />
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <label>
                    Company / Organization
                    <input
                      value={optionA}
                      onChange={(e) => setOptionA(e.target.value)}
                      placeholder="e.g. Acme Studio"
                    />
                  </label>
                  <label>
                    Job Title
                    <input
                      value={optionB}
                      onChange={(e) => setOptionB(e.target.value)}
                      placeholder="e.g. Product Lead"
                    />
                  </label>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <label>
                    Phone Number
                    <input
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      placeholder="+1 555 234 5678"
                    />
                  </label>
                  <label>
                    Email Address
                    <input
                      type="email"
                      value={extra}
                      onChange={(e) => setExtra(e.target.value)}
                      placeholder="jordan@acme.co"
                    />
                  </label>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <label>
                    Website
                    <input
                      value={vcardWebsite}
                      onChange={(e) => setVcardWebsite(e.target.value)}
                      placeholder="https://acme.co"
                    />
                  </label>
                  <label>
                    Address
                    <input
                      value={vcardAddress}
                      onChange={(e) => setVcardAddress(e.target.value)}
                      placeholder="City, Country"
                    />
                  </label>
                </div>
              </div>
            ) : tool.id === "qr-event" ? (
              /* 3d. Event & Calendar (ICS) QR */
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <label>
                  Event Title *
                  <input
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Annual Product Launch"
                  />
                </label>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                  <label>
                    Start Date &amp; Time *
                    <input
                      required
                      type="datetime-local"
                      value={optionA}
                      onChange={(e) => setOptionA(e.target.value)}
                    />
                  </label>
                  <label>
                    End Date &amp; Time (optional)
                    <input
                      type="datetime-local"
                      value={optionB}
                      onChange={(e) => setOptionB(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Location / Meeting Link
                  <input
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    placeholder="e.g. Hall B or https://meet.example.com"
                  />
                </label>
                <label>
                  Notes / Description
                  <textarea
                    rows={3}
                    value={extra}
                    onChange={(e) => setExtra(e.target.value)}
                    placeholder="Agenda, dress code, or check-in instructions..."
                  />
                </label>
              </div>
            ) : tool.id === "qr-batch" ? (
              /* 3e. Batch QR Generator */
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <span style={{ fontSize: "13px", fontWeight: 600 }}>
                    URLs or CSV Rows ({parseBatchQRInput(value).length} items)
                  </span>
                  <label
                    className="text-button"
                    style={{
                      fontSize: "12px",
                      cursor: "pointer",
                      padding: "4px 10px",
                      border: "1px solid var(--border)",
                      borderRadius: "6px",
                    }}
                  >
                    Upload .csv / .txt
                    <input
                      type="file"
                      accept=".csv,.txt,text/csv,text/plain"
                      style={{ display: "none" }}
                      onChange={async (e) => {
                        const f = e.target.files?.[0]
                        if (!f) return
                        setValue(await f.text())
                        notify(`Loaded ${f.name}`, "success")
                        e.target.value = ""
                      }}
                    />
                  </label>
                </div>
                <textarea
                  required
                  rows={9}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={"One per line, or Label,Payload CSV:\nTable-1,https://example.com/menu/1\nTable-2,https://example.com/menu/2"}
                  style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: "12.5px" }}
                />
                <small style={{ color: "var(--muted)", fontSize: "11.5px" }}>
                  Generates up to 200 PNG QR codes packaged with a manifest.csv inside a ZIP archive.
                </small>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "end",
                    gap: "12px",
                    padding: "10px 12px",
                    border: "1px solid var(--border)",
                    borderRadius: "8px",
                    background: "var(--surface-hover)",
                  }}
                >
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "11.5px", fontWeight: 600 }}>
                    Dot colour
                    <input
                      type="color"
                      value={batchQrDark}
                      onChange={(e) => setBatchQrDark(e.target.value)}
                      style={{ width: 44, height: 30, padding: 2, border: "1px solid var(--border)", borderRadius: 6, background: "transparent" }}
                    />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "11.5px", fontWeight: 600 }}>
                    Background
                    <input
                      type="color"
                      value={batchQrLight}
                      onChange={(e) => setBatchQrLight(e.target.value)}
                      style={{ width: 44, height: 30, padding: 2, border: "1px solid var(--border)", borderRadius: 6, background: "transparent" }}
                    />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: "11.5px", fontWeight: 600 }}>
                    Error correction
                    <select
                      value={batchQrEcl}
                      onChange={(e) => setBatchQrEcl(e.target.value as "L" | "M" | "Q" | "H")}
                      style={{ height: 30 }}
                    >
                      <option value="L">L · smallest</option>
                      <option value="M">M · standard</option>
                      <option value="Q">Q · sturdy</option>
                      <option value="H">H · best</option>
                    </select>
                  </label>
                  <small style={{ color: "var(--muted)", fontSize: "11.5px", maxWidth: 260 }}>
                    Applies to every code in the ZIP. Use high contrast so phones can scan easily.
                  </small>
                </div>
              </div>
            ) : (
              /* 4. File Tools Dropzone & Options */

              <>
                <label
                  className={[
                    "dropzone",

                    isDropzoneDragging ? "is-dragging" : "",

                    dropSuccessState ? "is-success" : "",
                  ]

                    .filter(Boolean)

                    .join(" ")}
                  onDragOver={(e) => {
                    if (isProcessing) return
                    e.preventDefault()

                    e.stopPropagation()

                    setIsDropzoneDragging(true)
                  }}
                  onDragEnter={(e) => {
                    if (isProcessing) return
                    e.preventDefault()

                    e.stopPropagation()

                    setIsDropzoneDragging(true)
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault()

                    e.stopPropagation()

                    if (e.currentTarget.contains(e.relatedTarget as Node))
                      return

                    setIsDropzoneDragging(false)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()

                    e.stopPropagation()

                    setIsDropzoneDragging(false)

                    addFiles(e.dataTransfer.files)
                  }}
                >
                  {dropSuccessState ? (
                    <div className="dropzone-feedback-wrapper dropzone-success-enter">
                      <svg
                        className="result-done-mark"
                        viewBox="0 0 44 44"
                        role="img"
                        aria-label="Files added"
                      >
                        <circle cx="22" cy="22" r="20" />
                        <path d="M13 22.5l6 6 12-13" />
                      </svg>
                      <strong className="dropzone-feedback-title">
                        {dropSuccessState.count === 1
                          ? `"${dropSuccessState.names[0]}" added`
                          : `${dropSuccessState.count} files added`}
                      </strong>
                      <span className="dropzone-feedback-subtitle">
                        Drop more, or adjust the settings below
                      </span>
                    </div>
                  ) : isDropzoneDragging ? (
                    <div className="dropzone-feedback-wrapper dropzone-dragging-enter">
                      <div className="dropzone-drag-icon-badge">
                        <Upload size={36} className="dropzone-drag-bounce" />
                      </div>
                      <strong className="dropzone-feedback-title">
                        Release to drop your files here
                      </strong>
                      <span className="dropzone-feedback-subtitle">
                        {tool.id === "word-to-pdf"
                          ? "Uploaded for font-accurate conversion · local fallback available"
                          : currentUser && CLOUD_ROUTED_TOOLS.has(tool.id)
                            ? "Runs in your browser first · a cloud engine may take over the heavy work"
                            : "Processing happens privately in your browser"}
                      </span>
                    </div>
                  ) : (
                    <>
                      <Upload size={30} />
                      <strong>Drop your files here</strong>
                      <span>or click to browse files</span>
                      <small>
                        {tool.id === "image-to-excel"
                          ? "Up to 25 MB · Local OCR first · Cloud help only with consent"
                          : tool.id === "passport-photo"
                            ? "JPG, PNG, WebP, or AVIF · Up to 25 MB · Processed locally"
                            : tool.id === "word-to-pdf"
                              ? "Up to 25 MB each · Uploaded for original fonts and layout · local fallback available"
                              : currentUser && CLOUD_ROUTED_TOOLS.has(tool.id)
                                ? "Up to 25 MB each · In-browser, or by a cloud engine when your session is signed in"
                                : "Up to 25 MB each · Private in-browser processing"}
                      </small>
                    </>
                  )}
                  <input
                    type="file"
                    multiple={
                      tool.id === "merge-pdf" ||
                      tool.id === "merge-word" ||
                      tool.id === "jpg-to-pdf" ||
                      tool.id === "merge-compress" ||
                      (tool.id === "zip" && zipMode === "create")
                    }
                    accept={getAcceptedFileTypes()}
                    disabled={isProcessing}
                    onChange={(e) => {
                      addFiles(e.target.files)

                      e.target.value = ""
                    }}
                  />
                </label>

                {files.length > 0 && (
                  <div className="file-list">
                    {files.map((file, i) => {
                      const isSource = fileDragSourceIndex === i
                      const isOver = fileDragOverIndex === i
                      return (
                        <div
                          className={`file-row file-row-animated ${
                            isSource ? "opacity-40" : ""
                          } ${
                            isOver
                              ? "border-teal-500 shadow-md ring-2 ring-teal-500/20"
                              : ""
                          }`}
                          key={`${file.name}-${file.size}-${file.lastModified || i}`}
                          draggable={!isProcessing && files.length > 1}
                          onDragStart={(e) => {
                            if (isProcessing) return
                            e.dataTransfer.effectAllowed = "move"
                            e.dataTransfer.setData("text/plain", `${i}`)
                            fileDragIndexRef.current = i
                            setTimeout(() => {
                              setFileDragSourceIndex(i)
                            }, 0)
                          }}
                          onDragOver={(e) => {
                            if (isProcessing) return
                            e.preventDefault()
                            e.dataTransfer.dropEffect = "move"
                            if (fileDragOverIndex !== i) {
                              setFileDragOverIndex(i)
                            }
                          }}
                          onDragEnter={(e) => {
                            e.preventDefault()
                            if (fileDragOverIndex !== i) {
                              setFileDragOverIndex(i)
                            }
                          }}
                          onDragLeave={(e) => {
                            if (
                              e.currentTarget &&
                              e.currentTarget.contains(e.relatedTarget as Node)
                            )
                              return
                            if (fileDragOverIndex === i) {
                              setFileDragOverIndex(null)
                            }
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            if (isProcessing) return
                            let source = fileDragIndexRef.current
                            if (source === null) {
                              const text = e.dataTransfer.getData("text/plain")
                              if (text) {
                                const parsed = parseInt(text, 10)
                                if (!isNaN(parsed)) source = parsed
                              }
                            }
                            if (source !== null && source !== i) {
                              setFiles((prev) => {
                                const copy = [...prev]
                                const [moved] = copy.splice(source!, 1)
                                copy.splice(i, 0, moved)
                                return copy
                              })
                            }
                            fileDragIndexRef.current = null
                            setFileDragSourceIndex(null)
                            setFileDragOverIndex(null)
                          }}
                          onDragEnd={() => {
                            fileDragIndexRef.current = null
                            setFileDragSourceIndex(null)
                            setFileDragOverIndex(null)
                          }}
                          style={{
                            cursor: !isProcessing && files.length > 1 ? "grab" : "default",
                          }}
                        >
                          {files.length > 1 && (
                            <span
                              title="Grab and move to reorder file"
                              style={{
                                color: "var(--muted)",

                                display: "inline-flex",

                                alignItems: "center",

                                cursor: "grab",
                              }}
                            >
                              <GripVertical
                                size={15}
                                style={{ pointerEvents: "none" }}
                              />
                            </span>
                          )}
                          <FileText size={18} />
                          <span>
                            {file.name}
                            <small>{(file.size / 1024).toFixed(1)} KB</small>
                          </span>
                          <button
                            type="button"
                            aria-label={`Preview ${file.name}`}
                            title={`Preview ${file.name}`}
                            disabled={isProcessing}
                            onClick={() => setShowPreviewModal(true)}
                          >
                            <Eye size={15} />
                          </button>
                          {files.length > 1 && (
                            <>
                              <button
                                aria-label={`Move ${file.name} up`}
                                type="button"
                                disabled={i === 0 || isProcessing}
                                onClick={() =>
                                  setFiles((f) => {
                                    const copy = [...f]
                                    ;[copy[i - 1], copy[i]] = [
                                      copy[i],

                                      copy[i - 1],
                                    ]

                                    return copy
                                  })
                                }
                              >
                                <ArrowUp size={15} />
                              </button>
                              <button
                                aria-label={`Move ${file.name} down`}
                                type="button"
                                disabled={i === files.length - 1 || isProcessing}
                                onClick={() =>
                                  setFiles((f) => {
                                    const copy = [...f]
                                    ;[copy[i + 1], copy[i]] = [
                                      copy[i],

                                      copy[i + 1],
                                    ]

                                    return copy
                                  })
                                }
                              >
                                <ArrowDown size={15} />
                              </button>
                            </>
                          )}
                          <button
                            aria-label={`Remove ${file.name}`}
                            type="button"
                            disabled={isProcessing}
                            onClick={() => {
                              setFiles((f) => f.filter((_, n) => n !== i))

                              setImageTableRun(null)

                              setImageTableCloudError("")

                              setResultState(undefined)

                              setStatus("idle")

                              notify("File removed.")
                            }}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Preview & Arrange button for merge/arrange tools */}
                {(tool.id === "merge-pdf" ||
                  tool.id === "merge-word" ||
                  tool.id === "jpg-to-pdf" ||
                  tool.id === "merge-compress") &&
                  files.length >= 1 && (
                    <button
                      type="button"
                      className="dpm-trigger-btn"
                      disabled={isProcessing}
                      onClick={() => setShowPreviewModal(true)}
                    >
                      <Layers size={15} />
                      Preview &amp; Arrange Order
                      <span className="dpm-trigger-btn__badge">
                        {files.length} file{files.length !== 1 ? "s" : ""}
                      </span>
                    </button>
                  )}

                {tool.id === "image-convert" && (
                  <>
                    <label style={{ marginTop: "12px" }}>
                      Convert to
                      <select
                        value={optionA || "auto"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="auto">
                          Opposite format (recommended)
                        </option>
                        <option value="jpg">JPG — photos, smaller files</option>
                        <option value="png">PNG — sharp edges, transparency</option>
                      </select>
                      <small
                        style={{
                          color: "var(--muted)",
                          display: "block",
                          marginTop: "4px",
                          fontSize: "12px",
                        }}
                      >
                        Transparent areas turn white when you pick JPG.
                      </small>
                    </label>

                    <label style={{ marginTop: "12px" }}>
                      JPG quality
                      <select
                        value={optionB || "high"}
                        onChange={(e) => setOptionB(e.target.value)}
                      >
                        <option value="high">High (92%)</option>
                        <option value="balanced">Balanced (85%)</option>
                        <option value="compact">Compact (70%)</option>
                      </select>
                      <small
                        style={{
                          color: "var(--muted)",
                          display: "block",
                          marginTop: "4px",
                          fontSize: "12px",
                        }}
                      >
                        Applies when the output is JPG. PNG output keeps every
                        pixel.
                      </small>
                    </label>
                  </>
                )}

                {tool.id === "merge-word" && (
                  <label style={{ marginTop: "12px" }}>
                    Document Separation
                    <select
                      value={optionA || "page-break"}
                      onChange={(e) => setOptionA(e.target.value)}
                    >
                      <option value="page-break">Insert Page Break between documents (Recommended)</option>
                      <option value="continuous">Continuous (Flow directly into next document)</option>
                    </select>
                    <small
                      style={{
                        color: "var(--muted)",
                        display: "block",
                        marginTop: "4px",
                        fontSize: "11px",
                      }}
                    >
                      Choose whether each merged document starts on a fresh page or continues directly.
                    </small>
                  </label>
                )}

                {tool.id === "rotate-pdf" && (
                  <label style={{ marginTop: "12px" }}>
                    Rotation Angle
                    <select
                      value={optionA || "90"}
                      onChange={(e) => setOptionA(e.target.value)}
                    >
                      <option value="90">90° Clockwise</option>
                      <option value="180">180° Flip (Upside Down)</option>
                      <option value="270">
                        270° Counter-Clockwise (90° CCW)
                      </option>
                    </select>
                  </label>
                )}

                {/* Preview & Arrange button for rotate tool */}
                {tool.id === "rotate-pdf" && files.length >= 1 && (
                  <button
                    type="button"
                    className="dpm-trigger-btn"
                    onClick={() => setShowPreviewModal(true)}
                    style={{ marginTop: "8px" }}
                  >
                    <RotateCw size={15} />
                    Preview Page Rotations
                    <span className="dpm-trigger-btn__badge">
                      {files.length} file{files.length !== 1 ? "s" : ""}
                    </span>
                  </button>
                )}

                {tool.id === "split-pdf" && (
                  <label style={{ marginTop: "12px" }}>
                    Page Range to Extract
                    <input
                      value={extra}
                      onChange={(e) => setExtra(e.target.value)}
                      placeholder="e.g. 1-3, 5 or 2 (or leave empty for all)"
                    />
                    <small
                      style={{
                        color: "var(--muted)",

                        display: "block",

                        marginTop: "4px",

                        fontSize: "11px",
                      }}
                    >
                      Enter comma-separated page numbers or ranges (e.g. "1-3,
                      5"). Leave empty to extract all pages.
                    </small>
                  </label>
                )}

                {/* Visual split points button for split-pdf */}
                {(tool.id === "split-pdf" || tool.id === "split-compress") &&
                  files.length >= 1 && (
                    <button
                      type="button"
                      className="dpm-trigger-btn"
                      disabled={isProcessing}
                      onClick={() => setShowPreviewModal(true)}
                    >
                      <Scissors size={15} />
                      Set Split Points Visually
                      <span className="dpm-trigger-btn__badge">
                        {files.length} file{files.length !== 1 ? "s" : ""}
                      </span>
                    </button>
                  )}

                {tool.id === "compress" && (
                  <label style={{ marginTop: "12px" }}>
                    Compression Preset
                    <select
                      value={optionA || "standard"}
                      onChange={(e) => setOptionA(e.target.value)}
                    >
                      <option value="standard">
                        Standard Compression (Balanced Stream Optimization)
                      </option>
                      <option value="high">
                        High Compression (Maximum Stream + Metadata Strip)
                      </option>
                      <option value="extreme">
                        Extreme Compression (Maximum Downsampling & Metadata
                        Strip)
                      </option>
                    </select>
                  </label>
                )}

                {tool.id === "edit-pdf" && (
                  <>
                    <label style={{ marginTop: "12px" }}>
                      Annotation Text
                      <input
                        value={extra}
                        onChange={(e) => setExtra(e.target.value)}
                        placeholder="Enter annotation text to stamp on page"
                      />
                    </label>
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginTop: "12px",
                      }}
                    >
                      <label>
                        Annotation Style
                        <select
                          value={optionA || "note"}
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          <option value="note">
                            Sticky Note (Pale Yellow)
                          </option>
                          <option value="highlight">
                            Highlight Banner (Translucent)
                          </option>
                          <option value="callout">
                            Callout Box (Indigo Border)
                          </option>
                        </select>
                      </label>
                      <label>
                        Target Page Number
                        <input
                          type="number"
                          min={1}
                          value={optionB || "1"}
                          onChange={(e) => setOptionB(e.target.value)}
                          placeholder="1"
                        />
                      </label>
                    </div>
                  </>
                )}

                {tool.id === "watermark" && (
                  <>
                    <label style={{ marginTop: "12px" }}>
                      Watermark Text
                      <input
                        value={extra}
                        onChange={(e) => setExtra(e.target.value)}
                        placeholder="e.g. CONFIDENTIAL or DRAFT"
                      />
                    </label>
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginTop: "12px",
                      }}
                    >
                      <label>
                        Watermark Opacity
                        <select
                          value={optionA || "0.35"}
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          <option value="0.2">20% Subtle</option>
                          <option value="0.35">35% Standard</option>
                          <option value="0.5">50% Medium</option>
                          <option value="0.75">75% High Contrast</option>
                        </select>
                      </label>
                      <label>
                        Rotation Angle
                        <select
                          value={optionB || "45"}
                          onChange={(e) => setOptionB(e.target.value)}
                        >
                          <option value="45">45° Diagonal</option>
                          <option value="0">0° Horizontal</option>
                          <option value="90">90° Vertical</option>
                        </select>
                      </label>
                    </div>
                  </>
                )}

                {tool.id === "sign-pdf" && (
                  <div style={{ marginTop: "14px" }}>
                    <label style={{ marginBottom: "6px", display: "block" }}>
                      Draw Signature Canvas Pad
                    </label>
                    <div
                      style={{
                        border: "1px solid var(--border)",

                        borderRadius: "8px",

                        background: "#ffffff",

                        padding: "8px",

                        color: "#334155",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",

                          justifyContent: "space-between",

                          alignItems: "center",

                          flexWrap: "wrap",

                          gap: "8px",

                          marginBottom: "6px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",

                            gap: "6px",

                            alignItems: "center",

                            flexWrap: "wrap",
                          }}
                        >
                          <span style={{ fontSize: "11px", color: "#475569" }}>
                            Ink:
                          </span>
                          {SIGNATURE_INK_COLORS.map(({ hex, label }) => (
                            <button
                              key={hex}
                              type="button"
                              title={`${label} (${hex})`}
                              aria-label={`Ink color ${hex}`}
                              aria-pressed={sigInkColor.toLowerCase() === hex.toLowerCase()}
                              style={{
                                width: "20px",

                                height: "20px",

                                padding: 0,

                                borderRadius: "50%",

                                background: hex,

                                border:
                                  sigInkColor.toLowerCase() === hex.toLowerCase()
                                    ? "2px solid #ffffff"
                                    : "2px solid transparent",

                                outline:
                                  sigInkColor.toLowerCase() === hex.toLowerCase()
                                    ? "2px solid var(--accent)"
                                    : "none",

                                cursor: "pointer",

                                flexShrink: 0,
                              }}
                              onClick={() => handleSelectSigInkColor(hex)}
                            />
                          ))}
                          <label
                            title="Custom ink color"
                            aria-label="Custom ink color"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              fontSize: "11px",
                              color: "#475569",
                              cursor: "pointer",
                              marginLeft: "2px",
                            }}
                          >
                            <input
                              type="color"
                              value={sigInkColor}
                              aria-label="Pick custom ink color"
                              onChange={(e) => handleSelectSigInkColor(e.target.value)}
                              style={{
                                width: "22px",
                                height: "22px",
                                padding: 0,
                                border: "1px solid #cbd5e1",
                                borderRadius: "50%",
                                background: "transparent",
                                cursor: "pointer",
                              }}
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          className="text-button"
                          style={{
                            fontSize: "11px",
                            padding: "2px 8px",
                            color: "#475569",
                          }}
                          onClick={() => {
                            const canvas = sigCanvasRef.current

                            if (canvas) {
                              const ctx = canvas.getContext("2d")

                              ctx?.clearRect(0, 0, canvas.width, canvas.height)
                            }

                            setSigHasDrawn(false)

                            notify("Signature canvas cleared.")
                          }}
                        >
                          Clear Signature
                        </button>
                      </div>
                      <canvas
                        ref={sigCanvasRef}
                        width={360}
                        height={120}
                        style={{
                          width: "100%",

                          height: "120px",

                          background: "#f8fafc",

                          borderRadius: "6px",

                          border: "1px dashed var(--border)",

                          cursor: "crosshair",

                          touchAction: "none",
                        }}
                        onPointerDown={(e) => {
                          isSigDrawingRef.current = true

                          try {
                            e.currentTarget.setPointerCapture?.(e.pointerId)
                          } catch {}

                          const canvas = sigCanvasRef.current

                          if (!canvas) return

                          const ctx = canvas.getContext("2d")

                          if (!ctx) return

                          ctx.lineCap = "round"

                          ctx.lineJoin = "round"

                          ctx.strokeStyle = sigInkColor

                          ctx.fillStyle = sigInkColor

                          const rect = canvas.getBoundingClientRect()

                          const scaleX = rect.width ? canvas.width / rect.width : 1

                          const scaleY = rect.height ? canvas.height / rect.height : 1

                          const x = (e.clientX - rect.left) * scaleX

                          const y = (e.clientY - rect.top) * scaleY

                          ctx.beginPath()

                          ctx.arc(x, y, 1.25 * scaleX, 0, Math.PI * 2)

                          ctx.fill()

                          ctx.beginPath()

                          ctx.moveTo(x, y)

                          if (!sigHasDrawn) setSigHasDrawn(true)
                        }}
                        onPointerMove={(e) => {
                          if (!isSigDrawingRef.current) return

                          const canvas = sigCanvasRef.current

                          if (!canvas) return

                          const ctx = canvas.getContext("2d")

                          if (!ctx) return

                          ctx.lineCap = "round"

                          ctx.lineJoin = "round"

                          const rect = canvas.getBoundingClientRect()

                          const scaleX = rect.width ? canvas.width / rect.width : 1

                          const scaleY = rect.height ? canvas.height / rect.height : 1

                          ctx.strokeStyle = sigInkColor

                          ctx.lineWidth = 2.5 * scaleX

                          ctx.lineTo(
                            (e.clientX - rect.left) * scaleX,

                            (e.clientY - rect.top) * scaleY,
                          )

                          ctx.stroke()

                          if (!sigHasDrawn) setSigHasDrawn(true)
                        }}
                        onPointerUp={() => {
                          isSigDrawingRef.current = false
                        }}
                        onPointerCancel={() => {
                          isSigDrawingRef.current = false
                        }}
                        onPointerLeave={() => {
                          isSigDrawingRef.current = false
                        }}
                      />
                    </div>

                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginTop: "12px",
                      }}
                    >
                      <label>
                        Signer Name (Badge / Typed)
                        <input
                          value={extra}
                          onChange={(e) => setExtra(e.target.value)}
                          placeholder="e.g. Jamie Davis"
                        />
                      </label>
                      <label>
                        Signature Page
                        <input
                          type="number"
                          min={1}
                          value={optionA}
                          onChange={(e) => setOptionA(e.target.value)}
                          placeholder="Last page"
                        />
                      </label>
                      <label>
                        Signature Position
                        <select
                          value={optionB || "bottom-right"}
                          onChange={(e) => setOptionB(e.target.value)}
                        >
                          <option value="bottom-right">Bottom right</option>
                          <option value="bottom-left">Bottom left</option>
                          <option value="top-right">Top right</option>
                        </select>
                      </label>
                    </div>
                  </div>
                )}

                {tool.id === "password" && (
                  <>
                    <label style={{ marginTop: "12px" }}>
                      Security Action
                      <select
                        value={optionA || "lock"}
                        onChange={(e) => {
                          setOptionA(e.target.value)

                          setExtra("")

                          setOptionB("")
                        }}
                      >
                        <option value="lock">Lock &amp; Encrypt PDF</option>
                        <option value="unlock">
                          Unlock a Masterfile Pro File
                        </option>
                      </select>
                    </label>
                    {optionA === "unlock" && (
                      <div
                        role="note"
                        style={{
                          display: "flex",
                          gap: 8,
                          alignItems: "flex-start",
                          marginTop: 12,
                          padding: "10px 12px",
                          borderRadius: 8,
                          border: "1px solid var(--border)",
                          background: "var(--subtle)",
                          color: "var(--muted)",
                          fontSize: 11.5,
                          lineHeight: 1.6,
                        }}
                      >
                        <TriangleAlert
                          size={15}
                          style={{
                            color: "var(--warn-ink)",
                            flexShrink: 0,
                            marginTop: 1,
                          }}
                        />
                        <span>
                          Unlocking only works on files that Masterfile Pro
                          encrypted. PDFs locked by other apps or with their own
                          password can't be opened here, and a forgotten
                          password cannot be recovered.
                        </span>
                      </div>
                    )}
                    {optionA === "unlock" ? (
                      <label style={{ marginTop: "12px" }}>
                        Document Password
                        <div style={{ position: "relative", width: "100%" }}>
                          <input
                            aria-label="Password to unlock"
                            type={showDocPassword ? "text" : "password"}
                            value={extra}
                            onChange={(e) => setExtra(e.target.value)}
                            placeholder="Enter password to unlock"
                            autoComplete="off"
                            style={{ width: "100%", paddingRight: "40px" }}
                          />
                          <button
                            type="button"
                            aria-label={
                              showDocPassword
                                ? "Hide password"
                                : "Show password"
                            }
                            title={
                              showDocPassword
                                ? "Hide password"
                                : "Show password"
                            }
                            onClick={() => setShowDocPassword((prev) => !prev)}
                            style={{
                              position: "absolute",
                              right: "10px",
                              top: "50%",
                              transform: "translateY(-50%)",
                              background: "transparent",
                              border: "none",
                              padding: "4px",
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              color: "var(--muted)",
                              cursor: "pointer",
                            }}
                          >
                            {showDocPassword ? (
                              <EyeOff size={16} />
                            ) : (
                              <Eye size={16} />
                            )}
                          </button>
                        </div>
                      </label>
                    ) : (
                      <div
                        style={{
                          display: "grid",

                          gridTemplateColumns: "1fr 1fr",

                          gap: "12px",

                          marginTop: "12px",
                        }}
                      >
                        <label>
                          Protection Password
                          <div style={{ position: "relative", width: "100%" }}>
                            <input
                              type={showDocPassword ? "text" : "password"}
                              value={extra}
                              onChange={(e) => setExtra(e.target.value)}
                              placeholder="Min 4 characters"
                              autoComplete="off"
                              style={{ width: "100%", paddingRight: "40px" }}
                            />
                            <button
                              type="button"
                              aria-label={
                                showDocPassword
                                  ? "Hide protection password"
                                  : "Show protection password"
                              }
                              title={
                                showDocPassword
                                  ? "Hide password"
                                  : "Show password"
                              }
                              onClick={() =>
                                setShowDocPassword((prev) => !prev)
                              }
                              style={{
                                position: "absolute",
                                right: "10px",
                                top: "50%",
                                transform: "translateY(-50%)",
                                background: "transparent",
                                border: "none",
                                padding: "4px",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                color: "var(--muted)",
                                cursor: "pointer",
                              }}
                            >
                              {showDocPassword ? (
                                <EyeOff size={16} />
                              ) : (
                                <Eye size={16} />
                              )}
                            </button>
                          </div>
                        </label>
                        <label>
                          Confirm Password
                          <div style={{ position: "relative", width: "100%" }}>
                            <input
                              aria-label="Repeat password"
                              type={showDocPassword ? "text" : "password"}
                              value={optionB}
                              onChange={(e) => setOptionB(e.target.value)}
                              placeholder="Repeat password"
                              autoComplete="off"
                              style={{ width: "100%", paddingRight: "40px" }}
                            />
                            <button
                              type="button"
                              aria-label={
                                showDocPassword
                                  ? "Hide repeat password"
                                  : "Show repeat password"
                              }
                              title={
                                showDocPassword
                                  ? "Hide password"
                                  : "Show password"
                              }
                              onClick={() =>
                                setShowDocPassword((prev) => !prev)
                              }
                              style={{
                                position: "absolute",
                                right: "10px",
                                top: "50%",
                                transform: "translateY(-50%)",
                                background: "transparent",
                                border: "none",
                                padding: "4px",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                color: "var(--muted)",
                                cursor: "pointer",
                              }}
                            >
                              {showDocPassword ? (
                                <EyeOff size={16} />
                              ) : (
                                <Eye size={16} />
                              )}
                            </button>
                          </div>
                        </label>
                      </div>
                    )}
                    <p className="processing-location-note">
                      Your PDF is encrypted into a locked .mfpro file that only
                      Masterfile Pro can reopen. Keep the password safe: it
                      cannot be recovered or reset.
                    </p>
                  </>
                )}

                {tool.id === "organize-pdf" && files.length > 0 && (
                  <div style={{ marginTop: "14px" }}>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: "8px",
                      }}
                    >
                      <strong style={{ fontSize: "13px" }}>
                        Page Sequence ({orgPages.length} page{orgPages.length === 1 ? "" : "s"})
                      </strong>
                      <small style={{ color: "var(--muted)", fontSize: "11px" }}>
                        Order: {orgPages.join(", ")}
                      </small>
                    </div>
                    {orgLoading ? (
                      <p style={{ fontSize: "12px", color: "var(--muted)" }}>
                        Rendering page thumbnails…
                      </p>
                    ) : (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))",
                          gap: "8px",
                          maxHeight: "320px",
                          overflowY: "auto",
                          padding: "4px",
                        }}
                      >
                        {orgPages.map((pNum, idx) => (
                          <div
                            key={`${pNum}-${idx}`}
                            style={{
                              border: "1px solid var(--border)",
                              borderRadius: "8px",
                              padding: "6px",
                              background: "var(--surface)",
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                              gap: "4px",
                            }}
                          >
                            {orgThumbs[pNum - 1] ? (
                              <img
                                src={orgThumbs[pNum - 1]}
                                alt={`Page ${pNum}`}
                                style={{
                                  width: "100%",
                                  height: "76px",
                                  objectFit: "contain",
                                  borderRadius: "4px",
                                  background: "#fff",
                                }}
                              />
                            ) : (
                              <div
                                style={{
                                  width: "100%",
                                  height: "76px",
                                  display: "grid",
                                  placeItems: "center",
                                  background: "var(--subtle)",
                                  borderRadius: "4px",
                                  fontSize: "11px",
                                  fontWeight: 700,
                                }}
                              >
                                Page {pNum}
                              </div>
                            )}
                            <span style={{ fontSize: "11px", fontWeight: 600 }}>
                              #{idx + 1} (p.{pNum})
                            </span>
                            <div style={{ display: "flex", gap: "3px" }}>
                              <button
                                type="button"
                                title="Move earlier"
                                disabled={idx === 0}
                                onClick={() =>
                                  setOrgPages((prev) => {
                                    const copy = [...prev]
                                    const [m] = copy.splice(idx, 1)
                                    copy.splice(idx - 1, 0, m)
                                    return copy
                                  })
                                }
                                style={{ padding: "2px 5px", fontSize: "11px", border: "1px solid var(--border)", borderRadius: "4px" }}
                              >
                                ←
                              </button>
                              <button
                                type="button"
                                title="Move later"
                                disabled={idx === orgPages.length - 1}
                                onClick={() =>
                                  setOrgPages((prev) => {
                                    const copy = [...prev]
                                    const [m] = copy.splice(idx, 1)
                                    copy.splice(idx + 1, 0, m)
                                    return copy
                                  })
                                }
                                style={{ padding: "2px 5px", fontSize: "11px", border: "1px solid var(--border)", borderRadius: "4px" }}
                              >
                                →
                              </button>
                              <button
                                type="button"
                                title="Duplicate page"
                                onClick={() =>
                                  setOrgPages((prev) => {
                                    const copy = [...prev]
                                    copy.splice(idx + 1, 0, pNum)
                                    return copy
                                  })
                                }
                                style={{ padding: "2px 5px", fontSize: "11px", border: "1px solid var(--border)", borderRadius: "4px" }}
                              >
                                +
                              </button>
                              <button
                                type="button"
                                title="Delete page"
                                disabled={orgPages.length <= 1}
                                onClick={() =>
                                  setOrgPages((prev) => prev.filter((_, n) => n !== idx))
                                }
                                style={{ padding: "2px 5px", fontSize: "11px", border: "1px solid var(--border)", borderRadius: "4px", color: "#ef4444" }}
                              >
                                ×
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {tool.id === "page-numbers-pdf" && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "10px", marginTop: "12px" }}>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      <label>
                        Number Format
                        <select
                          value={optionA || "page-x-of-y"}
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          <option value="page-x-of-y">Page 1 of N</option>
                          <option value="x-of-y">1 / N</option>
                          <option value="number-only">1, 2, 3…</option>
                          <option value="bates">Bates (DOC-0001)</option>
                        </select>
                      </label>
                      <label>
                        Position
                        <select
                          value={optionB || "bottom-center"}
                          onChange={(e) => setOptionB(e.target.value)}
                        >
                          <option value="bottom-center">Bottom Center</option>
                          <option value="bottom-right">Bottom Right</option>
                          <option value="bottom-left">Bottom Left</option>
                          <option value="top-center">Top Center</option>
                          <option value="top-right">Top Right</option>
                          <option value="top-left">Top Left</option>
                        </select>
                      </label>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                      <label>
                        Start Number
                        <input
                          type="number"
                          min={1}
                          value={extra || "1"}
                          onChange={(e) => setExtra(e.target.value)}
                        />
                      </label>
                      <label>
                        Header / Stamp Text (optional)
                        <input
                          value={value}
                          onChange={(e) => setValue(e.target.value)}
                          placeholder="e.g. CONFIDENTIAL"
                        />
                      </label>
                    </div>
                    <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 500 }}>
                      <input
                        type="checkbox"
                        checked={title === "skip-first"}
                        onChange={(e) => setTitle(e.target.checked ? "skip-first" : "")}
                        style={{ width: "auto" }}
                      />
                      Skip numbering on Page 1 (Cover page)
                    </label>
                  </div>
                )}

                {tool.id === "redact-pdf" && files.length > 0 && (
                  <div style={{ marginTop: "14px" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "6px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <button
                          type="button"
                          disabled={redactPageNum <= 1}
                          onClick={() => setRedactPageNum((p) => Math.max(1, p - 1))}
                          style={{ padding: "4px 8px", border: "1px solid var(--border)", borderRadius: "6px", fontSize: "12px" }}
                        >
                          Prev
                        </button>
                        <span style={{ fontSize: "12px", fontWeight: 600 }}>
                          Page {redactPageNum} of {redactTotalPages}
                        </span>
                        <button
                          type="button"
                          disabled={redactPageNum >= redactTotalPages}
                          onClick={() => setRedactPageNum((p) => Math.min(redactTotalPages, p + 1))}
                          style={{ padding: "4px 8px", border: "1px solid var(--border)", borderRadius: "6px", fontSize: "12px" }}
                        >
                          Next
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRedactBoxes((prev) => prev.filter((b) => b.pageNumber !== redactPageNum))}
                        style={{ padding: "4px 8px", border: "1px solid var(--border)", borderRadius: "6px", fontSize: "11px" }}
                      >
                        Clear Page Boxes ({redactBoxes.filter((b) => b.pageNumber === redactPageNum).length})
                      </button>
                    </div>
                    <p style={{ fontSize: "11.5px", color: "var(--muted)", marginBottom: "6px" }}>
                      Click and drag on the page below to draw black redaction boxes. Pages are flattened on export so redacted text cannot be copied.
                    </p>
                    <div
                      style={{
                        position: "relative",
                        width: "100%",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        overflow: "hidden",
                        background: "#ffffff",
                        cursor: "crosshair",
                        userSelect: "none",
                        touchAction: "none",
                      }}
                      onPointerDown={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect()
                        const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
                        const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
                        setRedactDragStart({ x, y })
                        setRedactDragCur({ x, y })
                      }}
                      onPointerMove={(e) => {
                        if (!redactDragStart) return
                        const rect = e.currentTarget.getBoundingClientRect()
                        const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
                        const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height))
                        setRedactDragCur({ x, y })
                      }}
                      onPointerUp={() => {
                        if (redactDragStart && redactDragCur) {
                          const xPct = Math.min(redactDragStart.x, redactDragCur.x)
                          const yPct = Math.min(redactDragStart.y, redactDragCur.y)
                          const wPct = Math.abs(redactDragCur.x - redactDragStart.x)
                          const hPct = Math.abs(redactDragCur.y - redactDragStart.y)
                          if (wPct > 0.01 && hPct > 0.01) {
                            setRedactBoxes((prev) => [
                              ...prev,
                              { pageNumber: redactPageNum, xPct, yPct, wPct, hPct },
                            ])
                          }
                        }
                        setRedactDragStart(null)
                        setRedactDragCur(null)
                      }}
                    >
                      {redactPageImg ? (
                        <img
                          src={redactPageImg}
                          alt={`Page ${redactPageNum}`}
                          draggable={false}
                          style={{ width: "100%", display: "block", pointerEvents: "none" }}
                        />
                      ) : (
                        <div style={{ height: "260px", display: "grid", placeItems: "center", color: "#64748b", fontSize: "12px" }}>
                          Loading page {redactPageNum}…
                        </div>
                      )}
                      {redactBoxes
                        .filter((b) => b.pageNumber === redactPageNum)
                        .map((b, bi) => (
                          <div
                            key={bi}
                            style={{
                              position: "absolute",
                              left: `${b.xPct * 100}%`,
                              top: `${b.yPct * 100}%`,
                              width: `${b.wPct * 100}%`,
                              height: `${b.hPct * 100}%`,
                              background: "#000000",
                              pointerEvents: "none",
                            }}
                          />
                        ))}
                      {redactDragStart && redactDragCur && (
                        <div
                          style={{
                            position: "absolute",
                            left: `${Math.min(redactDragStart.x, redactDragCur.x) * 100}%`,
                            top: `${Math.min(redactDragStart.y, redactDragCur.y) * 100}%`,
                            width: `${Math.abs(redactDragCur.x - redactDragStart.x) * 100}%`,
                            height: `${Math.abs(redactDragCur.y - redactDragStart.y) * 100}%`,
                            background: "rgba(0, 0, 0, 0.72)",
                            border: "1px dashed #ef4444",
                            pointerEvents: "none",
                          }}
                        />
                      )}
                    </div>
                  </div>
                )}

                {tool.id === "metadata-pdf" && pdfMeta && (
                  <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "10px" }}>
                    <div
                      style={{
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        padding: "10px 12px",
                        background: "var(--subtle)",
                        fontSize: "12px",
                      }}
                    >
                      <strong style={{ display: "block", marginBottom: "6px" }}>
                        Detected Metadata ({pdfMeta.pageCount} pages)
                      </strong>
                      <div style={{ display: "grid", gridTemplateColumns: "90px 1fr", gap: "4px 8px", color: "var(--muted)" }}>
                        <span>Title:</span><strong style={{ color: "var(--text)" }}>{pdfMeta.title || "—"}</strong>
                        <span>Author:</span><strong style={{ color: "var(--text)" }}>{pdfMeta.author || "—"}</strong>
                        <span>Creator:</span><strong style={{ color: "var(--text)" }}>{pdfMeta.creator || "—"}</strong>
                        <span>Producer:</span><strong style={{ color: "var(--text)" }}>{pdfMeta.producer || "—"}</strong>
                      </div>
                    </div>
                    <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "13px", fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={metaStripAll}
                        onChange={(e) => setMetaStripAll(e.target.checked)}
                        style={{ width: "auto" }}
                      />
                      Strip all hidden metadata (Recommended for privacy)
                    </label>
                    {!metaStripAll && (
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                        <label>
                          Title
                          <input value={metaEditTitle} onChange={(e) => setMetaEditTitle(e.target.value)} />
                        </label>
                        <label>
                          Author
                          <input value={metaEditAuthor} onChange={(e) => setMetaEditAuthor(e.target.value)} />
                        </label>
                        <label>
                          Subject
                          <input value={metaEditSubject} onChange={(e) => setMetaEditSubject(e.target.value)} />
                        </label>
                        <label>
                          Keywords (comma-separated)
                          <input value={metaEditKeywords} onChange={(e) => setMetaEditKeywords(e.target.value)} />
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {tool.id === "crop-pdf" && (
                  <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "10px" }}>
                    <label>
                      Operation Mode
                      <select
                        value={optionA || "resize"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="resize">Standardize Page Size (A4 / Letter / Legal)</option>
                        <option value="crop">Trim / Crop Margins (points)</option>
                      </select>
                    </label>
                    {(optionA || "resize") === "resize" ? (
                      <label>
                        Target Page Size
                        <select
                          value={optionB || "a4"}
                          onChange={(e) => setOptionB(e.target.value)}
                        >
                          <option value="a4">A4 (595 × 842 pt)</option>
                          <option value="letter">US Letter (612 × 792 pt)</option>
                          <option value="legal">US Legal (612 × 1008 pt)</option>
                        </select>
                      </label>
                    ) : (
                      <label>
                        Margins to Trim (Top, Right, Bottom, Left in pt)
                        <input
                          value={extra || "36,36,36,36"}
                          onChange={(e) => setExtra(e.target.value)}
                          placeholder="e.g. 36,36,36,36 (72 pt = 1 inch)"
                        />
                      </label>
                    )}
                  </div>
                )}

                {tool.id === "flatten-pdf" && (
                  <p className="processing-location-note">
                    Converts interactive AcroForm fields, including text fields and checkboxes, into permanent static page content so they can no longer be edited. Other annotations are not flattened.
                  </p>
                )}

                {tool.id === "qr-scanner" && (
                  <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                    <button
                      type="button"
                      className="secondary"
                      onClick={async () => {
                        if (qrCamActive) {
                          stopQrCamera()
                          return
                        }
                        try {
                          const stream = await navigator.mediaDevices.getUserMedia({
                            video: { facingMode: "environment" },
                          })
                          qrStreamRef.current = stream
                          setQrCamActive(true)
                          setTimeout(() => {
                            if (qrVideoRef.current) {
                              qrVideoRef.current.srcObject = stream
                              qrVideoRef.current.play().catch(() => {})
                            }
                          }, 50)
                          const scanLoop = async () => {
                            if (!qrStreamRef.current || !qrVideoRef.current) return
                            const vid = qrVideoRef.current
                            if (vid.readyState >= 2 && vid.videoWidth > 0) {
                              const c = document.createElement("canvas")
                              c.width = vid.videoWidth
                              c.height = vid.videoHeight
                              const ctx = c.getContext("2d")
                              if (ctx) {
                                ctx.drawImage(vid, 0, 0, c.width, c.height)
                                const imgData = ctx.getImageData(0, 0, c.width, c.height)
                                const found = await decodeQRFromImageData(
                                  imgData.data,
                                  c.width,
                                  c.height,
                                ).catch(() => null)
                                if (found) {
                                  setTextOutput(found)
                                  setRawQrPayload(found)
                                  setStatus("completed")
                                  stopQrCamera()
                                  notify("QR code scanned from camera!", "success")
                                  return
                                }
                              }
                            }
                            if (qrStreamRef.current) {
                              setTimeout(scanLoop, 300)
                            }
                          }
                          setTimeout(scanLoop, 400)
                        } catch {
                          notify("Camera permission denied or unavailable. Upload a QR image instead.", "error")
                        }
                      }}
                    >
                      {qrCamActive ? "Stop Camera" : "Scan with Camera"}
                    </button>
                    {qrCamActive && (
                      <video
                        ref={qrVideoRef}
                        muted
                        playsInline
                        style={{
                          width: "100%",
                          maxHeight: "240px",
                          borderRadius: "8px",
                          border: "1px solid var(--border)",
                          background: "#000",
                          objectFit: "cover",
                        }}
                      />
                    )}
                  </div>
                )}

                {/* Milestone 3: Conversion Tool Options Panels */}
                {tool.id === "pdf-to-word" && (
                  <div
                    style={{
                      display: "grid",

                      gridTemplateColumns: "1fr 1fr",

                      gap: "12px",

                      marginTop: "12px",
                    }}
                  >
                    <label>
                      Output Format
                      <select
                        value={optionA || "docx"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="docx">
                          Word Document (.docx - OpenXML)
                        </option>
                        <option value="doc">
                          Word 97-2003 (.doc - HTML Format)
                        </option>
                        <option value="txt">Plain Formatted Text (.txt)</option>
                      </select>
                    </label>
                    <label>
                      Layout Preservation
                      <select
                        value={optionB || "standard"}
                        onChange={(e) => setOptionB(e.target.value)}
                      >
                        <option value="standard">
                          Standard Flow (Headings & Paragraphs)
                        </option>
                        <option value="clean">
                          Clean Text (Stripped Formatting)
                        </option>
                        <option value="compact">
                          Compact Layout (Dense Spacing)
                        </option>
                      </select>
                    </label>
                  </div>
                )}

                {tool.id === "pdf-to-ppt" && (
                  <div
                    style={{
                      display: "grid",

                      gridTemplateColumns:
                        "repeat(auto-fit, minmax(200px, 1fr))",

                      gap: "12px",

                      marginTop: "12px",
                    }}
                  >
                    <label>
                      Slide Aspect Ratio
                      <select
                        value={optionA || "16:9"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="16:9">
                          Widescreen 16:9 (Modern 1920×1080)
                        </option>
                        <option value="4:3">
                          Standard 4:3 (Classic 1024×768)
                        </option>
                      </select>
                    </label>
                    <label>
                      Slide Theme
                      <select
                        value={optionB || "masterfilepro-dark"}
                        onChange={(e) => setOptionB(e.target.value)}
                      >
                        <option value="masterfilepro-dark">
                          Masterfilepro Dark (#0b0f19)
                        </option>
                        <option value="minimal-white">
                          Minimal Clean White (#ffffff)
                        </option>
                        <option value="corporate-blue">
                          Corporate Slate & Indigo
                        </option>
                      </select>
                    </label>
                    <label>
                      Conversion Mode
                      <select
                        value={extra || "auto"}
                        onChange={(e) => setExtra(e.target.value)}
                      >
                        <option value="auto">
                          Smart Hybrid / Auto (Recommended)
                        </option>
                        <option value="editable-text">
                          Editable Text & Outlines
                        </option>
                        <option value="high-fidelity">
                          High-Fidelity Visual Deck
                        </option>
                      </select>
                    </label>
                  </div>
                )}

                {tool.id === "pdf-to-excel" && (
                  <div
                    style={{
                      display: "grid",

                      gridTemplateColumns: "1fr 1fr",

                      gap: "12px",

                      marginTop: "12px",
                    }}
                  >
                    <label>
                      Output Format
                      <select
                        value={optionA || "xlsx"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="xlsx">Excel Workbook (.xlsx)</option>
                        <option value="csv">
                          Comma-Separated Values (.csv)
                        </option>
                        <option value="tsv">Tab-Separated Values (.tsv)</option>
                      </select>
                    </label>
                    <label>
                      Table Detection Strategy
                      <select
                        value={optionB || "auto"}
                        onChange={(e) => setOptionB(e.target.value)}
                      >
                        <option value="auto">
                          Auto-detect Tables & Columns
                        </option>
                        <option value="whitespace">
                          Whitespace Column Alignment
                        </option>
                        <option value="lines">Line-by-Line Rows</option>
                      </select>
                    </label>
                  </div>
                )}

                {tool.id === "word-to-pdf" &&
                  (files.length > 0 ? (
                    <p
                      style={{
                        marginTop: 12,

                        marginBottom: 0,

                        fontSize: 12.5,

                        opacity: 0.8,
                      }}
                    >
                      Uploaded Word files use the Office engine to keep your
                      page size, margins and fonts. If the cloud is
                      unavailable, the local PDF uses a simplified layout.
                    </p>
                  ) : (
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginTop: "12px",
                      }}
                    >
                      <label>
                        Page Margins
                        <select
                          value={optionA || "standard"}
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          <option value="standard">
                            Standard Margins (1 inch / 72pt)
                          </option>
                          <option value="compact">
                            Narrow Margins (0.5 inch / 36pt)
                          </option>
                          <option value="spacious">
                            Wide Margins (1.5 inch / 108pt)
                          </option>
                        </select>
                      </label>
                      <label>
                        Font Family
                        <select
                          value={optionB || "helvetica"}
                          onChange={(e) => setOptionB(e.target.value)}
                        >
                          <option value="helvetica">
                            Helvetica (Modern Sans-Serif)
                          </option>
                          <option value="times">
                            Times Roman (Classic Serif)
                          </option>
                          <option value="courier">
                            Courier (Monospaced Technical)
                          </option>
                        </select>
                      </label>
                      <p
                        style={{
                          gridColumn: "1 / -1",

                          margin: 0,

                          fontSize: 12,

                          opacity: 0.75,
                        }}
                      >
                        These options apply only to text you paste below.
                        Uploaded Word files use the Office engine instead.
                      </p>
                    </div>
                  ))}

                {tool.id === "ppt-to-pdf" && (
                  <div
                    style={{
                      display: "grid",

                      gridTemplateColumns: "1fr 1fr",

                      gap: "12px",

                      marginTop: "12px",
                    }}
                  >
                    <label>
                      Slide Orientation
                      <select
                        value={optionA || "landscape-16-9"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="landscape-16-9">
                          Landscape 16:9 Widescreen (842 × 474 pt)
                        </option>
                        <option value="landscape-4-3">
                          Landscape 4:3 Standard (792 × 595 pt)
                        </option>
                        <option value="portrait">
                          Portrait Handout (595 × 842 pt)
                        </option>
                      </select>
                    </label>
                    <label>
                      Slides Per Page
                      <select
                        value={optionB || "1"}
                        onChange={(e) => setOptionB(e.target.value)}
                      >
                        <option value="1">1 Slide Per Page (Full Deck)</option>
                        <option value="2">
                          2 Slides Per Page (Handout View)
                        </option>
                        <option value="4">
                          4 Slides Per Page (Grid Overview)
                        </option>
                      </select>
                    </label>
                  </div>
                )}

                {tool.id === "excel-to-pdf" && (
                  <div
                    style={{
                      display: "grid",

                      gridTemplateColumns: "1fr 1fr",

                      gap: "12px",

                      marginTop: "12px",
                    }}
                  >
                    <label>
                      Page Orientation
                      <select
                        value={optionA || "landscape"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="landscape">
                          Landscape (Recommended for tables)
                        </option>
                        <option value="portrait">
                          Portrait (Vertical layout)
                        </option>
                      </select>
                    </label>
                    <label>
                      Table Grid Styling
                      <select
                        value={optionB || "grid-indigo"}
                        onChange={(e) => setOptionB(e.target.value)}
                      >
                        <option value="grid-indigo">
                          Grid + Indigo Headers (#4f46e5)
                        </option>
                        <option value="zebra">Alternating Zebra Stripes</option>
                        <option value="minimal">
                          Clean Minimalist (Light Borders)
                        </option>
                      </select>
                    </label>
                  </div>
                )}

                {tool.id === "pdf-to-jpg" && (
                  <>
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginTop: "12px",
                      }}
                    >
                      <label>
                        Image Quality & Resolution
                        <select
                          value={optionA || "high"}
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          <option value="high">
                            High Resolution (300 DPI - Print Quality)
                          </option>
                          <option value="standard">
                            Standard Web (150 DPI - Balanced Size)
                          </option>
                          <option value="compact">
                            Compact Preview (72 DPI - Fast Sharing)
                          </option>
                        </select>
                      </label>
                      <label>
                        Page Selection
                        <select
                          value={optionB || "first"}
                          onChange={(e) => setOptionB(e.target.value)}
                        >
                          <option value="first">
                            First Page Only (Single JPG)
                          </option>
                          <option value="all">All Pages (Bundled JPGs)</option>
                          <option value="custom">Custom Page Number</option>
                        </select>
                      </label>
                    </div>
                    {optionB === "custom" && (
                      <label style={{ marginTop: "12px" }}>
                        Target Page Number
                        <input
                          type="number"
                          min={1}
                          value={extra || "1"}
                          onChange={(e) => setExtra(e.target.value)}
                          placeholder="1"
                        />
                      </label>
                    )}
                  </>
                )}

                {tool.id === "jpg-to-pdf" && (
                  <>
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginTop: "12px",
                      }}
                    >
                      <label>
                        Page Orientation
                        <select
                          value={optionA || "auto"}
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          <option value="auto">
                            Auto-detect (Match image ratio)
                          </option>
                          <option value="portrait">
                            Fit to Portrait (Standard Letter)
                          </option>
                          <option value="landscape">Fit to Landscape</option>
                        </select>
                      </label>
                      <label>
                        Margins & Scaling
                        <select
                          value={optionB || "fit-margins"}
                          onChange={(e) => setOptionB(e.target.value)}
                        >
                          <option value="fit-margins">
                            Fit to Page with 0.5 in Margins
                          </option>
                          <option value="no-margins">
                            Full Bleed (0 Margins - Exact Image)
                          </option>
                          <option value="center-original">
                            Center at 1:1 Scale
                          </option>
                        </select>
                      </label>
                    </div>
                    {files.length > 1 && (
                      <div
                        style={{
                          fontSize: "11px",

                          color: "var(--muted)",

                          marginTop: "8px",
                        }}
                      >
                        Tip: Use the arrow buttons on each file to arrange page
                        order in your PDF.
                      </div>
                    )}
                  </>
                )}

                {tool.id === "zip" && (
                  <>
                    <div
                      style={{ display: "flex", gap: "8px", marginTop: "12px" }}
                    >
                      <button
                        type="button"
                        className={zipMode === "create" ? "primary" : ""}
                        style={{
                          flex: 1,

                          padding: "8px 12px",

                          fontSize: "13px",
                        }}
                        onClick={() => setZipMode("create")}
                      >
                        Create Archive
                      </button>
                      <button
                        type="button"
                        className={zipMode === "extract" ? "primary" : ""}
                        style={{
                          flex: 1,

                          padding: "8px 12px",

                          fontSize: "13px",
                        }}
                        onClick={() => setZipMode("extract")}
                      >
                        Extract Archive
                      </button>
                    </div>

                    {zipMode === "create" && (
                      <div
                        style={{
                          display: "grid",

                          gridTemplateColumns: "1fr 1fr",

                          gap: "12px",

                          marginTop: "12px",
                        }}
                      >
                        <label>
                          Archive Filename
                          <input
                            value={extra}
                            onChange={(e) => setExtra(e.target.value)}
                            placeholder="archive.zip"
                          />
                        </label>
                        <label>
                          Compression Level
                          <select
                            value={optionA || "standard"}
                            onChange={(e) => setOptionA(e.target.value)}
                          >
                            <option value="standard">
                              Standard (Deflate Level 6 - Balanced)
                            </option>
                            <option value="maximum">
                              Maximum (Deflate Level 9 - Best Compression)
                            </option>
                            <option value="store">
                              Store (No Compression - Instant Packaging)
                            </option>
                          </select>
                        </label>
                      </div>
                    )}
                  </>
                )}

                {tool.id === "ocr" && (
                  <>
                    <label style={{ marginTop: "12px" }}>
                      Recognition Language & Script
                      <select
                        value={optionA || "en"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="en">
                          English & Latin Characters (Standard)
                        </option>
                        <option value="es">Spanish (Español)</option>
                        <option value="fr">French (Français)</option>
                        <option value="de">German (Deutsch)</option>
                        <option value="zh">
                          Chinese (Simplified & Traditional)
                        </option>
                        <option value="ja">
                          Japanese (Hiragana, Katakana & Kanji)
                        </option>
                        <option value="auto">
                          Auto-detect document structure
                        </option>
                      </select>
                    </label>

                    <div
                      style={{
                        display: "flex",

                        flexDirection: "column",

                        gap: "8px",

                        marginTop: "12px",

                        padding: "10px",

                        background: "rgba(255, 255, 255, 0.03)",

                        borderRadius: "6px",
                      }}
                    >
                      <label
                        style={{
                          display: "flex",

                          alignItems: "center",

                          gap: "8px",

                          fontSize: "12px",

                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={ocrContrast}
                          onChange={(e) => setOcrContrast(e.target.checked)}
                        />
                        <span>
                          Auto Contrast Enhancement & Otsu Binarization
                        </span>
                      </label>
                      <label
                        style={{
                          display: "flex",

                          alignItems: "center",

                          gap: "8px",

                          fontSize: "12px",

                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={ocrInvert}
                          onChange={(e) => setOcrInvert(e.target.checked)}
                        />
                        <span>Invert Colors / Dark Mode Scan</span>
                      </label>
                      <label
                        style={{
                          display: "flex",

                          alignItems: "center",

                          gap: "8px",

                          fontSize: "12px",

                          cursor: "pointer",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={ocrClean}
                          onChange={(e) => setOcrClean(e.target.checked)}
                        />
                        <span>Clean Background Speckle & Noise</span>
                      </label>
                    </div>
                  </>
                )}

                {tool.id === "convert" && (
                  <>
                    {files[0] && (
                      <div
                        style={{
                          fontSize: "12px",

                          color: "var(--muted)",

                          marginTop: "8px",
                        }}
                      >
                        Detected Source:{" "}
                        <strong style={{ color: "var(--text)" }}>
                          {detectFileType(files[0]).toUpperCase()}
                        </strong>
                      </div>
                    )}
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginTop: "12px",
                      }}
                    >
                      <label>
                        Target Format
                        <select
                          value={
                            optionA ||
                            (files[0]?.name.toLowerCase().endsWith(".pdf")
                              ? "docx"
                              : "pdf")
                          }
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          {!files[0] ||
                          files[0].name.toLowerCase().endsWith(".pdf") ? (
                            <>
                              <option value="docx">Word (.docx)</option>
                              <option value="pptx">PowerPoint (.pptx)</option>
                              <option value="xlsx">Excel (.xlsx)</option>
                              <option value="jpg">JPEG (.jpg)</option>
                              <option value="txt">Plain Text (.txt)</option>
                            </>
                          ) : (
                            <option value="pdf">PDF Document (.pdf)</option>
                          )}
                        </select>
                      </label>
                      <label>
                        Conversion Quality
                        <select
                          value={optionB || "high"}
                          onChange={(e) => setOptionB(e.target.value)}
                        >
                          <option value="high">
                            High Quality (Preserve typography & layout)
                          </option>
                          <option value="balanced">
                            Balanced (Optimized for sharing)
                          </option>
                          <option value="compact">
                            Compact (Minimal file size)
                          </option>
                        </select>
                      </label>
                    </div>
                  </>
                )}

                {tool.id === "edi-convert" && (
                  <div
                    style={{
                      marginTop: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                    }}
                  >
                    <label>
                      Export Format
                      <select
                        value={optionA || "json"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="json">Structured JSON (.json)</option>
                        <option value="csv">
                          Tabular CSV / Spreadsheet (.csv)
                        </option>
                        <option value="xlsx">Excel Workbook (.xlsx)</option>
                        <option value="xml">Standard XML (.xml)</option>
                        <option value="report">
                          Human-Readable Business Report (.txt)
                        </option>
                        <option value="reverse_edi">
                          Reverse: JSON/CSV to EDI X12 (.edi)
                        </option>
                      </select>
                    </label>

                    {files.length === 0 && (
                      <label>
                        Or Paste Raw EDI / JSON Content Directly
                        <textarea
                          rows={4}
                          placeholder="Paste ISA*00*... or JSON content here..."
                          value={value}
                          onChange={(e) => setValue(e.target.value)}
                          style={{ fontFamily: "monospace", fontSize: "12px" }}
                        />
                      </label>
                    )}

                    {files.length === 0 && !value && (
                      <button
                        type="button"
                        className="text-button"
                        style={{
                          alignSelf: "flex-start",
                          fontSize: "11.5px",
                          color: "var(--accent-text)",
                        }}
                        onClick={() => {
                          setValue(
                            [
                              `ISA*00*          *00*          *ZZ*MASTERFILEPRO  *ZZ*ACMEPARTNER    *260101*1200*U*00401*000000001*0*P*>~`,

                              `GS*PO*MASTERFILEPRO*ACME*20260101*1200*1*X*004010~`,

                              `ST*850*0001~`,

                              `BEG*00*NE*PO-984321**20260101~`,

                              `CUR*BY*USD~`,

                              `N1*BY*ACME SUPPLY CORP*92*123456789~`,

                              `N3*1200 COMMERCE BLVD~`,

                              `N4*AUSTIN*TX*78701*US~`,

                              `PO1*1*50*EA*19.99*PE*CB*ITEM-409~`,

                              `PID*F****INDUSTRIAL LOGISTICS CONTAINER~`,

                              `CTT*1~`,

                              `SE*11*0001~`,

                              `GE*1*1~`,

                              `IEA*1*000000001~`,
                            ].join("\n"),
                          )
                        }}
                      >
                        + Insert Sample EDI 850 Purchase Order
                      </button>
                    )}
                  </div>
                )}

                {tool.id === "csv-convert" && (
                  <div
                    style={{
                      marginTop: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                    }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          optionA === "reformat" ? "1.2fr 1fr" : "1fr",
                        gap: "12px",
                      }}
                    >
                      <label>
                        Target Format
                        <select
                          value={optionA || "xlsx"}
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          <option value="xlsx">
                            Excel Spreadsheet (.xlsx)
                          </option>
                          <option value="json">JSON Objects (.json)</option>
                          <option value="pdf">
                            Printable PDF Table (.pdf)
                          </option>
                          <option value="xml">XML Schema (.xml)</option>
                          <option value="sql">
                            SQL CREATE & INSERT Statements (.sql)
                          </option>
                          <option value="markdown">Markdown Table (.md)</option>
                          <option value="reformat">
                            Reformat Delimiter (;, \t, |)
                          </option>
                        </select>
                      </label>

                      {optionA === "reformat" && (
                        <label>
                          Target Delimiter
                          <select
                            value={optionB || ";"}
                            onChange={(e) => setOptionB(e.target.value)}
                          >
                            <option value=";">Semicolon (;)</option>
                            <option value="	">Tab (\t - TSV)</option>
                            <option value="|">Pipe (|)</option>
                            <option value=",">Comma (,)</option>
                          </select>
                        </label>
                      )}
                    </div>

                    {files.length === 0 && (
                      <label>
                        Or Paste CSV / Tabular Data Directly
                        <textarea
                          rows={4}
                          placeholder="ID,Product,Category,Price,Stock&#10;1,Ultra Widget,Hardware,29.99,150&#10;2,Pro Connector,Cables,12.50,420"
                          value={value}
                          onChange={(e) => setValue(e.target.value)}
                          style={{ fontFamily: "monospace", fontSize: "12px" }}
                        />
                      </label>
                    )}

                    {files.length === 0 && !value && (
                      <button
                        type="button"
                        className="text-button"
                        style={{
                          alignSelf: "flex-start",
                          fontSize: "11.5px",
                          color: "var(--accent-text)",
                        }}
                        onClick={() => {
                          setValue(
                            [
                              `ID,Product Name,Category,Unit Price,In Stock,Status`,

                              `101,Masterfile Pro Enterprise Hub,Software,499.00,85,Active`,

                              `102,Industrial Cable Harness,Hardware,45.50,320,Shipped`,

                              `103,Optic Data Gateway,Networking,1250.00,12,In Stock`,

                              `104,Precision Sensor Pack,Sensors,89.90,140,Active`,
                            ].join("\n"),
                          )
                        }}
                      >
                        + Insert Sample CSV Data
                      </button>
                    )}
                  </div>
                )}

                {tool.id === "batch-convert" && (
                  <div
                    style={{
                      marginTop: "12px",
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                    }}
                  >
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          optionA === "template" ? "1.2fr 1fr" : "1fr",
                        gap: "12px",
                      }}
                    >
                      <label>
                        Conversion Mode / Target
                        <select
                          value={optionA || "ps1"}
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          <option value="ps1">
                            Transpile to PowerShell (.ps1)
                          </option>
                          <option value="sh">
                            Transpile to POSIX Bash (.sh)
                          </option>
                          <option value="py">Transpile to Python (.py)</option>
                          <option value="analyze">
                            Security & Syntax Audit
                          </option>
                          <option value="template">
                            Generate Standard Batch (.bat) Template
                          </option>
                        </select>
                      </label>

                      {optionA === "template" && (
                        <label>
                          Automation Template
                          <select
                            value={optionB || "backup"}
                            onChange={(e) => setOptionB(e.target.value)}
                          >
                            <option value="backup">
                              Automated Directory Backup
                            </option>
                            <option value="cleanup">
                              Temp Files & Cache Cleanup
                            </option>
                            <option value="launcher">
                              Project Environment Launcher
                            </option>
                            <option value="system_info">
                              System Diagnostics & Info
                            </option>
                          </select>
                        </label>
                      )}
                    </div>

                    {optionA !== "template" && files.length === 0 && (
                      <label>
                        Or Paste Batch Script (.bat/.cmd) Code
                        <textarea
                          rows={4}
                          placeholder="@echo off&#10;set BACKUP_DIR=C:\Backups&#10;if not exist %BACKUP_DIR% mkdir %BACKUP_DIR%&#10;pause"
                          value={value}
                          onChange={(e) => setValue(e.target.value)}
                          style={{ fontFamily: "monospace", fontSize: "12px" }}
                        />
                      </label>
                    )}

                    {optionA !== "template" && files.length === 0 && !value && (
                      <button
                        type="button"
                        className="text-button"
                        style={{
                          alignSelf: "flex-start",
                          fontSize: "11.5px",
                          color: "var(--accent-text)",
                        }}
                        onClick={() => {
                          setValue(
                            [
                              `@echo off`,

                              `:: Automated Deployment & Backup Script`,

                              `setlocal enabledelayedexpansion`,

                              `set "TARGET_DIR=C:\\Deployments\\MasterfilePro"`,

                              `echo Initializing deployment sequence...`,

                              `if not exist "%TARGET_DIR%" mkdir "%TARGET_DIR%"`,

                              `copy /y "build\\*.*" "%TARGET_DIR%"`,

                              `echo Deployment successful!`,

                              `pause`,
                            ].join("\n"),
                          )
                        }}
                      >
                        + Insert Sample Windows Batch Script
                      </button>
                    )}
                  </div>
                )}

                {tool.id === "convert-compress" && (
                  <div
                    style={{
                      display: "grid",

                      gridTemplateColumns: "1fr 1fr",

                      gap: "12px",

                      marginTop: "12px",
                    }}
                  >
                    <label>
                      Target Format
                      <select
                        value={optionA || "pdf"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="pdf">PDF Document (.pdf)</option>
                        <option value="docx">Word Document (.docx)</option>
                        <option value="jpg">High-Res JPEG (.jpg)</option>
                      </select>
                    </label>
                    <label>
                      Compression Profile
                      <select
                        value={optionB || "standard"}
                        onChange={(e) => setOptionB(e.target.value)}
                      >
                        <option value="standard">
                          Recommended (Balanced - up to 50% savings)
                        </option>
                        <option value="extreme">
                          Extreme (Maximum size reduction)
                        </option>
                        <option value="low">
                          Low (Lossless stream optimization)
                        </option>
                      </select>
                    </label>
                  </div>
                )}

                {tool.id === "merge-compress" && (
                  <div style={{ marginTop: "12px" }}>
                    <label>
                      Compression Profile
                      <select
                        value={optionA || "standard"}
                        onChange={(e) => setOptionA(e.target.value)}
                      >
                        <option value="standard">
                          Recommended (Balanced 50% reduction)
                        </option>
                        <option value="extreme">
                          Extreme (Aggressive stream optimization)
                        </option>
                        <option value="low">Low (Light optimization)</option>
                      </select>
                    </label>
                    <label
                      style={{
                        display: "flex",

                        alignItems: "center",

                        gap: "8px",

                        fontSize: "12px",

                        marginTop: "10px",

                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={stripMeta}
                        onChange={(e) => setStripMeta(e.target.checked)}
                      />
                      <span>
                        Strip PDF metadata (Author, Producer, Creation Date) for
                        extra compression & privacy
                      </span>
                    </label>
                    {files.length > 1 && (
                      <div
                        style={{
                          fontSize: "11px",

                          color: "var(--muted)",

                          marginTop: "8px",
                        }}
                      >
                        Tip: Use the arrow buttons on each file above to arrange
                        merge order.
                      </div>
                    )}
                  </div>
                )}

                {tool.id === "split-compress" && (
                  <>
                    <div
                      style={{
                        display: "grid",

                        gridTemplateColumns: "1fr 1fr",

                        gap: "12px",

                        marginTop: "12px",
                      }}
                    >
                      <label>
                        Extract Mode
                        <select
                          value={optionA || "ranges"}
                          onChange={(e) => setOptionA(e.target.value)}
                        >
                          <option value="ranges">Selected Page Ranges</option>
                          <option value="all">
                            Split All Pages into Compressed Archive
                          </option>
                        </select>
                      </label>
                      <label>
                        Compression Profile
                        <select
                          value={optionB || "standard"}
                          onChange={(e) => setOptionB(e.target.value)}
                        >
                          <option value="standard">
                            Recommended Compression
                          </option>
                          <option value="extreme">Extreme Compression</option>
                          <option value="low">Low Compression</option>
                        </select>
                      </label>
                    </div>

                    {optionA !== "all" && (
                      <label style={{ marginTop: "12px" }}>
                        Page Ranges
                        <input
                          value={extra}
                          onChange={(e) => setExtra(e.target.value)}
                          placeholder="e.g. 1-5, 8, 11-14"
                        />
                        <small
                          style={{
                            color: "var(--muted)",

                            fontSize: "11px",

                            display: "block",

                            marginTop: "4px",
                          }}
                        >
                          Specify individual pages (e.g. 1, 3) or ranges (e.g.
                          1-5).
                        </small>
                      </label>
                    )}
                  </>
                )}
              </>
            )}

            {error && (
              <div className="error retry-panel" role="alert" style={{ marginTop: "12px" }}>
                <span>{error}</span>
                {status === "failed" && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => formRef.current?.requestSubmit()}
                  >
                    <RefreshCw size={15} /> Retry
                  </button>
                )}
              </div>
            )}

            {isProcessing && (
              <div className="job-status" role="status" aria-live="polite">
                <div className="job-status-heading">
                  <LoaderCircle className="spin" size={17} />
                  <span>{pipelineStep?.label || "Processing…"}</span>
                </div>
                {pipelineStep && (
                  <progress
                    max={pipelineStep.total}
                    value={Math.min(pipelineStep.current, pipelineStep.total)}
                    aria-label={`${pipelineStep.label} progress`}
                    aria-valuetext={`Step ${pipelineStep.current} of ${pipelineStep.total}: ${pipelineStep.label}`}
                  />
                )}
                <small>Keep this tab open while your file is processed.</small>
              </div>
            )}

            {!["passport-photo", "image-crop", "image-resize", "edit-image"].includes(tool.id) &&
              !(tool.id === "qr" && kind === "Image / Photo Showcase") && (
                <>
                <button
                  className="primary"
                  aria-disabled={isProcessing || undefined}
                  // A disabled button steals focus to <body> mid-job, so the
                  // submit() guard prevents duplicates instead.
                  style={{
                    marginTop: "18px",
                    width: "100%",
                    ...(isProcessing
                      ? { opacity: 0.65, cursor: "progress" }
                      : null),
                  }}
                >
                  {status === "processing" ? (
                    <LoaderCircle className="spin" size={17} />
                  ) : (
                    <tool.icon size={17} />
                  )}{" "}
                  {status === "processing"
                    ? pipelineStep
                      ? pipelineStep.label
                      : "Processing…"
                    : tool.id === "qr"
                      ? "Generate QR Code"
                      : tool.id === "merge-pdf"
                        ? "Merge PDFs"
                        : tool.id === "merge-word"
                          ? "Merge Word Documents"
                        : tool.id === "rotate-pdf"
                          ? "Rotate PDF"
                          : tool.id === "split-pdf"
                            ? "Split PDF"
                            : tool.id === "compress"
                              ? "Compress PDF"
                              : tool.id === "edit-pdf"
                                ? "Apply Annotation"
                                : tool.id === "watermark"
                                  ? "Add Watermark"
                                  : tool.id === "sign-pdf"
                                    ? "Stamp Signature on PDF"
                                    : tool.id === "password"
                                      ? optionA === "unlock"
                                        ? "Unlock File"
                                        : "Lock & Encrypt"
                                      : tool.id === "text-pdf"
                                        ? "Generate PDF"
                                        : tool.id === "markdown-pdf"
                                          ? "Convert to PDF"
                                          : tool.id === "organize-pdf"
                                            ? "Export Organized PDF"
                                            : tool.id === "page-numbers-pdf"
                                              ? "Stamp Page Numbers"
                                              : tool.id === "redact-pdf"
                                                ? "Apply Redactions & Flatten"
                                                : tool.id === "metadata-pdf"
                                                  ? metaStripAll
                                                    ? "Strip Metadata & Export"
                                                    : "Update Metadata & Export"
                                                  : tool.id === "crop-pdf"
                                                    ? optionA === "crop"
                                                      ? "Crop PDF Pages"
                                                      : "Resize PDF Pages"
                                                    : tool.id === "flatten-pdf"
                                                      ? "Flatten PDF"
                                                      : tool.id === "qr-scanner"
                                                        ? "Decode QR Code"
                                                        : tool.id === "qr-vcard"
                                                          ? "Generate vCard QR"
                                                          : tool.id === "qr-event"
                                                            ? "Generate Event QR"
                                                            : tool.id === "qr-batch"
                                                              ? "Generate Batch QR ZIP"
                                        : tool.id === "pdf-to-word"
                                          ? "Convert to Word"
                                          : tool.id === "pdf-to-ppt"
                                            ? "Convert to PowerPoint"
                                            : tool.id === "image-to-excel"
                                              ? "Extract Table"
                                              : tool.id === "pdf-to-excel"
                                                ? "Convert to Excel"
                                              : tool.id === "word-to-pdf" ||
                                                  tool.id === "ppt-to-pdf" ||
                                                  tool.id === "excel-to-pdf" ||
                                                  tool.id === "jpg-to-pdf"
                                                ? "Convert to PDF"
                                                : tool.id === "pdf-to-jpg"
                                                  ? "Convert to JPG"
                                                  : tool.id === "zip"
                                                    ? zipMode === "extract"
                                                      ? "Extract ZIP Files"
                                                      : "Create ZIP Archive"
                                                    : tool.id === "ocr"
                                                      ? "Scan & Extract Text"
                                                      : tool.id === "convert"
                                                        ? "Convert File"
                                                        : tool.id ===
                                                            "edi-convert"
                                                          ? "Convert EDI Data"
                                                          : tool.id ===
                                                              "csv-convert"
                                                            ? "Convert Spreadsheet / CSV"
                                                            : tool.id ===
                                                                "batch-convert"
                                                              ? optionA ===
                                                                "template"
                                                                ? "Generate Batch (.bat) Script"
                                                                : "Transpile Batch Script"
                                                              : tool.id ===
                                                                  "convert-compress"
                                                                ? "Convert & Compress"
                                                                : tool.id ===
                                                                    "merge-compress"
                                                                  ? "Merge & Compress PDFs"
                                                                  : tool.id ===
                                                                      "split-compress"
                                                                    ? "Split & Compress PDF"
                                                                    : tool.id ===
                                                                        "summarize"
                                                                      ? "Summarize Document"
                                                                      : tool.id ===
                                                                          "rewrite"
                                                                        ? "Rewrite Content"
                                                                        : tool.id ===
                                                                            "translate"
                                                                          ? "Translate Text"
                                                                          : tool.id ===
                                                                              "ask"
                                                                            ? "Ask Document AI"
                                                                            : tool.id ===
                                                                                "keywords"
                                                                              ? "Extract Keywords"
                                                                              : tool.id ===
                                                                                  "sentiment"
                                                                                ? "Analyze Sentiment"
                                                                                : tool.id ===
                                                                                    "compare"
                                                                                  ? "Compare Texts"
                                                                                  : tool.id ===
                                                                                      "email"
                                                                                    ? "Generate Email"
                                                                                    : tool.id ===
                                                                                        "grammar-check"
                                                                                      ? "Check Grammar & Clarity"
                                                                                      : tool.id ===
                                                                                          "tone-checker"
                                                                                        ? "Analyze Tone"
                                                                                        : tool.id ===
                                                                                            "subject-lines"
                                                                                          ? "Generate Subject Lines"
                                                                                          : tool.id ===
                                                                                              "blog-outline"
                                                                                            ? "Generate Titles & Outline"
                                                                                            : `Run ${tool.name}`}
                </button>

                {status === "processing" && jobCancellable && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => jobControllerRef.current?.abort()}
                    style={{ marginTop: "10px", width: "100%" }}
                  >
                    <X size={15} /> Cancel this job
                  </button>
                )}

                {tool.id === "qr" && (
                  <button
                    type="button"
                    className="text-button qr-customize-cta"
                    style={{ marginTop: "10px", width: "100%" }}
                    onClick={() => {
                      let content = value.trim() || "https://masterfilepro.com"

                      if (
                        kind === "URL" &&
                        !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(content)
                      ) {
                        content = `https://${content}`
                      }

                      setRawQrPayload(content)

                      setShowQRStudio(true)
                    }}
                  >
                    <Sparkles size={15} /> Customize Design &amp; Colors (QR
                    Studio)
                  </button>
                )}
              </>
            )}
          </form>

          {/* --- RESULTS PANEL --- */}
          <section
            ref={resultPanelRef}
            tabIndex={-1}
            aria-labelledby="tool-result-heading"
            className={`panel result-panel ${
              tool.id === "qr" && kind === "Image / Photo Showcase"
                ? "lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:self-start lg:overflow-y-auto"
                : ""
            }`}
            aria-live="polite"
          >
            <div className="section-heading">
              <h2 id="tool-result-heading">Your result</h2>
              {status === "completed" &&
                (result || textOutput || imageTableRun || qr || ocrResult || extractedFiles.length > 0) && (
                <span className="live-badge">
                  <Check size={12} /> Ready
                </span>
              )}
            </div>

            {/* The OCR tool always fills textOutput, so without this exclusion the
                generic card below wins the branch and the recognition metrics, which are
                the one thing a scan has to report, never reach the screen. */}
            {textOutput && !(tool.id === "ocr" && ocrResult) ? (
              <div className="result-ready">
                {/* --- Tool-Specific Visual Cards --- */}
                {tool.id === "summarize" && aiSummarizeResult && (
                  <div
                    style={{
                      width: "100%",

                      padding: "12px 14px",

                      borderRadius: "8px",

                      background: "var(--card-bg, rgba(255,255,255,0.04))",

                      border: "1px solid var(--border)",

                      marginBottom: "12px",

                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",

                        justifyContent: "space-between",

                        alignItems: "center",

                        fontSize: "12px",

                        marginBottom: "6px",
                      }}
                    >
                      <span
                        style={{
                          padding: "3px 8px",

                          borderRadius: "6px",

                          background: "rgba(16, 185, 129, 0.15)",

                          color: "var(--ok-ink)",

                          fontWeight: 600,
                        }}
                      >
                        Reduced by {aiSummarizeResult.reductionPercentage}%
                      </span>
                      <span style={{ color: "var(--muted)", fontSize: "11px" }}>
                        {aiSummarizeResult.originalWordCount} →{" "}
                        {aiSummarizeResult.summaryWordCount} words (
                        {aiSummarizeResult.summarySentenceCount} sentences)
                      </span>
                    </div>
                    {aiSummarizeResult.keyThemes.length > 0 && (
                      <div
                        style={{
                          display: "flex",

                          gap: "6px",

                          flexWrap: "wrap",

                          marginTop: "6px",
                        }}
                      >
                        <span
                          style={{ fontSize: "11px", color: "var(--muted)" }}
                        >
                          Themes:
                        </span>
                        {aiSummarizeResult.keyThemes.map((theme, i) => (
                          <span
                            key={i}
                            style={{
                              fontSize: "11px",

                              padding: "2px 6px",

                              borderRadius: "4px",

                              background:
                                "var(--badge-bg, rgba(255,255,255,0.06))",
                            }}
                          >
                            {theme}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {tool.id === "rewrite" && aiRewriteResult && (
                  <div
                    style={{
                      width: "100%",

                      padding: "10px 14px",

                      borderRadius: "8px",

                      background: "var(--card-bg, rgba(255,255,255,0.04))",

                      border: "1px solid var(--border)",

                      marginBottom: "12px",

                      display: "flex",

                      justifyContent: "space-between",

                      alignItems: "center",

                      fontSize: "12px",
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>
                      Tone: {aiRewriteResult.tone}
                    </span>
                    <span style={{ color: "var(--muted)", fontSize: "11px" }}>
                      {aiRewriteResult.replacementsCount} adjustments ·{" "}
                      {aiRewriteResult.originalWordCount} →{" "}
                      {aiRewriteResult.newWordCount} words
                    </span>
                  </div>
                )}

                {tool.id === "translate" && aiTranslationResult && (
                  <div
                    style={{
                      width: "100%",

                      padding: "10px 14px",

                      borderRadius: "8px",

                      background: "var(--card-bg, rgba(255,255,255,0.04))",

                      border: "1px solid var(--border)",

                      marginBottom: "12px",

                      display: "flex",

                      justifyContent: "space-between",

                      alignItems: "center",

                      fontSize: "12px",
                    }}
                  >
                    <span style={{ fontWeight: 600 }}>
                      {aiTranslationResult.sourceLanguage} →{" "}
                      {aiTranslationResult.targetLanguage}
                    </span>
                    <span style={{ color: "var(--muted)", fontSize: "11px" }}>
                      {aiTranslationResult.coveragePercentage}% matched ·{" "}
                      {aiTranslationResult.wordCount} words
                    </span>
                  </div>
                )}

                {tool.id === "sentiment" && aiSentimentResult && (
                  <div
                    style={{
                      width: "100%",

                      padding: "14px",

                      borderRadius: "8px",

                      background: "var(--card-bg, rgba(255,255,255,0.04))",

                      border: "1px solid var(--border)",

                      marginBottom: "12px",

                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",

                        justifyContent: "space-between",

                        alignItems: "center",

                        marginBottom: "8px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "13px",

                          fontWeight: 700,

                          padding: "3px 10px",

                          borderRadius: "12px",

                          background:
                            aiSentimentResult.polarity === "Positive"
                              ? "rgba(16, 185, 129, 0.2)"
                              : aiSentimentResult.polarity === "Negative"
                                ? "rgba(239, 68, 68, 0.2)"
                                : "rgba(107, 114, 128, 0.2)",

                          color:
                            aiSentimentResult.polarity === "Positive"
                              ? "#10b981"
                              : aiSentimentResult.polarity === "Negative"
                                ? "#ef4444"
                                : "#9ca3af",
                        }}
                      >
                        {aiSentimentResult.polarity.toUpperCase()} (
                        {aiSentimentResult.compound.toFixed(2)})
                      </span>
                      <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                        {aiSentimentResult.mood}
                      </span>
                    </div>

                    {/* Horizontal Valence Gauge (-1.00 to +1.00) */}
                    <div
                      style={{
                        position: "relative",

                        height: "8px",

                        background:
                          "linear-gradient(to right, #ef4444, #9ca3af, #10b981)",

                        borderRadius: "4px",

                        margin: "14px 0 6px",
                      }}
                    >
                      <div
                        style={{
                          position: "absolute",

                          top: "-4px",

                          left: `${Math.max(2, Math.min(98, ((aiSentimentResult.compound + 1) / 2) * 100))}%`,

                          width: "16px",

                          height: "16px",

                          borderRadius: "50%",

                          background: "#fff",

                          border: "2px solid #0f172a",

                          transform: "translateX(-50%)",

                          boxShadow: "0 2px 4px rgba(0,0,0,0.3)",
                        }}
                      />
                    </div>
                    <div
                      style={{
                        display: "flex",

                        justifyContent: "space-between",

                        fontSize: "10px",

                        color: "var(--muted)",
                      }}
                    >
                      <span>-1.00 (Negative)</span>
                      <span>0.00 (Neutral)</span>
                      <span>+1.00 (Positive)</span>
                    </div>

                    {/* Breakdown Stats */}
                    {aiSentimentResult.breakdown && (
                      <div
                        style={{
                          display: "flex",

                          justifyContent: "space-between",

                          fontSize: "11px",

                          color: "var(--muted)",

                          marginTop: "8px",

                          paddingTop: "8px",

                          borderTop: "1px solid var(--border)",
                        }}
                      >
                        <span>
                          Positive: {aiSentimentResult.breakdown.positive}%
                        </span>
                        <span>
                          Neutral: {aiSentimentResult.breakdown.neutral}%
                        </span>
                        <span>
                          Negative: {aiSentimentResult.breakdown.negative}%
                        </span>
                        <span>Confidence: {aiSentimentResult.confidence}%</span>
                      </div>
                    )}
                  </div>
                )}

                {tool.id === "keywords" && aiKeywordResult && (
                  <div
                    style={{
                      width: "100%",

                      padding: "12px",

                      borderRadius: "8px",

                      background: "var(--card-bg, rgba(255,255,255,0.04))",

                      border: "1px solid var(--border)",

                      marginBottom: "12px",

                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",

                        gap: "12px",

                        fontSize: "11px",

                        color: "var(--muted)",

                        marginBottom: "8px",
                      }}
                    >
                      <span>Words: {aiKeywordResult.totalWords}</span>
                      <span>•</span>
                      <span>
                        Reading Time: ~{aiKeywordResult.readingTimeMinutes} min
                      </span>
                      <span>•</span>
                      <span>Diversity: {aiKeywordResult.lexicalDiversity}</span>
                    </div>
                    <div
                      style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}
                    >
                      {aiKeywordResult.keywords.map((k) => (
                        <span
                          key={k.rank + k.term}
                          style={{
                            fontSize: "11px",

                            padding: "3px 8px",

                            borderRadius: "6px",

                            background:
                              "var(--badge-bg, rgba(59, 130, 246, 0.15))",

                            color: "var(--info-ink)",

                            fontWeight: 500,
                          }}
                        >
                          #{k.rank} {k.term} ({k.frequency}x)
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {tool.id === "ask" && aiAskResult && (
                  <div
                    style={{
                      width: "100%",

                      padding: "14px",

                      borderRadius: "8px",

                      background: "var(--card-bg, rgba(59, 130, 246, 0.08))",

                      border: "1px solid var(--primary, #3b82f6)",

                      marginBottom: "12px",

                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",

                        justifyContent: "space-between",

                        alignItems: "center",

                        marginBottom: "6px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: "11px",

                          fontWeight: 700,

                          textTransform: "uppercase",

                          letterSpacing: "0.5px",

                          color: "var(--info-ink)",
                        }}
                      >
                        Direct Answer • Confidence:{" "}
                        {aiAskResult.confidenceScore}% (
                        {aiAskResult.confidenceRating})
                      </span>
                    </div>
                    <div
                      style={{
                        fontSize: "13px",

                        fontWeight: 600,

                        lineHeight: "1.5",

                        marginBottom: "8px",
                      }}
                    >
                      "{aiAskResult.primaryAnswer}"
                    </div>
                    {aiAskResult.topPassages && aiAskResult.topPassages[0] && (
                      <div
                        style={{
                          marginTop: "8px",

                          paddingTop: "8px",

                          borderTop: "1px solid rgba(59, 130, 246, 0.2)",

                          fontSize: "11px",

                          color: "var(--muted)",
                        }}
                      >
                        <span style={{ fontWeight: 600 }}>
                          Source Citation (Passage{" "}
                          {aiAskResult.topPassages[0].paragraphNumber}):{" "}
                        </span>
                        <span>"{aiAskResult.topPassages[0].text}"</span>
                        {aiAskResult.topPassages[0].matchedTerms.length > 0 && (
                          <div
                            style={{
                              marginTop: "4px",

                              display: "flex",

                              gap: "4px",

                              flexWrap: "wrap",
                            }}
                          >
                            <span style={{ fontSize: "10px" }}>Key Terms:</span>
                            {aiAskResult.topPassages[0].matchedTerms.map(
                              (term, i) => (
                                <span
                                  key={i}
                                  style={{
                                    fontSize: "10px",

                                    padding: "1px 5px",

                                    borderRadius: "4px",

                                    background: "rgba(59, 130, 246, 0.15)",
                                  }}
                                >
                                  {term}
                                </span>
                              ),
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {tool.id === "compare" && aiCompareResult && (
                  <div
                    style={{
                      width: "100%",

                      padding: "12px 14px",

                      borderRadius: "8px",

                      background: "var(--card-bg, rgba(255,255,255,0.04))",

                      border: "1px solid var(--border)",

                      marginBottom: "12px",

                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",

                        justifyContent: "space-between",

                        alignItems: "center",

                        fontSize: "12px",
                      }}
                    >
                      <span
                        style={{
                          padding: "3px 8px",

                          borderRadius: "6px",

                          background:
                            aiCompareResult.stats.similarityPercentage >= 80
                              ? "rgba(16, 185, 129, 0.15)"
                              : aiCompareResult.stats.similarityPercentage >= 40
                                ? "rgba(245, 158, 11, 0.15)"
                                : "rgba(239, 68, 68, 0.15)",

                          color:
                            aiCompareResult.stats.similarityPercentage >= 80
                              ? "#10b981"
                              : aiCompareResult.stats.similarityPercentage >= 40
                                ? "#f59e0b"
                                : "#ef4444",

                          fontWeight: 600,
                        }}
                      >
                        {aiCompareResult.stats.similarityPercentage}% Similarity
                      </span>
                      <div
                        style={{
                          display: "flex",

                          gap: "10px",

                          fontSize: "11px",
                        }}
                      >
                        <span
                          style={{ color: "var(--ok-ink)", fontWeight: 600 }}
                        >
                          +{aiCompareResult.stats.additions} Additions
                        </span>
                        <span
                          style={{
                            color: "var(--danger-ink)",
                            fontWeight: 600,
                          }}
                        >
                          -{aiCompareResult.stats.deletions} Deletions
                        </span>
                        <span style={{ color: "var(--muted)" }}>
                          ={aiCompareResult.stats.unchanged} Unchanged
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {tool.id === "email" && aiEmailResult && (
                  <div
                    style={{
                      width: "100%",

                      padding: "12px 14px",

                      borderRadius: "8px",

                      background: "var(--card-bg, rgba(255,255,255,0.04))",

                      border: "1px solid var(--border)",

                      marginBottom: "12px",

                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",

                        justifyContent: "space-between",

                        alignItems: "center",

                        marginBottom: "6px",

                        fontSize: "12px",
                      }}
                    >
                      <span style={{ fontWeight: 600, color: "var(--muted)" }}>
                        To: {aiEmailResult.recipient}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(aiEmailResult.subject)

                          notify("Subject copied to clipboard!", "success")
                        }}
                        style={{
                          fontSize: "11px",

                          padding: "2px 8px",

                          borderRadius: "4px",

                          border: "1px solid var(--border)",

                          background: "var(--badge-bg)",

                          cursor: "pointer",
                        }}
                      >
                        Copy Subject
                      </button>
                    </div>
                    <div style={{ fontSize: "13px", fontWeight: 600 }}>
                      Subject: {aiEmailResult.subject}
                    </div>
                  </div>
                )}

                {tool.id === "grammar-check" && aiGrammarResult && (
                  <AiInsightCard
                    label="Clarity score"
                    metric={`${aiGrammarResult.score}/100`}
                    chips={
                      aiGrammarResult.issueCount
                        ? [
                            `${aiGrammarResult.issueCount} spots to fix`,
                            `${aiGrammarResult.issues.length} issue types`,
                            `${aiGrammarResult.averageSentenceWords} words/sentence`,
                          ]
                        : [
                            "No issues found",
                            `${aiGrammarResult.wordCount} words checked`,
                          ]
                    }
                  />
                )}

                {tool.id === "tone-checker" && aiToneResult && (
                  <AiInsightCard
                    label="Dominant tone"
                    metric={aiToneResult.dominantTone}
                    chips={aiToneResult.scores
                      .slice(0, 3)
                      .map((tone) => `${tone.tone} ${tone.score}%`)}
                  />
                )}

                {tool.id === "subject-lines" && aiSubjectResult && (
                  <AiInsightCard
                    label="Recommended subject"
                    metric={aiSubjectResult.bestPick || "No ideas yet"}
                    chips={[
                      `${aiSubjectResult.subjects.length} options`,
                      `${aiSubjectResult.messageType}`,
                      ...(aiSubjectResult.recipient
                        ? [`For ${aiSubjectResult.recipient}`]
                        : []),
                    ]}
                  />
                )}

                {tool.id === "blog-outline" && aiOutlineResult && (
                  <AiInsightCard
                    label="Working outline"
                    metric={`${aiOutlineResult.titles.length} title ideas`}
                    chips={[
                      `${aiOutlineResult.outline.length} sections`,
                      `~${aiOutlineResult.targetWords.toLocaleString("en-US")} words`,
                      `${aiOutlineResult.keywords.length} keywords`,
                    ]}
                  />
                )}

                {tool.id === "study-guide" && studyGuideResult && (
                  <AiInsightCard
                    label="Study guide"
                    metric={`${studyGuideResult.keyConcepts.length} key concepts`}
                    chips={[
                      `${studyGuideResult.sections.length} sections`,
                      `${studyGuideResult.takeaways.length} takeaways`,
                    ]}
                  />
                )}

                {tool.id === "flashcards" && flashcardsResult && (
                  <AiInsightCard
                    label="Flashcards"
                    metric={`${flashcardsResult.cards.length} cards`}
                    chips={["Review front and back", "Generated locally"]}
                  />
                )}

                {tool.id === "quiz" && quizResult && (
                  <AiInsightCard
                    label="Quiz"
                    metric={`${quizResult.questions.length} questions`}
                    chips={["Practice mode", "Answers included"]}
                  />
                )}

                {tool.id === "mind-map" && mindMapResult && (
                  <AiInsightCard
                    label="Mind map"
                    metric={`${mindMapResult.root.children.length} branches`}
                    chips={["Concept map", "Generated from your text"]}
                  />
                )}

                {tool.id === "video-summary" && videoSummaryResult && (
                  <AiInsightCard
                    label="Video summary"
                    metric={`${videoSummaryResult.keyMoments.length} key moments`}
                    chips={["Quick recap", "Paste transcript for best results"]}
                  />
                )}

                {tool.id === "pdf-space" && spaceAnswerResult && (
                  <AiInsightCard
                    label="Space answer"
                    metric={`${spaceAnswerResult.citations.length} source${spaceAnswerResult.citations.length === 1 ? "" : "s"}`}
                    chips={["Grounded in your files", "Local answer"]}
                  />
                )}

                {tool.id === "student-space" && studentSpaceResult && (
                  <AiInsightCard
                    label="Student Space"
                    metric={`${studentSpaceResult.flashcards.cards.length} flashcards`}
                    chips={[
                      `${studentSpaceResult.quiz.questions.length} quiz questions`,
                      `${studentSpaceResult.guide.keyConcepts.length} key concepts`,
                    ]}
                  />
                )}

                {/* Standard Full Formatted Output Block */}
                <div
                  style={{
                    textAlign: "left",

                    width: "100%",

                    maxHeight: "360px",

                    overflowY: "auto",

                    background: "var(--bg)",

                    padding: "16px",

                    borderRadius: "8px",

                    border: "1px solid var(--border)",

                    whiteSpace: "pre-wrap",

                    fontFamily: "inherit",

                    fontSize: "12px",

                    lineHeight: "1.7",
                  }}
                >
                  {textOutput}
                </div>
                <div
                  style={{
                    display: "flex",

                    gap: "10px",

                    marginTop: "14px",

                    width: "100%",
                  }}
                >
                  <button
                    type="button"
                    className="primary"
                    style={{ flex: 1 }}
                    onClick={() => {
                      navigator.clipboard?.writeText(textOutput)

                      notify("Copied to clipboard!", "success")
                    }}
                  >
                    <Copy size={16} /> Copy Text
                  </button>
                  <button
                    type="button"
                    className="primary"
                    style={{ flex: 1 }}
                    onClick={() => {
                      const blob = new Blob([textOutput], {
                        type: "text/plain;charset=utf-8",
                      })

                      trackToolEvent("download_started", tool.id)
                      download({ name: `${tool.id}-output.txt`, blob })

                      notify("Text file download started.", "success")
                    }}
                  >
                    <Download size={16} /> Download
                  </button>
                  {tool.id === "qr-scanner" && /^https?:\/\//i.test(textOutput.trim()) && (
                    <a
                      href={textOutput.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="primary"
                      style={{ flex: 1, textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px" }}
                    >
                      <ExternalLink size={16} /> Open Link
                    </a>
                  )}
                </div>
              </div>
            ) : qr ? (
              <div
                style={{
                  display: "flex",

                  flexDirection: "column",

                  alignItems: "center",

                  width: "100%",
                }}
              >
                {tool.id === "qr" && kind === "Image / Photo Showcase" && (
                  <div
                    style={{
                      display: "flex",

                      alignItems: "center",

                      gap: "6px",

                      marginBottom: "16px",

                      background: "var(--surface)",

                      border: "1px solid var(--border)",

                      padding: "4px",

                      borderRadius: "10px",
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setShowcaseResultTab("qr")}
                      style={{
                        padding: "6px 14px",

                        borderRadius: "8px",

                        fontSize: "12px",

                        fontWeight: 600,

                        background:
                          showcaseResultTab === "qr"
                            ? "var(--accent)"
                            : "transparent",

                        color:
                          showcaseResultTab === "qr"
                            ? "#ffffff"
                            : "var(--muted)",

                        border: "none",

                        cursor: "pointer",

                        display: "inline-flex",

                        alignItems: "center",

                        gap: "6px",
                      }}
                    >
                      <QrCode size={14} /> Generated QR
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowcaseResultTab("preview")}
                      style={{
                        padding: "6px 14px",

                        borderRadius: "8px",

                        fontSize: "12px",

                        fontWeight: 600,

                        background:
                          showcaseResultTab === "preview"
                            ? "var(--accent)"
                            : "transparent",

                        color:
                          showcaseResultTab === "preview"
                            ? "#ffffff"
                            : "var(--muted)",

                        border: "none",

                        cursor: "pointer",

                        display: "inline-flex",

                        alignItems: "center",

                        gap: "6px",
                      }}
                    >
                      <Smartphone size={14} /> Mobile Landing Page
                    </button>
                  </div>
                )}

                {tool.id === "qr" &&
                kind === "Image / Photo Showcase" &&
                showcaseResultTab === "preview" ? (
                  <div className="w-full flex flex-col items-center">
                    <ShowcaseMobileMockup {...showcasePreviewData} />
                    <div
                      style={{
                        marginTop: "14px",
                        display: "flex",
                        gap: "8px",
                        flexWrap: "wrap",
                        justifyContent: "center",
                      }}
                    >
                      <button
                        type="button"
                        className="secondary"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "8px",
                          fontSize: "12px",
                        }}
                        onClick={() => setShowcaseResultTab("qr")}
                      >
                        <QrCode size={14} /> Back to QR Code
                      </button>
                      <button
                        type="button"
                        className="text-button qr-customize-cta"
                        onClick={() => {
                          setShowcaseResultTab("qr")
                          setShowQRStudio(true)
                        }}
                      >
                        <Sparkles size={14} /> Customize QR Design
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <img
                      className="qr-result"
                      src={qr}
                      alt="Generated QR code"
                    />
                    {isHostedShowcaseQr && (
                      <div className="qr-lifetime-card is-hosted">
                        <span className="qr-lifetime-icon" aria-hidden="true">
                          <Clock3 size={18} />
                        </span>
                        <div>
                          <strong>Hosted page: 30 days</strong>
                          <p>
                            The QR symbol keeps working, but its hosted showcase
                            expires 30 days after creation. For a permanent
                            destination, use a URL QR pointing to a page you
                            control.
                          </p>
                        </div>
                      </div>
                    )}
                    <div
                      style={{
                        display: "flex",

                        flexWrap: "wrap",

                        gap: "10px",

                        justifyContent: "center",

                        marginTop: "16px",

                        width: "100%",
                      }}
                    >
                      <a
                        className="primary"
                        href={qr}
                        download="masterfilepro-qr.png"
                      >
                        <Download size={16} /> Download PNG
                      </a>
                      <button
                        type="button"
                        className="secondary"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "8px",
                          padding: "12px 17px",
                          border: "1px solid var(--border)",
                          borderRadius: "6px",
                          background: "var(--surface)",
                          color: "var(--text)",
                          fontSize: "12px",
                          fontWeight: 600,
                        }}
                        onClick={() => setShowQRPrint(true)}
                      >
                        <Printer size={16} /> A4 Print Preview
                      </button>
                      {(tool.id === "qr-vcard" || tool.id === "qr-event") && (
                        <button
                          type="button"
                          className="text-button qr-customize-cta"
                          onClick={() => setShowQRStudio(true)}
                        >
                          <Sparkles size={16} /> Customize design
                        </button>
                      )}
                      {tool.id === "qr-vcard" && result && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => handleDownload(result)}
                        >
                          <Download size={16} /> Download vCard
                        </button>
                      )}
                      {tool.id === "qr-event" && result && (
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => handleDownload(result)}
                        >
                          <Download size={16} /> Download Calendar (.ics)
                        </button>
                      )}
                      {isHostedShowcaseQr && (
                        <button
                          type="button"
                          className="secondary"
                          style={{
                            display: "inline-flex",

                            alignItems: "center",

                            gap: "8px",
                          }}
                          onClick={() =>
                            window.open(rawQrPayload, "_blank", "noopener,noreferrer")
                          }
                        >
                          <Eye size={16} /> Open Showcase
                        </button>
                      )}
                      <button
                        type="button"
                        className="text-button qr-customize-cta"
                        onClick={() => {
                          let content =
                            rawQrPayload ||
                            value.trim() ||
                            "https://masterfilepro.com"

                          if (
                            kind === "URL" &&
                            !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(content)
                          ) {
                            content = `https://${content}`
                          }

                          setRawQrPayload(content)

                          setShowQRStudio(true)
                        }}
                      >
                        <Sparkles size={16} /> Customize QR Code
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : tool.id === "ocr" && (ocrResult || (result && textOutput)) ? (
              <div
                className="result-ready"
                style={{ width: "100%", textAlign: "left" }}
              >
                <div
                  style={{
                    display: "flex",

                    justifyContent: "space-between",

                    alignItems: "center",

                    marginBottom: "12px",
                  }}
                >
                  <span
                    style={{
                      padding: "4px 8px",

                      borderRadius: "6px",

                      background: "rgba(16, 185, 129, 0.15)",

                      border: "1px solid rgba(16, 185, 129, 0.3)",

                      color: "var(--ok-ink)",

                      fontSize: "12px",

                      fontWeight: 600,
                    }}
                  >
                    {ocrResult?.confidence == null
                      ? ocrResult?.sourceType || "optical scan"
                      : `${Math.round(ocrResult.confidence * 100)}% Confidence · ${ocrResult.sourceType || "optical scan"}`}
                  </span>
                  <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                    {ocrResult?.wordCount ??
                      textOutput.split(/\s+/).filter(Boolean).length}{" "}
                    words · {ocrResult?.characterCount ?? textOutput.length}{" "}
                    characters
                  </span>
                </div>
                <textarea
                  aria-label="Recognized text"
                  rows={10}
                  style={{
                    width: "100%",

                    fontFamily: "monospace",

                    fontSize: "13px",

                    lineHeight: "1.5",

                    padding: "10px",

                    borderRadius: "6px",

                    background: "rgba(0, 0, 0, 0.2)",

                    border: "1px solid var(--border)",

                    color: "var(--text)",

                    resize: "vertical",
                  }}
                  value={textOutput}
                  onChange={(e) => setTextOutput(e.target.value)}
                />
                <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
                  <button
                    type="button"
                    style={{ flex: 1, padding: "8px 12px", fontSize: "13px" }}
                    onClick={() => {
                      if (navigator.clipboard) {
                        navigator.clipboard.writeText(textOutput)

                        setCopiedText(true)

                        notify.success("OCR text copied to clipboard.")

                        setTimeout(() => setCopiedText(false), 2000)
                      }
                    }}
                  >
                    <Copy size={16} /> {copiedText ? "Copied!" : "Copy Text"}
                  </button>
                  {result && (
                    <button
                      type="button"
                      className="primary"
                      style={{ flex: 1, padding: "8px 12px", fontSize: "13px" }}
                      onClick={() => {
                        trackToolEvent("download_started", tool.id)
                        download(result)
                      }}
                    >
                      <Download size={16} /> Download TXT
                    </button>
                  )}
                </div>
              </div>
            ) : tool.id === "zip" &&
              zipMode === "extract" &&
              extractedFiles.length > 0 ? (
              <div className="result-ready" style={{ width: "100%" }}>
                <h3>Extracted Archive ({extractedFiles.length} files)</h3>
                <div
                  className="file-list"
                  style={{ width: "100%", marginTop: "12px" }}
                >
                  {extractedFiles.map((item, idx) => (
                    <div
                      className="file-row"
                      key={`${item.name}-${idx}`}
                      style={{
                        display: "flex",

                        justifyContent: "space-between",

                        alignItems: "center",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",

                          alignItems: "center",

                          gap: "8px",
                        }}
                      >
                        <FileText size={18} />
                        <span>
                          {item.name}
                          <small>{(item.size / 1024).toFixed(1)} KB</small>
                        </span>
                      </div>
                      <button
                        type="button"
                        style={{ padding: "4px 8px", fontSize: "11px" }}
                        onClick={() => {
                          trackToolEvent("download_started", tool.id)
                          download({
                            name: item.name.split("/").pop() || item.name,

                            blob: item.blob,
                          })
                        }}
                      >
                        <Download size={12} /> Save
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : tool.id === "image-to-excel" && imageTableRun ? (
              <div style={{ width: "100%" }}>
                <ImageTablePreview
                  table={imageTableRun.table}
                  assessment={imageTableRun.assessment}
                  sourceFile={imageTableRun.sourceFile}
                  source={imageTableRun.source}
                  needsCloud={imageTableRun.needsCloud}
                  signedIn={Boolean(currentUser)}
                  cloudBusy={imageTableCloudBusy}
                  cloudError={imageTableCloudError}
                  onChange={(table) =>
                    setImageTableRun((current) =>
                      current
                        ? { ...current, table, assessment: assessImageTable(table) }
                        : current,
                    )
                  }
                  onCloud={handleImageTableCloud}
                  onSignIn={() => navigate?.("sign-in")}
                  onExport={handleImageTableExport}
                  exporting={imageTableExporting}
                />
              </div>
            ) : result ? (
              <div className="result-ready result-ready-celebrate">
                <svg
                  className="result-done-mark"
                  viewBox="0 0 44 44"
                  role="img"
                  aria-label="Job complete"
                >
                  <circle cx="22" cy="22" r="20" />
                  <path d="M13 22.5l6 6 12-13" />
                </svg>

                <div className="result-celebrate-text">
                  <span className="result-celebrate-eyebrow">
                    <span className="celebrate-status-dot" /> Completed
                  </span>
                  <h3 className="result-celebrate-heading">
                    {tool.id === "compress" && result.savedPercentage
                      ? `${result.savedPercentage}% smaller`
                      : result.pieces?.length
                        ? `${result.pieces.length} files`
                        : result.pageCount
                          ? `${result.pageCount} page${
                              result.pageCount === 1 ? "" : "s"
                            }${
                              (result.breakdown?.length || 0) > 1
                                ? ` from ${result.breakdown?.length} documents`
                                : ""
                            }`
                          : "Output ready"}
                  </h3>
                  <div className="result-file-meta-pill">
                    <FileText size={14} />
                    <span className="result-filename" title={result.name}>
                      {result.name}
                    </span>
                    <span className="result-filesize">
                      {(result.blob.size / 1024).toFixed(1)} KB
                    </span>
                  </div>
                </div>

                {tool.id === "word-to-pdf" && result.usedLocalFallback && (
                  <div
                    role="status"
                    style={{
                      display: "flex",

                      alignItems: "flex-start",

                      gap: "10px",

                      width: "100%",

                      marginTop: "14px",

                      padding: "12px 14px",

                      textAlign: "left",

                      borderRadius: "9px",

                      border: "1px solid rgba(234, 179, 8, 0.45)",

                      background: "rgba(234, 179, 8, 0.09)",
                    }}
                  >
                    <TriangleAlert
                      size={18}
                      aria-hidden="true"
                      style={{
                        flexShrink: 0,

                        marginTop: "1px",

                        color: "#d9a520",
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <strong
                        style={{
                          display: "block",

                          fontSize: "13.5px",

                          fontWeight: 650,

                          color: "var(--text)",
                        }}
                      >
                        Original fonts weren’t kept
                      </strong>
                      <p
                        style={{
                          marginTop: "4px",

                          fontSize: "12.5px",

                          lineHeight: 1.65,

                          color: "var(--muted)",
                        }}
                      >
                        Cloud Office conversion wasn’t available, so this PDF was
                        rebuilt in your browser using standard fonts only
                        (Helvetica, Times or Courier). Sign in with a verified
                        email to convert again with the cloud engine and keep the
                        font family from your document.
                      </p>
                    </div>
                  </div>
                )}

                {result.pieces && result.pieces.length > 1 && (
                  <div
                    style={{
                      width: "100%",

                      margin: "12px 0",

                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",

                        alignItems: "center",

                        justifyContent: "space-between",

                        marginBottom: "8px",
                      }}
                    >
                      <strong style={{ fontSize: "13px" }}>
                        Split Parts ({result.pieces.length} files)
                      </strong>
                      <span
                        style={{
                          fontSize: "11px",

                          color: "var(--muted)",
                        }}
                      >
                        Download parts individually or as combined
                      </span>
                    </div>
                    <div
                      className="file-list"
                      style={{
                        maxHeight: "220px",

                        overflowY: "auto",

                        border: "1px solid var(--border)",

                        borderRadius: "8px",

                        padding: "4px 10px",

                        background: "var(--bg)",
                      }}
                    >
                      {result.pieces.map((piece, pIdx) => (
                        <div
                          className="file-row"
                          key={`${piece.name}-${pIdx}`}
                          style={{
                            display: "flex",

                            alignItems: "center",

                            justifyContent: "space-between",

                            padding: "8px 0",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",

                              alignItems: "center",

                              gap: "8px",

                              minWidth: 0,
                            }}
                          >
                            <FileText size={16} />
                            <span
                              style={{
                                fontSize: "12px",

                                overflow: "hidden",

                                textOverflow: "ellipsis",

                                whiteSpace: "nowrap",
                              }}
                            >
                              {piece.name}
                              <small
                                style={{
                                  display: "block",

                                  fontSize: "10px",

                                  color: "var(--muted)",
                                }}
                              >
                                {piece.label || `Part ${pIdx + 1}`} ·{" "}
                                {(piece.blob.size / 1024).toFixed(1)} KB
                              </small>
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              trackToolEvent("download_started", tool.id)
                              download(piece)
                            }}
                            style={{
                              padding: "4px 8px",

                              fontSize: "11px",

                              borderRadius: "4px",

                              border: "1px solid var(--border)",

                              background: "var(--surface)",

                              cursor: "pointer",

                              display: "flex",

                              alignItems: "center",

                              gap: "4px",

                              flexShrink: 0,
                            }}
                          >
                            <Download size={12} /> Save
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Where the document actually went. A cloud failover is only visible
                    in the network log, so name the engine instead of implying privacy. */}
                {result && status === "completed" && (
                  <p className="processing-location-note">
                    {engineRun && engineRun.provider !== "local"
                      ? `Processed by ${engineRun.name}. Your document was uploaded to their servers for this job.`
                      : "Processed on this device. Nothing was uploaded."}
                  </p>
                )}

                {pipelineMetrics ? (
                  <div
                    className="pipeline-stats-badge"
                    style={{
                      marginBottom: "12px",

                      padding: "10px 14px",

                      borderRadius: "8px",

                      background: "rgba(16, 185, 129, 0.1)",

                      border: "1px solid rgba(16, 185, 129, 0.25)",

                      color: "var(--text)",

                      fontSize: "12px",

                      textAlign: "left",

                      width: "100%",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",

                        justifyContent: "space-between",

                        marginBottom: "4px",
                      }}
                    >
                      <strong style={{ color: "var(--ok-ink)" }}>
                        Pipeline Complete
                      </strong>
                      <span style={{ fontWeight: 700, color: "var(--ok-ink)" }}>
                        Saved {pipelineMetrics.savedPercentage}%
                      </span>
                    </div>
                    <div
                      style={{
                        display: "flex",

                        gap: "8px",

                        color: "var(--muted)",

                        fontSize: "11px",
                      }}
                    >
                      <span>
                        Original:{" "}
                        {(pipelineMetrics.originalSize / 1024).toFixed(1)} KB
                      </span>
                      {pipelineMetrics.intermediateSize && (
                        <>
                          <span>&rarr;</span>
                          <span>
                            Stage 1:{" "}
                            {(pipelineMetrics.intermediateSize / 1024).toFixed(
                              1,
                            )}{" "}
                            KB
                          </span>
                        </>
                      )}
                      <span>&rarr;</span>
                      <strong style={{ color: "var(--text)" }}>
                        Final: {(pipelineMetrics.finalSize / 1024).toFixed(1)}{" "}
                        KB
                      </strong>
                    </div>
                  </div>
                ) : tool.id === "compress" && files[0] ? (
                  <div className="compress-results-card">
                    {result.savedPercentage && result.savedPercentage > 0 ? (
                      <>
                        <div className="compress-metrics-row">
                          <span>Original</span>

                          <strong>{(files[0].size / 1024).toFixed(1)} KB</strong>
                        </div>

                        <div className="compress-metrics-row">
                          <span>Compressed</span>

                          <strong>
                            {(result.blob.size / 1024).toFixed(1)} KB
                          </strong>
                        </div>

                        <div className="compress-metrics-row saved">
                          <span>Saved</span>

                          <strong>
                            {((files[0].size - result.blob.size) / 1024).toFixed(
                              1,
                            )}{" "}
                            KB
                          </strong>
                        </div>
                      </>
                    ) : (
                      <div className="compress-already-optimal">
                        <Check size={18} className="compress-optimal-icon" />
                        <div>
                          <strong>No further reduction found</strong>
                          <p>
                            Output is{" "}
                            {(result.blob.size / 1024).toFixed(1)} KB, against an
                            input of {(files[0].size / 1024).toFixed(1)} KB.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}
                {(tool.id === "merge-pdf" || tool.id === "merge-word") && result.breakdown && (
                  <div
                    style={{
                      width: "100%",

                      margin: "12px 0",

                      padding: "10px 12px",

                      background: "rgba(99, 102, 241, 0.08)",

                      border: "1px solid rgba(99, 102, 241, 0.2)",

                      borderRadius: "8px",

                      textAlign: "left",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: "6px",
                      }}
                    >
                      <strong
                        style={{
                          fontSize: "12px",
                          color: "var(--accent-text)",
                        }}
                      >
                        Merged {result.pageCount ?? 0} Pages from{" "}
                        {result.breakdown.length} Documents
                      </strong>
                    </div>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "4px",
                      }}
                    >
                      {result.breakdown.map((item, bIdx) => (
                        <div
                          key={bIdx}
                          style={{
                            fontSize: "11px",
                            display: "flex",
                            justifyContent: "space-between",
                            color: "var(--muted)",
                          }}
                        >
                          <span
                            style={{
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              maxWidth: "200px",
                            }}
                          >
                            #{bIdx + 1} {item.name}
                          </span>
                          <span>
                            {item.pageCount} page
                            {item.pageCount !== 1 ? "s" : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(tool.id === "merge-pdf" ||
                  tool.id === "merge-word" ||
                  tool.id === "merge-compress") &&
                result.skipped?.length ? (
                  <div
                    style={{
                      width: "100%",

                      margin: "12px 0",

                      padding: "10px 12px",

                      background: "rgba(245, 158, 11, 0.1)",

                      border: "1px solid rgba(245, 158, 11, 0.3)",

                      borderRadius: "8px",

                      textAlign: "left",
                    }}
                  >
                    <strong
                      style={{
                        fontSize: "12px",
                        color: "var(--warning, #b45309)",
                      }}
                    >
                      {result.skipped.length} file
                      {result.skipped.length !== 1 ? "s" : ""} skipped
                    </strong>
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "4px",
                        marginTop: "6px",
                      }}
                    >
                      {result.skipped.map((item, sIdx) => (
                        <div
                          key={sIdx}
                          style={{
                            fontSize: "11px",
                            color: "var(--muted)",
                          }}
                        >
                          <span style={{ fontWeight: 600 }}>{item.name}</span>
                          {" — "}
                          {item.reason}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* PDF to Word Extracted Text Preview card */}
                {tool.id === "pdf-to-word" &&
                  (result.extractedText || result.previewSnippet) && (
                    <div
                      className="word-preview-box"
                      style={{
                        margin: "16px 0",

                        padding: "16px",

                        borderRadius: "12px",

                        background: "var(--card-bg, rgba(255, 255, 255, 0.7))",

                        border: "1px solid var(--border)",

                        textAlign: "left",

                        width: "100%",

                        maxWidth: "540px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",

                          alignItems: "center",

                          justifyContent: "space-between",

                          marginBottom: "10px",

                          paddingBottom: "8px",

                          borderBottom: "1px solid var(--border)",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                          }}
                        >
                          <FileText size={16} className="text-primary" />
                          <span style={{ fontWeight: 600, fontSize: "13px" }}>
                            Word Content Preview
                          </span>
                          {result.pageCount && (
                            <span
                              style={{
                                fontSize: "11px",

                                padding: "2px 6px",

                                borderRadius: "4px",

                                background: "rgba(99, 102, 241, 0.1)",

                                color: "var(--info-ink)",
                              }}
                            >
                              {result.pageCount} Page
                              {result.pageCount !== 1 ? "s" : ""}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          className="text-button"
                          style={{
                            display: "inline-flex",

                            alignItems: "center",

                            gap: "4px",

                            fontSize: "12px",

                            padding: "4px 8px",

                            borderRadius: "6px",

                            border: "1px solid var(--border)",

                            background: "var(--surface)",

                            cursor: "pointer",
                          }}
                          onClick={() => {
                            if (result.extractedText) {
                              navigator.clipboard.writeText(
                                result.extractedText,
                              )

                              notify(
                                "Document text copied to clipboard!",
                                "success",
                              )
                            }
                          }}
                        >
                          <Copy size={13} /> Copy Text
                        </button>
                      </div>
                      <div
                        style={{
                          maxHeight: "180px",

                          overflowY: "auto",

                          fontSize: "13px",

                          lineHeight: "1.6",

                          color: "var(--foreground)",

                          whiteSpace: "pre-wrap",

                          padding: "8px 12px",

                          background: "var(--surface)",

                          borderRadius: "8px",

                          border: "1px solid var(--border)",

                          fontFamily: "inherit",
                        }}
                      >
                        {result.extractedText || result.previewSnippet}
                      </div>
                    </div>
                  )}

                {/* Converted Data & Script Preview card for EDI, CSV, and Batch tools */}
                {(tool.id === "edi-convert" ||
                  tool.id === "csv-convert" ||
                  tool.id === "batch-convert") &&
                  result.extractedText && (
                    <div
                      className="code-preview-box"
                      style={{
                        margin: "16px 0",

                        padding: "16px",

                        borderRadius: "12px",

                        background: "var(--card-bg, rgba(255, 255, 255, 0.7))",

                        border: "1px solid var(--border)",

                        textAlign: "left",

                        width: "100%",

                        maxWidth: "540px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",

                          alignItems: "center",

                          justifyContent: "space-between",

                          marginBottom: "10px",

                          paddingBottom: "8px",

                          borderBottom: "1px solid var(--border)",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                          }}
                        >
                          <FileText
                            size={16}
                            style={{ color: "var(--accent-text)" }}
                          />
                          <span style={{ fontWeight: 600, fontSize: "13px" }}>
                            {tool.id === "edi-convert"
                              ? "EDI Converted Output Preview"
                              : tool.id === "csv-convert"
                                ? "Spreadsheet Converted Preview"
                                : "Transpiled Batch Script Preview"}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="text-button"
                          style={{
                            display: "inline-flex",

                            alignItems: "center",

                            gap: "4px",

                            fontSize: "12px",

                            padding: "4px 8px",

                            borderRadius: "6px",

                            border: "1px solid var(--border)",

                            background: "var(--surface)",

                            cursor: "pointer",
                          }}
                          onClick={() => {
                            if (result.extractedText) {
                              navigator.clipboard.writeText(
                                result.extractedText,
                              )

                              notify(
                                "Converted output copied to clipboard!",
                                "success",
                              )
                            }
                          }}
                        >
                          <Copy size={13} /> Copy Output
                        </button>
                      </div>
                      <pre
                        style={{
                          maxHeight: "220px",

                          overflowY: "auto",

                          fontSize: "12px",

                          lineHeight: "1.5",

                          color: "var(--text)",

                          whiteSpace: "pre-wrap",

                          wordBreak: "break-all",

                          padding: "10px 12px",

                          background: "var(--surface)",

                          borderRadius: "8px",

                          border: "1px solid var(--border)",

                          fontFamily: "monospace",

                          margin: 0,
                        }}
                      >
                        {result.extractedText}
                      </pre>
                    </div>
                  )}

                <div
                  className="result-action-buttons"
                  style={{ flexWrap: "wrap", gap: "8px" }}
                >
                  <button
                    className="primary result-download-button"
                    onClick={() => handleDownload(result)}
                    style={{ minWidth: "160px" }}
                  >
                    {downloadSuccessName === result.name ? (
                      <>
                        <Check size={16} /> Download started
                      </>
                    ) : (
                      <>
                        <Download size={16} /> Download{" "}
                        {/\.(pdf|png|jpe?g)$/i.test(result.name)
                          ? result.name.split(".").pop()!.toUpperCase()
                          : "File"}
                      </>
                    )}
                  </button>

                  {result.pieces && result.pieces.length > 1 && (
                    <button
                      type="button"
                      className="secondary"
                      title="Package and download as a compressed .zip archive"
                      disabled={isZipping}
                      onClick={() => handleDownloadAsZip(result)}
                      style={{
                        display: "inline-flex",

                        alignItems: "center",

                        gap: "6px",

                        padding: "12px 16px",

                        borderRadius: "10px",

                        border: "1px solid var(--border)",

                        background: "var(--surface)",

                        color: "var(--text)",

                        fontSize: "13.5px",

                        fontWeight: 600,

                        cursor: "pointer",

                        transition: "all 0.2s ease",
                      }}
                    >
                      <FileArchive
                        size={16}
                        style={{ color: "var(--accent-text)" }}
                      />
                      {isZipping
                        ? "Packaging ZIP..."
                        : "Download as ZIP (.zip)"}
                    </button>
                  )}

                  {tool.id === "pdf-to-word" && result.extractedText ? (
                    <button
                      type="button"
                      className="secondary result-preview-button"
                      onClick={() => {
                        navigator.clipboard.writeText(
                          result.extractedText || "",
                        )

                        notify(
                          "Full document text copied to clipboard!",
                          "success",
                        )
                      }}
                    >
                      <Copy size={16} /> Copy Text
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="secondary result-preview-button"
                      onClick={() => {
                        const u = URL.createObjectURL(result.blob)

                        window.open(u, "_blank")

                        setTimeout(() => URL.revokeObjectURL(u), 60000)
                      }}
                    >
                      <Eye size={16} /> View in Browser
                    </button>
                  )}
                </div>
              </div>
            ) : tool.id === "documents" && sessionDocs.length > 0 ? (
              <div className="result-ready" style={{ width: "100%" }}>
                <h3>Session Documents ({sessionDocs.length})</h3>
                <div
                  className="file-list"
                  style={{ width: "100%", marginTop: "12px" }}
                >
                  {sessionDocs.map((doc, idx) => (
                    <div className="file-row" key={`${doc.name}-${idx}`}>
                      <FileText size={18} />
                      <span>
                        {doc.name}
                        <small>
                          {doc.size} · {doc.time}
                        </small>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : tool.id === "qr" && kind === "Image / Photo Showcase" ? (
              <div
                style={{
                  display: "flex",

                  flexDirection: "column",

                  alignItems: "center",

                  width: "100%",

                  padding: "6px 0",
                }}
              >
                <div
                  style={{
                    width: "100%",

                    maxWidth: "320px",

                    display: "flex",

                    alignItems: "center",

                    justifyContent: "space-between",

                    marginBottom: "12px",

                    padding: "0 4px",
                  }}
                >
                  <span
                    style={{
                      fontSize: "12px",

                      fontWeight: 700,

                      color: "var(--muted)",

                      display: "flex",

                      alignItems: "center",

                      gap: "6px",
                    }}
                  >
                    <Smartphone
                      size={14}
                      style={{ color: "var(--accent-text)" }}
                    />{" "}
                    Scanner Mobile Live Preview
                  </span>
                  <span
                    style={{
                      fontSize: "11px",

                      color: "var(--muted)",

                      background: "var(--surface)",

                      border: "1px solid var(--border)",

                      padding: "2px 8px",

                      borderRadius: "12px",
                    }}
                  >
                    Updates in real-time
                  </span>
                </div>
                <ShowcaseMobileMockup {...showcasePreviewData} />
              </div>
            ) : (
              <div className="empty-result">
                <div className="empty-icon">
                  <tool.icon size={28} />
                </div>
                <h3>
                  {status === "failed" ? "Processing didn’t finish" : "Nothing here yet"}
                </h3>
                <p>
                  {status === "failed"
                    ? error || "Your file is still here. Please try again."
                    : `Your ${tool.id === "qr" ? "QR code" : "document"} will appear here when it’s ready.`}
                </p>
                {status === "failed" && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => formRef.current?.requestSubmit()}
                  >
                    <RefreshCw size={15} /> Retry
                  </button>
                )}
              </div>
            )}
            {status === "completed" && <QuickFeedback toolId={tool.id} />}
          </section>
        </div>
      )}

      {/* Document Preview & Arrange Modal */}
      {showPreviewModal && files.length > 0 && (
        <DocumentPreviewModal
          mode={previewModalMode}
          files={files}
          onClose={() => setShowPreviewModal(false)}
          onFilesChange={(newFiles) => {
            setFiles(newFiles)
            if (newFiles.length === 0) {
              setShowPreviewModal(false)
            }
          }}
          onFileRemove={(removedFile) => {
            notify(`"${removedFile.name}" removed.`)
          }}
          onConfirm={async (modalResult) => {
            if (modalResult.orderedFiles) setFiles(modalResult.orderedFiles)

            if (modalResult.pageRanges) setExtra(modalResult.pageRanges)

            if (modalResult.rotations) {
              const degrees = Object.values(modalResult.rotations)

              if (degrees.length > 0) {
                const dominant = degrees[0]

                setOptionA(String(dominant))
              }
            }

            if (
              modalResult.orderedPages &&
              files[0] &&
              files[0].type === "application/pdf"
            ) {
              try {
                const reordered = await reorderPDFPages(
                  files[0],

                  modalResult.orderedPages,
                )

                setFiles([reordered])

                notify("Page arrangement applied to document.", "success")
              } catch {
                // Keep file as is if reorder fails
              }
            }
          }}
        />
      )}

      {/* QR Code Full Customization Studio Modal */}
      {(tool.id === "qr" || tool.id === "qr-vcard" || tool.id === "qr-event") && (
        <QRCodeStudioModal
          ref={qrStudioRef}
          designScope={tool.id}
          value={rawQrPayload || value.trim() || "https://masterfilepro.com"}
          isOpen={showQRStudio}
          onClose={() => setShowQRStudio(false)}
          onApply={(newQrUrl) => {
            setQr(newQrUrl)

            notify("Customized QR code updated successfully!", "success")
          }}
        />
      )}

      {qr && (
        <QRPrintModal
          isOpen={showQRPrint}
          qrDataUrl={qr}
          onClose={() => setShowQRPrint(false)}
          onDownload={handleDownload}
        />
      )}

      {/* Nice Merge Loading Screen / Modal */}
      {mergeProgress && (
        <MergeLoadingModal files={files} progress={mergeProgress} />
      )}
    </div>
  )
}
