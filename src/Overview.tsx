import React, { useState, useEffect, useRef, useMemo } from "react"
import { createPortal } from "react-dom"
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  Cpu,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Filter,
  Grid2X2,
  HelpCircle,
  Layers,
  LayoutGrid,
  List,
  Lock,
  QrCode,
  RotateCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Upload,
  Workflow,
  X,
  Zap,
} from "lucide-react"
import { tools, brand, type Tool, type Category } from "./config"
import { catalogTools, type CatalogTool } from "./toolCatalog"

const MEMBER_TOOL_BY_ID = new Map(tools.map((tool) => [tool.id, tool]))
import ToolBadgeIcon from "./ToolBadgeIcon"
import MasterfileLogo from "./MasterfileLogo"
import { isToolPro, getFormattedToolPrice } from "./adminService"
import { getActiveCurrency } from "./currencyService"
import {
  getHighlightTerms,
  highlightSegments,
  rankToolSearch,
} from "./toolSearch"

interface ActivityItem {
  name: string
  time: string
}

// Touch screens have no hover, so the chip's name label needs its own tap.
const isTouchFirst = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(hover: none)").matches === true

type ChipTip = {
  id: string
  name: string
  x: number
  y: number
  below: boolean
}

interface OverviewProps {
  navigate: (id: string, initialFiles?: File[]) => void
  activity: ActivityItem[]
  initialStagedFile?: File
}

type TabCategory = "All" | "PDF Essentials" | "Convert & Export" | "AI & Writing" | "QR & Sharing" | "Favorites"

const overviewTabs: TabCategory[] = [
  "All",
  "PDF Essentials",
  "Convert & Export",
  "AI & Writing",
  "QR & Sharing",
  "Favorites",
]

const SEARCH_PREVIEW_LIMIT = 6

// Curated tab membership; matched against every id a merged card represents.
const PDF_ESSENTIAL_IDS = [
  "merge-pdf",
  "split-pdf",
  "organize-pdf",
  "compress",
  "rotate-pdf",
  "page-numbers-pdf",
  "redact-pdf",
  "metadata-pdf",
  "crop-pdf",
  "flatten-pdf",
  "watermark",
  "edit-pdf",
  "sign-pdf",
  "password",
]
const CONVERT_EXPORT_IDS = [
  "merge-word",
  "markdown-pdf",
  "pdf-to-word",
  "word-to-pdf",
  "pdf-to-excel",
  "excel-to-pdf",
  "pdf-to-ppt",
  "ppt-to-pdf",
  "pdf-to-jpg",
  "jpg-to-pdf",
  "image-convert",
  "convert",
  "edi-convert",
  "csv-convert",
  "batch-convert",
  "convert-compress",
]
const AI_EXTRA_IDS = ["text-pdf", "audio-text"]
const QR_EXTRA_IDS = [
  "visitor-pass",
  "ocr",
  "zip",
  "merge-compress",
  "split-compress",
]

function HighlightedText({ text, terms }: { text: string; terms: string[] }) {
  return (
    <>
      {highlightSegments(text, terms).map((segment, index) =>
        segment.match ? (
          <mark key={index} className="search-match">
            {segment.text}
          </mark>
        ) : (
          <React.Fragment key={index}>{segment.text}</React.Fragment>
        ),
      )}
    </>
  )
}

export default function Overview({
  navigate,
  activity,
  initialStagedFile,
}: OverviewProps) {
  const [search, setSearch] = useState("")
  const [searchFocused, setSearchFocused] = useState(false)
  const [activeSearchIndex, setActiveSearchIndex] = useState(0)
  const [activeTab, setActiveTab] = useState<TabCategory>("All")
  const [viewMode, setViewMode] = useState<"grid" | "compact">("grid")
  const [chipTip, setChipTip] = useState<ChipTip | null>(null)
  const chipTipTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const openChipTip = (tip: ChipTip, autoHide = false) => {
    if (chipTipTimer.current) clearTimeout(chipTipTimer.current)
    setChipTip(tip)
    chipTipTimer.current = autoHide
      ? setTimeout(() => setChipTip(null), 2600)
      : null
  }
  const closeChipTip = () => {
    if (chipTipTimer.current) clearTimeout(chipTipTimer.current)
    chipTipTimer.current = null
    setChipTip(null)
  }
  const [isDragOver, setIsDragOver] = useState(false)
  const [stagedFile, setStagedFile] = useState<File | null>(
    () => initialStagedFile || null,
  )
  const [isModalOpen, setIsModalOpen] = useState(() =>
    Boolean(initialStagedFile),
  )
  const [modalCategory, setModalCategory] =
    useState<"all" | "convert" | "optimize" | "edit" | "ai">("all")
  const [mounted, setMounted] = useState(false)
  const [favorites, setFavorites] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem("masterfilepro-favorites")
      if (saved) return JSON.parse(saved)
    } catch {
      // Storage unavailable in private context
    }
    return ["merge-pdf", "pdf-to-word", "compress", "qr", "audio-text"]
  })

  const searchInputRef = useRef<HTMLInputElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const modalRef = useRef<HTMLDivElement>(null)
  const modalTriggerRef = useRef<HTMLElement | null>(null)
  const dropzoneRef = useRef<HTMLDivElement>(null)
  const conversionTriggerRef = useRef<HTMLButtonElement>(null)

  const [activeCurrency, setActiveCurrency] = useState(getActiveCurrency)

  useEffect(() => {
    const handleCurr = (e: any) => {
      if (e.detail) setActiveCurrency(e.detail)
    }
    window.addEventListener("masterfilepro-currency-changed", handleCurr)
    return () =>
      window.removeEventListener("masterfilepro-currency-changed", handleCurr)
  }, [])

  // Track client mount for safe portal rendering
  useEffect(() => {
    setMounted(true)
  }, [])

  // Lock body scroll and listen for Escape key when modal is open
  useEffect(() => {
    if (!isModalOpen || !stagedFile) return
    const prevOverflow = document.body.style.overflow
    const previousFocus = modalTriggerRef.current || (document.activeElement as HTMLElement | null)
    document.body.style.overflow = "hidden"

    const focusable = () =>
      Array.from(
        modalRef.current?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ) || [],
      ).filter((element) => element.getClientRects().length > 0)

    const frame = requestAnimationFrame(() => focusable()[0]?.focus())

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault()
        setIsModalOpen(false)
        return
      }
      if (e.key !== "Tab") return
      const items = focusable()
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last?.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first?.focus()
      }
    }
    window.addEventListener("keydown", handleKeyDown)

    return () => {
      cancelAnimationFrame(frame)
      document.body.style.overflow = prevOverflow
      window.removeEventListener("keydown", handleKeyDown)
      const restoreTarget = (
        [previousFocus, conversionTriggerRef.current] as HTMLElement[]
      ).find(
        (element) => element?.isConnected && element.getClientRects().length > 0,
      )
      restoreTarget?.focus()
    }
  }, [isModalOpen, stagedFile])

  // Persist favorites; merged cards favorite every id they represent so a
  // previously starred direction still pins the shared card.
  const toggleFavorite = (tool: CatalogTool, e: React.MouseEvent) => {
    e.stopPropagation()
    setFavorites((prev) => {
      const members = tool.memberIds
      const isFav = members.some((id) => prev.includes(id))
      const rest = prev.filter((id) => !members.includes(id))
      const updated = isFav ? rest : [...rest, tool.id]
      try {
        localStorage.setItem("masterfilepro-favorites", JSON.stringify(updated))
      } catch {
        /* ignore */
      }
      return updated
    })
  }

  // Keyboard shortcut ⌘K / / to focus search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        searchInputRef.current?.focus()
        setSearchFocused(true)
      } else if (
        e.key === "/" &&
        document.activeElement !== searchInputRef.current
      ) {
        e.preventDefault()
        searchInputRef.current?.focus()
        setSearchFocused(true)
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [])

  // File size formatter
  const formatFileSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  // File metadata classifier
  const getFileMeta = (file: File | null) => {
    if (!file)
      return { typeName: "File", iconClass: "is-other", shortExt: "FILE" }
    const ext = file.name.split(".").pop()?.toLowerCase() || ""
    if (ext === "pdf") {
      return { typeName: "PDF Document", iconClass: "is-pdf", shortExt: "PDF" }
    }
    if (["jpg", "jpeg", "png", "webp", "avif", "bmp", "svg"].includes(ext)) {
      return {
        typeName: "Image file",
        iconClass: "is-image",
        shortExt: ext.toUpperCase(),
      }
    }
    if (["doc", "docx"].includes(ext)) {
      return {
        typeName: "Word Document",
        iconClass: "is-word",
        shortExt: "DOC",
      }
    }
    if (["xls", "xlsx", "csv"].includes(ext)) {
      return {
        typeName: "Excel Spreadsheet",
        iconClass: "is-excel",
        shortExt: "XLS",
      }
    }
    if (["ppt", "pptx"].includes(ext)) {
      return {
        typeName: "PowerPoint Presentation",
        iconClass: "is-ppt",
        shortExt: "PPT",
      }
    }
    if (["mp3", "wav", "m4a", "ogg", "flac"].includes(ext)) {
      return {
        typeName: "Audio Recording",
        iconClass: "is-audio",
        shortExt: "AUD",
      }
    }
    return {
      typeName: `${ext.toUpperCase()} File`,
      iconClass: "is-other",
      shortExt: ext.slice(0, 3).toUpperCase() || "FILE",
    }
  }

  // Get suggested conversion and quick actions for this specific file type
  const getSuggestedActions = (file: File | null) => {
    if (!file) return []
    const ext = file.name.split(".").pop()?.toLowerCase() || ""
    if (ext === "pdf") {
      return [
        {
          id: "pdf-to-word",
          name: "PDF to Word",
          desc: "Convert PDF pages to fully editable Word (.docx) document",
          category: "convert" as const,
          badge: "Convert",
        },
        {
          id: "pdf-to-excel",
          name: "PDF to Excel",
          desc: "Extract tables and structured data straight to Excel (.xlsx)",
          category: "convert" as const,
          badge: "Convert",
        },
        {
          id: "pdf-to-ppt",
          name: "PDF to PowerPoint",
          desc: "Turn PDF slides into editable presentation deck (.pptx)",
          category: "convert" as const,
          badge: "Convert",
        },
        {
          id: "pdf-to-jpg",
          name: "PDF to JPG",
          desc: "Extract every PDF page as high-resolution JPG images",
          category: "convert" as const,
          badge: "Export",
        },
        {
          id: "compress",
          name: "Compress PDF",
          desc: "Reduce file size up to 85% while preserving visual quality",
          category: "optimize" as const,
          badge: "Compress",
        },
        {
          id: "merge-pdf",
          name: "Merge PDF",
          desc: "Combine this PDF with additional documents in custom order",
          category: "optimize" as const,
          badge: "Organize",
        },
        {
          id: "split-pdf",
          name: "Split PDF",
          desc: "Extract specific pages or page ranges into separate files",
          category: "optimize" as const,
          badge: "Organize",
        },
        {
          id: "rotate-pdf",
          name: "Rotate PDF",
          desc: "Permanently rotate 90°, 180°, or 270° orientation",
          category: "optimize" as const,
          badge: "Rotate",
        },
        {
          id: "edit-pdf",
          name: "Edit PDF",
          desc: "Add annotations, shapes, text highlights and callouts",
          category: "edit" as const,
          badge: "Edit",
        },
        {
          id: "sign-pdf",
          name: "Sign PDF",
          desc: "Multi-signer signatures with a hash-chained audit trail",
          category: "edit" as const,
          badge: "Sign",
        },
        {
          id: "watermark",
          name: "Watermark",
          desc: "Add customized text or confidentiality watermark stamp",
          category: "edit" as const,
          badge: "Protect",
        },
        {
          id: "password",
          name: "Protect / Unlock",
          desc: "Password-encrypted lock that only Masterfile Pro can unlock",
          category: "edit" as const,
          badge: "Security",
        },
        {
          id: "summarize",
          name: "Summarize Document",
          desc: "Extract executive summary and bullet points using AI",
          category: "ai" as const,
          badge: "AI",
        },
        {
          id: "ask",
          name: "Ask Document AI",
          desc: "Ask questions and chat with the contents of this PDF",
          category: "ai" as const,
          badge: "AI",
        },
        {
          id: "ocr",
          name: "OCR Scanner",
          desc: "Optical character recognition to extract selectable text",
          category: "ai" as const,
          badge: "OCR",
        },
      ]
    }
    if (["jpg", "jpeg", "png", "webp", "avif", "bmp"].includes(ext)) {
      return [
        {
          id: "image-crop",
          name: "Crop Image",
          desc: "Frame exactly what you want to keep with precise crop handles",
          category: "edit" as const,
          badge: "Crop",
        },
        {
          id: "image-resize",
          name: "Resize Image",
          desc: "Set exact pixel dimensions for web, social, or print",
          category: "optimize" as const,
          badge: "Resize",
        },
        {
          id: "passport-photo",
          name: "Passport Photo",
          desc: "Create a correctly sized passport or ID photo locally",
          category: "edit" as const,
          badge: "ID photo",
        },
        {
          id: "jpg-to-pdf",
          name: "JPG to PDF",
          desc: "Convert photo or graphic into standardized PDF",
          category: "convert" as const,
          badge: "Convert",
        },
        {
          id: "ocr",
          name: "OCR Scanner",
          desc: "Extract visible text and numbers from the image",
          category: "ai" as const,
          badge: "OCR",
        },
        {
          id: "convert-compress",
          name: "Convert & Compress",
          desc: "Convert image format and reduce file footprint",
          category: "optimize" as const,
          badge: "Optimize",
        },
        {
          id: "watermark",
          name: "Watermark Image",
          desc: "Stamp image with text watermark",
          category: "edit" as const,
          badge: "Watermark",
        },
      ]
    }
    if (["doc", "docx"].includes(ext)) {
      return [
        {
          id: "merge-word",
          name: "Merge Word",
          desc: "Combine this Word document with other documents into a single file",
          category: "convert" as const,
          badge: "DOCX",
        },
        {
          id: "word-to-pdf",
          name: "Word to PDF",
          desc: "Transform Word document into standardized PDF file",
          category: "convert" as const,
          badge: "Convert",
        },
        {
          id: "summarize",
          name: "Summarize Document",
          desc: "Extract executive summary and key points with AI",
          category: "ai" as const,
          badge: "AI",
        },
        {
          id: "ask",
          name: "Ask Document AI",
          desc: "Chat and query document contents using AI",
          category: "ai" as const,
          badge: "AI",
        },
        {
          id: "convert",
          name: "Convert Formats",
          desc: "Convert document to TXT, HTML, or Markdown",
          category: "convert" as const,
          badge: "Convert",
        },
      ]
    }
    if (["xls", "xlsx", "csv"].includes(ext)) {
      return [
        {
          id: "excel-to-pdf",
          name: "Excel to PDF",
          desc: "Convert spreadsheets to formatted PDF tables",
          category: "convert" as const,
          badge: "Convert",
        },
        {
          id: "summarize",
          name: "Summarize Sheet",
          desc: "Summarize spreadsheet data and metrics with AI",
          category: "ai" as const,
          badge: "AI",
        },
        {
          id: "convert",
          name: "Convert Formats",
          desc: "Convert spreadsheet to TSV or JSON data",
          category: "convert" as const,
          badge: "Convert",
        },
      ]
    }
    if (["ppt", "pptx"].includes(ext)) {
      return [
        {
          id: "ppt-to-pdf",
          name: "PowerPoint to PDF",
          desc: "Convert presentation slides into high-res PDF handout",
          category: "convert" as const,
          badge: "Convert",
        },
        {
          id: "summarize",
          name: "Summarize Deck",
          desc: "Extract key takeaways and slide outlines with AI",
          category: "ai" as const,
          badge: "AI",
        },
      ]
    }
    if (["mp3", "wav", "m4a", "ogg", "flac"].includes(ext)) {
      return [
        {
          id: "audio-text",
          name: "Transcribe Audio",
          desc: "Generate full speech-to-text transcript with timestamps",
          category: "ai" as const,
          badge: "Speech AI",
        },
        {
          id: "summarize",
          name: "Summarize Audio",
          desc: "Summarize audio notes into key takeaways with AI",
          category: "ai" as const,
          badge: "AI",
        },
      ]
    }
    return [
      {
        id: "convert",
        name: "Convert Formats",
        desc: "Detect and convert file to compatible format",
        category: "convert" as const,
        badge: "Convert",
      },
      {
        id: "zip",
        name: "ZIP Archive",
        desc: "Package and compress file into a ZIP archive",
        category: "optimize" as const,
        badge: "Archive",
      },
    ]
  }

  // Handle incoming file from drop or file dialog
  const handleFileReceived = (files: FileList | File[]) => {
    if (!files || files.length === 0) return
    const file = files[0]
    const active = document.activeElement as HTMLElement | null
    // The file dialog reports focus on the display:none input, which cannot be
    // refocused, so only keep an active, visible trigger from drag-and-drop.
    if (
      active &&
      active !== fileInputRef.current &&
      active.getClientRects().length > 0
    ) {
      modalTriggerRef.current = active
    }
    setStagedFile(file)
    setModalCategory("all")
    setIsModalOpen(true)
  }

  // File drop handler
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    setIsDragOver(false)
    const droppedFiles = e.dataTransfer.files
    if (!droppedFiles || droppedFiles.length === 0) return
    handleFileReceived(droppedFiles)
  }

  // Tab-scoped catalog; merged cards match on any direction/member they cover
  const tabFilteredTools = useMemo(() => {
    return catalogTools.filter((t) => {
      if (activeTab === "Favorites") {
        return t.memberIds.some((id) => favorites.includes(id))
      }
      if (activeTab === "PDF Essentials") {
        return t.memberIds.some((id) => PDF_ESSENTIAL_IDS.includes(id))
      }
      if (activeTab === "Convert & Export") {
        return t.memberIds.some((id) => CONVERT_EXPORT_IDS.includes(id))
      }
      if (activeTab === "AI & Writing") {
        return (
          t.category === "AI text tools" ||
          t.memberIds.some((id) => AI_EXTRA_IDS.includes(id))
        )
      }
      if (activeTab === "QR & Sharing") {
        return (
          t.category === "QR tools" ||
          t.memberIds.some((id) => QR_EXTRA_IDS.includes(id))
        )
      }

      return true // "All" tab
    })
  }, [activeTab, favorites])

  // Starred tools shown as quick-search chips under the hero search bar
  const starredTools = useMemo(
    () =>
      catalogTools.filter((t) =>
        t.memberIds.some((id) => favorites.includes(id)),
      ),
    [favorites],
  )

  const rankedSearchResults = useMemo(() => {
    const query = search.trim()
    return query ? rankToolSearch(tabFilteredTools, query) : []
  }, [tabFilteredTools, search])

  const searchPreviewResults = useMemo(
    () => rankedSearchResults.slice(0, SEARCH_PREVIEW_LIMIT),
    [rankedSearchResults],
  )

  // The grid behind the palette shows the same ranked matches
  const filteredTools = useMemo(() => {
    if (!search.trim()) return tabFilteredTools
    const matches = new Set(rankedSearchResults.map((match) => match.tool.id))
    return tabFilteredTools.filter((t) => matches.has(t.id))
  }, [search, rankedSearchResults, tabFilteredTools])

  const highlightTerms = useMemo(() => getHighlightTerms(search), [search])
  const searchOpen = searchFocused && search.trim().length > 0
  const safeSearchIndex = searchPreviewResults.length
    ? Math.min(activeSearchIndex, searchPreviewResults.length - 1)
    : 0

  useEffect(() => {
    setActiveSearchIndex(0)
  }, [search])

  const moveSearchSelection = (direction: 1 | -1) => {
    if (searchPreviewResults.length === 0) return
    setSearchFocused(true)
    setActiveSearchIndex((previous) => {
      const current = Math.min(previous, searchPreviewResults.length - 1)
      return (
        (current + direction + searchPreviewResults.length) %
        searchPreviewResults.length
      )
    })
  }

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault()
      moveSearchSelection(1)
      return
    }
    if (e.key === "ArrowUp") {
      e.preventDefault()
      moveSearchSelection(-1)
      return
    }
    if (e.key === "Escape") {
      if (!searchOpen) return
      e.preventDefault()
      setSearchFocused(false)
      setSearch("")
      return
    }
    if (e.key === "Enter" && searchOpen) {
      const match = searchPreviewResults[safeSearchIndex]
      if (!match) return
      e.preventDefault()
      setSearchFocused(false)
      navigate(match.tool.id)
    }
  }

  // Group tab counts memoized to prevent redundant iterations
  const tabCounts: Record<TabCategory, number> = useMemo(() => {
    const count = (
      predicate: (tool: CatalogTool) => boolean,
    ) => catalogTools.filter(predicate).length
    return {
      All: catalogTools.length,
      "PDF Essentials": count((t) =>
        t.memberIds.some((id) => PDF_ESSENTIAL_IDS.includes(id)),
      ),
      "Convert & Export": count((t) =>
        t.memberIds.some((id) => CONVERT_EXPORT_IDS.includes(id)),
      ),
      "AI & Writing": count(
        (t) =>
          t.category === "AI text tools" ||
          t.memberIds.some((id) => AI_EXTRA_IDS.includes(id)),
      ),
      "QR & Sharing": count(
        (t) =>
          t.category === "QR tools" ||
          t.memberIds.some((id) => QR_EXTRA_IDS.includes(id)),
      ),
      Favorites: count((t) =>
        t.memberIds.some((id) => favorites.includes(id)),
      ),
    }
  }, [favorites])

  // Interactive 3D Card mouse movement handler throttled with requestAnimationFrame
  const mouseRafRef = useRef<number | null>(null)
  const handleCardMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (
      typeof window !== "undefined" &&
      window.matchMedia &&
      !window.matchMedia("(hover: hover)").matches
    ) {
      return
    }
    const card = e.currentTarget
    const rect = card.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top

    if (mouseRafRef.current) cancelAnimationFrame(mouseRafRef.current)
    mouseRafRef.current = requestAnimationFrame(() => {
      card.style.setProperty("--mouse-x", `${x}px`)
      card.style.setProperty("--mouse-y", `${y}px`)

      const centerX = rect.width / 2
      const centerY = rect.height / 2
      const rotateX = ((y - centerY) / centerY) * -6
      const rotateY = ((x - centerX) / centerX) * 6

      card.style.setProperty("--rotate-x", `${rotateX.toFixed(2)}deg`)
      card.style.setProperty("--rotate-y", `${rotateY.toFixed(2)}deg`)
    })
  }

  const handleCardMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    if (mouseRafRef.current) cancelAnimationFrame(mouseRafRef.current)
    const card = e.currentTarget
    card.style.setProperty("--rotate-x", "0deg")
    card.style.setProperty("--rotate-y", "0deg")
    card.style.setProperty("--mouse-x", "-999px")
    card.style.setProperty("--mouse-y", "-999px")
  }

  const fileMeta = getFileMeta(stagedFile)
  const allSuggestedActions = getSuggestedActions(stagedFile)
  const modalActions =
    modalCategory === "all"
      ? allSuggestedActions
      : allSuggestedActions.filter((a) => a.category === modalCategory)

  return (
    <div className="overview-page page-enter">
      {/* --- HERO SECTION --- */}
      <section className="overview-hero">
        <div className="hero-ambient-mesh" aria-hidden="true">
          <div className="mesh-orb orb-1" />
          <div className="mesh-orb orb-2" />
          <div className="mesh-orb orb-3" />
        </div>

        <div className="hero-body">
          <div className="hero-kicker-pill">
            <span className="hero-pulse-dot" />
            <span>Masterfilepro Universal Workspace</span>
          </div>

          <h1>
            Every tool for your files.{" "}
            <span className="hero-gradient-text">Zero friction.</span>
          </h1>

          <p className="hero-subtitle">
            Merge, split, compress, convert, sign, and enhance your documents.
            Work runs in your browser by default — signed-in sessions add cloud
            engines for the heaviest jobs.
          </p>

          {/* Value Props Matrix */}
          <div className="hero-value-matrix">
            <span className="value-pill">
              <ShieldCheck size={14} /> Local-first processing
            </span>
            <span className="value-pill">
              <Zap size={14} /> Cloud help only when needed
            </span>
            <span className="value-pill">
              <FileCheck2 size={14} /> Up to 25 MB per file
            </span>
            <span className="value-pill">
              <Sparkles size={14} /> AI-Assisted Output
            </span>
          </div>

          {/* Interactive Hero Search */}
          <div
            className="hero-search-wrapper"
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setSearchFocused(false)
              }
            }}
          >
            <div className="hero-search-bar">
              <Search className="hero-search-icon" size={19} />
              <input
                ref={searchInputRef}
                id="tool-search"
                name="tool-search"
                type="text"
                placeholder="Search tools... (e.g. 'merge pdf', 'shrink a file', 'signature', 'qr code')"
                value={search}
                role="combobox"
                aria-label="Search tools"
                aria-autocomplete="list"
                aria-expanded={searchOpen}
                aria-controls={searchOpen ? "tool-search-results" : undefined}
                aria-activedescendant={
                  searchOpen && searchPreviewResults.length > 0
                    ? `tool-search-result-${searchPreviewResults[safeSearchIndex].tool.id}`
                    : undefined
                }
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setSearchFocused(true)
                }}
                onKeyDown={handleSearchKeyDown}
              />
              {search && (
                <button
                  className="search-clear-btn"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                >
                  <X size={15} />
                </button>
              )}
              <kbd className="hero-search-kbd">⌘ K</kbd>
            </div>

            {searchOpen ? (
              <div
                className="search-results-panel"
                id="tool-search-results"
                onMouseDown={(e) => e.preventDefault()}
              >
                <div className="search-results-header">
                  <span>
                    {searchPreviewResults.length > 0
                      ? `${searchPreviewResults.length} best ${
                          searchPreviewResults.length === 1 ? "match" : "matches"
                        }${
                          rankedSearchResults.length > SEARCH_PREVIEW_LIMIT
                            ? ` of ${rankedSearchResults.length}`
                            : ""
                        }`
                      : "No matches"}
                  </span>
                  <span className="search-results-scope">
                    {activeTab === "All" ? "All tools" : activeTab}
                  </span>
                </div>

                {searchPreviewResults.length > 0 ? (
                  <div
                    className="search-results-list"
                    role="listbox"
                    aria-label="Matching tools"
                  >
                    {searchPreviewResults.map((match, index) => {
                      const t = match.tool
                      const isActive = index === safeSearchIndex
                      return (
                        <button
                          key={t.id}
                          type="button"
                          id={`tool-search-result-${t.id}`}
                          role="option"
                          aria-selected={isActive}
                          className={`search-result-item ${
                            isActive ? "is-active" : ""
                          }`}
                          onMouseEnter={() => setActiveSearchIndex(index)}
                          onClick={() => {
                            setSearchFocused(false)
                            navigate(t.id)
                          }}
                        >
                          <ToolBadgeIcon
                            type={t.badgeIconType}
                            fallbackIcon={t.icon}
                            color={t.badgeColor || "blue"}
                            size={38}
                          />
                          <span className="search-result-body">
                            <span className="search-result-title">
                              <HighlightedText text={t.name} terms={highlightTerms} />
                              {isToolPro(t.id) ? (
                                <span className="search-result-pro">PRO</span>
                              ) : (
                                <span className="search-result-free">FREE</span>
                              )}
                              {t.formatBadge && (
                                <span className="search-result-format">
                                  {t.formatBadge}
                                </span>
                              )}
                            </span>
                            <span className="search-result-description">
                              <HighlightedText
                                text={t.description}
                                terms={highlightTerms}
                              />
                            </span>
                            <span className="search-result-category">
                              {t.category}
                            </span>
                          </span>
                          <ArrowRight size={16} className="search-result-arrow" />
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="search-results-empty">
                    <Search size={18} />
                    <div>
                      <strong>
                        No tools match “{search.trim()}”
                        {activeTab !== "All" ? ` in ${activeTab}` : ""}
                      </strong>
                      {activeTab !== "All" ? (
                        <button type="button" onClick={() => setActiveTab("All")}>
                          Search all tools
                        </button>
                      ) : (
                        <span>Try “merge”, “shrink”, “signature”, or “QR”.</span>
                      )}
                    </div>
                  </div>
                )}

                <div className="search-results-footer">
                  <span>
                    <kbd>↑</kbd>
                    <kbd>↓</kbd> Navigate
                  </span>
                  <span>
                    <kbd>Enter</kbd> Open
                  </span>
                  <span>
                    <kbd>Esc</kbd> Clear
                  </span>
                </div>
              </div>
            ) : (
              /* Starred quick-search chips */
              <div className="search-quick-tags">
                <span className="search-quick-label">STARRED:</span>
                {starredTools.length > 0 ? (
                  starredTools.map((tool) => (
                    <button
                      key={tool.id}
                      className="quick-filter-chip"
                      onClick={() => {
                        setSearch(tool.name)
                        setSearchFocused(true)
                        searchInputRef.current?.focus()
                      }}
                    >
                      {tool.name}
                    </button>
                  ))
                ) : (
                  <span className="search-quick-hint">
                    Star a tool to pin it here.
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* --- SMART DRAG & DROP QUICK-LAUNCH BAR --- */}
      <div
        ref={dropzoneRef}
        className={`overview-dropzone-bar ${isDragOver ? "is-dragover" : ""} ${
          stagedFile ? "has-file" : ""
        }`}
        role={stagedFile ? undefined : "button"}
        tabIndex={stagedFile ? -1 : 0}
        aria-label={stagedFile ? undefined : "Choose a document, photo, or audio file"}
        onDragOver={(e) => {
          e.preventDefault()
          setIsDragOver(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsDragOver(false)
        }}
        onDrop={handleDrop}
        onClick={() => {
          if (!stagedFile) fileInputRef.current?.click()
        }}
        onKeyDown={(e) => {
          if (!stagedFile && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault()
            fileInputRef.current?.click()
          }
        }}
        title="Drop any PDF, document, or audio file to launch matching tool"
        style={{ cursor: stagedFile ? "default" : "pointer" }}
      >
        {!stagedFile ? (
          <>
            <div className="dropzone-left">
              <div className="dropzone-icon-ring">
                <Upload size={20} />
              </div>
              <div className="dropzone-texts">
                <strong>
                  Drop a document, photo, or audio file here to quick-launch
                </strong>
                <p>
                  Smart auto-detection routes PDFs to Merge/Compress, images to
                  JPG to PDF, and audio to transcription.
                </p>
              </div>
            </div>
            <div className="dropzone-action-pill">
              <span>Choose or drop file</span>
              <ArrowUpRight size={13} />
            </div>
          </>
        ) : (
          <div className="dropzone-recognized-bar">
            <div className="recognized-pill">
              <div className={`recognized-file-icon ${fileMeta.iconClass}`}>
                {fileMeta.shortExt}
              </div>
              <div className="recognized-meta">
                <strong>{stagedFile.name}</strong>
                <span>
                  {formatFileSize(stagedFile.size)}
                  <span className="recognized-status-tag">
                    <Check size={11} /> Recognized as {fileMeta.typeName}
                  </span>
                </span>
              </div>
            </div>
            <div className="recognized-actions">
              <button
                type="button"
                className="choose-conversion-btn"
                ref={conversionTriggerRef}
                onClick={(e) => {
                  e.stopPropagation()
                  modalTriggerRef.current = e.currentTarget
                  setIsModalOpen(true)
                }}
              >
                <span>Choose conversion or action</span>
                <ArrowRight size={14} />
              </button>
              <button
                type="button"
                className="remove-file-btn"
                title="Remove file"
                aria-label="Remove file"
                onClick={(e) => {
                  e.stopPropagation()
                  modalTriggerRef.current = dropzoneRef.current
                  dropzoneRef.current?.focus()
                  setStagedFile(null)
                }}
              >
                <X size={16} />
              </button>
            </div>
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          aria-label="Upload document to launch tool"
          style={{ display: "none" }}
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              handleFileReceived(e.target.files)
            }
            e.target.value = ""
          }}
        />
      </div>

      {/* --- QUICK ACTION & CONVERSION HUB MODAL --- */}
      {(() => {
        if (!isModalOpen || !stagedFile) return null
        const modalElement = (
          <div
            className="quick-action-modal-backdrop"
            onClick={() => setIsModalOpen(false)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-action-title"
          >
            <div
              ref={modalRef}
              className="quick-action-modal"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div className="quick-action-modal-header">
                <div className="modal-header-top">
                  <span className="modal-badge">
                    <Sparkles size={12} />
                    <span>Masterfilepro Smart Hub</span>
                  </span>
                  <button
                    type="button"
                    className="modal-close-btn"
                    onClick={() => setIsModalOpen(false)}
                    aria-label="Close dialog"
                  >
                    <X size={16} />
                  </button>
                </div>

                {/* Recognized File Banner */}
                <div className="quick-action-file-badge">
                  <div className={`recognized-file-icon ${fileMeta.iconClass}`}>
                    {fileMeta.shortExt}
                  </div>
                  <div className="file-badge-texts">
                    <h4>{stagedFile.name}</h4>
                    <p>
                      <span>{formatFileSize(stagedFile.size)}</span>
                      <span>•</span>
                      <span className="recognized-status-tag">
                        <Check size={11} /> {fileMeta.typeName}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    className="file-badge-change-btn"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Change file
                  </button>
                </div>

                <div className="modal-title-area">
                  <h2 id="modal-action-title">
                    What would you like to do with this {fileMeta.typeName}?
                  </h2>
                  <p>
                    Choose a conversion, optimization, or AI action below. Your
                    file will open directly in the tool.
                  </p>
                </div>
              </div>

              {/* Filter Tabs */}
              <div className="quick-action-tabs">
                {([
                  { id: "all", label: "All Actions" },
                  { id: "convert", label: "Convert to Format" },
                  { id: "optimize", label: "Optimize & Organize" },
                  { id: "edit", label: "Edit & Protect" },
                  { id: "ai", label: "AI & Intelligence" },
                ] as const).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    className={`qa-tab-btn ${
                      modalCategory === tab.id ? "is-active" : ""
                    }`}
                    onClick={() => setModalCategory(tab.id)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Action Cards Grid */}
              <div className="quick-action-body">
                <div className="quick-action-grid">
                  {modalActions.map((action) => {
                    const toolItem = tools.find((t) => t.id === action.id)
                    return (
                      <div
                        key={action.id}
                        className="quick-action-card"
                        onClick={() => {
                          setIsModalOpen(false)
                          navigate(action.id, [stagedFile])
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault()
                            setIsModalOpen(false)
                            navigate(action.id, [stagedFile])
                          }
                        }}
                      >
                        <div>
                          <div className="qa-card-top">
                            <div className="qa-card-icon-box">
                              <ToolBadgeIcon
                                type={toolItem?.badgeIconType}
                                fallbackIcon={toolItem?.icon}
                                color={toolItem?.badgeColor || "blue"}
                                size={28}
                              />
                            </div>
                            <span className="qa-card-badge">
                              {action.badge}
                            </span>
                          </div>
                          <div className="qa-card-title">{action.name}</div>
                          <div className="qa-card-desc">{action.desc}</div>
                        </div>
                        <div className="qa-card-footer">
                          <span>Launch with {fileMeta.shortExt}</span>
                          <ArrowRight size={13} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Modal Bottom Toolbar */}
              <div className="quick-action-modal-footer">
                <span>
                  🔒 Nothing is processed until you open a tool
                </span>
                <span>{modalActions.length} actions available</span>
              </div>
            </div>
          </div>
        )

        return mounted && typeof document !== "undefined" && document.body
          ? createPortal(modalElement, document.body)
          : modalElement
      })()}

      {chipTip &&
        mounted &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className={`chip-tooltip${chipTip.below ? " is-below" : ""}`}
            style={{
              left: Math.min(
                Math.max(chipTip.x, 132),
                (window.innerWidth || 1024) - 132,
              ),
              top: chipTip.below ? chipTip.y + 8 : chipTip.y - 8,
            }}
          >
            {chipTip.name}
          </div>,
          document.body,
        )}

      {/* --- FILTER & CATEGORY TOOLBAR --- */}
      <div className="overview-toolbar">
        <div
          className="overview-category-tabs"
          role="tablist"
          aria-label="Tool categories"
          onKeyDown={(event) => {
            const current = overviewTabs.indexOf(activeTab)
            let next = current
            if (event.key === "ArrowRight") next = (current + 1) % overviewTabs.length
            else if (event.key === "ArrowLeft") next = (current - 1 + overviewTabs.length) % overviewTabs.length
            else if (event.key === "Home") next = 0
            else if (event.key === "End") next = overviewTabs.length - 1
            else return
            event.preventDefault()
            setActiveTab(overviewTabs[next])
            setSearch("")
            requestAnimationFrame(() => document.getElementById(`overview-tab-${next}`)?.focus())
          }}
        >
          {overviewTabs.map((tab, index) => {
            const isActive = activeTab === tab
            return (
              <button
                key={tab}
                id={`overview-tab-${index}`}
                role="tab"
                aria-selected={isActive}
                aria-controls="overview-tool-results"
                tabIndex={isActive ? 0 : -1}
                className={`category-tab-btn ${isActive ? "is-active" : ""}`}
                onClick={() => {
                  setActiveTab(tab)
                  setSearch("")
                }}
              >
                {tab === "Favorites" && (
                  <Star size={13} className={isActive ? "fill-current" : ""} />
                )}
                {tab === "All" && <Sparkles size={13} />}
                <span>{tab}</span>
                <span className="tab-count-badge">{tabCounts[tab]}</span>
              </button>
            )
          })}
        </div>

        <div className="toolbar-right-meta">
          <span>
            Showing <strong>{filteredTools.length}</strong>{" "}
            {filteredTools.length === 1 ? "tool" : "tools"}
          </span>
          <div
            style={{
              display: "flex",
              gap: "4px",
              background: "var(--surface)",
              padding: "3px",
              borderRadius: "8px",
              border: "1px solid var(--border)",
            }}
          >
            <button
              onClick={() => setViewMode("grid")}
              className="icon-button"
              style={{
                color: viewMode === "grid" ? "var(--accent)" : "var(--muted)",
                padding: "4px",
              }}
              aria-label="Grid view"
            >
              <LayoutGrid size={16} />
            </button>
            <button
              onClick={() => setViewMode("compact")}
              className="icon-button"
              style={{
                color:
                  viewMode === "compact" ? "var(--accent)" : "var(--muted)",
                padding: "4px",
              }}
              aria-label="List view"
            >
              <List size={16} />
            </button>
          </div>
        </div>
      </div>

      {/* --- THE 5-COLUMN TOOL CARDS GRID --- */}
      {filteredTools.length > 0 ? (
        <div
          id="overview-tool-results"
          role="tabpanel"
          aria-labelledby={`overview-tab-${overviewTabs.indexOf(activeTab)}`}
          className={`overview-grid ${
            viewMode === "compact" ? "is-compact" : ""
          }`}
        >
          {filteredTools.map((t) => {
            const isFav = t.memberIds.some((id) => favorites.includes(id))
            const isMulti = t.memberIds.length > 1
            const colorClass = t.badgeColor
              ? `theme-${t.badgeColor}`
              : "theme-blue"

            return (
              <div key={t.id} className="overview-card-wrapper">
                <div
                  className={`overview-card ${colorClass}`}
                  onClick={() => navigate(t.id)}
                  onMouseMove={handleCardMouseMove}
                  onMouseLeave={handleCardMouseLeave}
                >
                  {/* Cursor-following spotlight glow */}
                  <div className="card-spotlight-layer" />

                  {/* Card Header */}
                  <div className="card-top-row">
                    {isMulti ? (
                      <div
                        className="member-rail"
                        role="group"
                        aria-label={`Includes ${t.memberIds
                          .map((id) => MEMBER_TOOL_BY_ID.get(id)?.name)
                          .filter(Boolean)
                          .join(", ")}`}
                      >
                        {(() => {
                          const maxVisible = 5
                          const visibleIds =
                            t.memberIds.length > maxVisible + 1
                              ? t.memberIds.slice(0, maxVisible)
                              : t.memberIds
                          const hiddenIds = t.memberIds.slice(visibleIds.length)
                          const hiddenNames = hiddenIds
                            .map((id) => MEMBER_TOOL_BY_ID.get(id)?.name)
                            .filter(Boolean)
                            .join(", ")
                          return (
                            <>
                              {visibleIds.map((id, index) => {
                                const member = MEMBER_TOOL_BY_ID.get(id)
                                if (!member) return null
                                const isPrimary = id === t.id
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    className={`member-chip${isPrimary ? " is-primary" : ""}`}
                                    aria-label={`Open ${member.name}`}
                                    style={
                                      {
                                        "--chip-index": index,
                                      } as React.CSSProperties
                                    }
                                    onClick={(event) => {
                                      event.stopPropagation()
                                      if (isTouchFirst()) {
                                        if (chipTip?.id !== member.id) {
                                          const rect =
                                            event.currentTarget.getBoundingClientRect()
                                          const below = rect.top < 56
                                          openChipTip(
                                            {
                                              id: member.id,
                                              name: member.name,
                                              x: rect.left + rect.width / 2,
                                              y: below ? rect.bottom : rect.top,
                                              below,
                                            },
                                            true,
                                          )
                                          return
                                        }
                                      }
                                      closeChipTip()
                                      navigate(member.id)
                                    }}
                                    onMouseEnter={(event) => {
                                      if (isTouchFirst()) return
                                      const rect =
                                        event.currentTarget.getBoundingClientRect()
                                      const below = rect.top < 56
                                      openChipTip({
                                        id: member.id,
                                        name: member.name,
                                        x: rect.left + rect.width / 2,
                                        y: below ? rect.bottom : rect.top,
                                        below,
                                      })
                                    }}
                                    onMouseLeave={() => closeChipTip()}
                                  >
                                    <ToolBadgeIcon
                                      type={member.badgeIconType}
                                      fallbackIcon={member.icon}
                                      color={member.badgeColor || "blue"}
                                      size={isPrimary ? 44 : 26}
                                    />
                                  </button>
                                )
                              })}
                              {hiddenIds.length > 0 && (
                                <span
                                  className="member-chip is-more"
                                  style={
                                    {
                                      "--chip-index": visibleIds.length,
                                    } as React.CSSProperties
                                  }
                                  onMouseEnter={(event) => {
                                    if (isTouchFirst()) return
                                    const rect =
                                      event.currentTarget.getBoundingClientRect()
                                    const below = rect.top < 56
                                    openChipTip({
                                      id: "more",
                                      name: hiddenNames,
                                      x: rect.left + rect.width / 2,
                                      y: below ? rect.bottom : rect.top,
                                      below,
                                    })
                                  }}
                                  onClick={(event) => {
                                    event.stopPropagation()
                                    if (!isTouchFirst()) return
                                    const rect =
                                      event.currentTarget.getBoundingClientRect()
                                    const below = rect.top < 56
                                    openChipTip(
                                      {
                                        id: "more",
                                        name: hiddenNames,
                                        x: rect.left + rect.width / 2,
                                        y: below ? rect.bottom : rect.top,
                                        below,
                                      },
                                      true,
                                    )
                                  }}
                                  onMouseLeave={() => closeChipTip()}
                                  aria-hidden="true"
                                >
                                  +{hiddenIds.length}
                                </span>
                              )}
                            </>
                          )
                        })()}
                      </div>
                    ) : (
                      <ToolBadgeIcon
                        type={t.badgeIconType}
                        fallbackIcon={t.icon}
                        color={t.badgeColor || "blue"}
                        size={44}
                      />
                    )}

                    <div className="card-header-actions">
                      {isToolPro(t.id) ? (
                        <span
                          className="card-format-tag card-pro-pill"
                          title={`Pro Tool · ${getFormattedToolPrice(t.id, undefined, "month")}`}
                        >
                          PRO
                          {t.formatBadge
                            ? ""
                            : ` · ${getFormattedToolPrice(t.id, undefined, "month")}`}
                        </span>
                      ) : !isMulti ? (
                        <span className="card-format-tag card-free-pill">
                          FREE
                        </span>
                      ) : null}
                      {t.formatBadge && !isMulti && (
                        <span className="card-format-tag card-badge-pill">
                          {t.formatBadge}
                        </span>
                      )}
                      <button
                        className={`card-fav-btn ${isFav ? "is-fav" : ""}`}
                        onClick={(e) => toggleFavorite(t, e)}
                        aria-label={
                          isFav ? "Remove from favorites" : "Add to favorites"
                        }
                        title={isFav ? "Favorited" : "Favorite"}
                      >
                        <Star
                          size={15}
                          fill={isFav ? "currentColor" : "none"}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Card Content */}
                  <div className="overview-card-content">
                    <h3>
                      {t.name}
                      {t.badge && (
                        <span
                          className="converter-card-chip"
                          title="Choose the tool inside"
                        >
                          {t.badge}
                        </span>
                      )}
                    </h3>
                    <p>{t.description}</p>
                  </div>

                  {/* Card Footer */}
                  <div className="overview-card-bottom">
                    <span className="card-bottom-category">
                      {t.category}
                      {isToolPro(t.id) && (
                        <span className="card-bottom-price">
                          {" "}
                          · {getFormattedToolPrice(t.id, undefined, "month")}
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      className="card-bottom-action"
                      aria-label={`Open ${t.name}`}
                      onClick={(event) => {
                        event.stopPropagation()
                        navigate(t.id)
                      }}
                    >
                      <span>{t.available ? "Launch" : "Open"}</span>
                      <ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        /* Empty Search or Favorites State */
        <div
          id="overview-tool-results"
          role="tabpanel"
          aria-labelledby={`overview-tab-${overviewTabs.indexOf(activeTab)}`}
          className="overview-empty-search"
        >
          <div className="empty-search-icon">
            <Search size={26} />
          </div>
          <h3>No matching tools found</h3>
          <p>
            {activeTab === "Favorites"
              ? "You haven't starred any tools yet. Click the star icon on any tool card to pin it here!"
              : `We couldn't find any tool matching "${search}". Try searching for PDF, Word, Compress, or QR.`}
          </p>
          <button
            className="empty-reset-btn"
            onClick={() => {
              setSearch("")
              setActiveTab("All")
            }}
          >
            Clear filters and show all tools
          </button>
        </div>
      )}

      {/* --- CUSTOMER TRUST & PRIVACY CAPABILITY STRIP --- */}
      <section className="overview-trust-strip">
        <div className="trust-card">
          <div className="trust-card-icon">
            <Lock size={19} />
          </div>
          <div>
            <strong>Browser-first architecture</strong>
            <p>
              Documents are processed in your browser by default. When a
              signed-in job uses a cloud engine, that file is uploaded for the
              job, and the result panel names which engine ran.
            </p>
          </div>
        </div>

        <div className="trust-card">
          <div className="trust-card-icon">
            <Cpu size={19} />
          </div>
          <div>
            <strong>Zero Queue Latency</strong>
            <p>
              No upload waits, server timeouts, or subscription speed gates.
              Your files process at native hardware speeds.
            </p>
          </div>
        </div>

        <div className="trust-card">
          <div className="trust-card-icon">
            <Sparkles size={19} />
          </div>
          <div>
            <strong>Integrated AI Workflows</strong>
            <p>
              Transcribe audio, summarize lengthy agreements, and generate
              formatted PDFs without juggling disparate software.
            </p>
          </div>
        </div>
        <div className="trust-card">
          <div className="trust-card-icon">
            <Shield size={19} />
          </div>
          <div>
            <strong>Anonymous usage counts</strong>
            <p>
              We count which tool was opened, whether a file was added, and
              whether a result was downloaded, using a random id that lives only
              until you reload. File names, contents, and your account are never
              part of that count, and the one-click rating sends only which
              button you pressed.
            </p>
          </div>
        </div>
      </section>

      {/* --- RECENT ACTIVITY SECTION --- */}
      <section className="panel activity-panel">
        <div className="section-heading">
          <div>
            <h2>Recent workspace activity</h2>
            <p>Completed jobs and generated files from your active session.</p>
          </div>
          <button className="text-button" onClick={() => navigate("activity")}>
            Full history <ArrowRight size={14} />
          </button>
        </div>

        {activity && activity.length > 0 ? (
          <div className="activity-list">
            {activity.slice(0, 4).map((item, i) => (
              <div key={i}>
                <span className="small-icon">
                  <FileText size={18} />
                </span>
                <span>
                  <strong>{item.name}</strong>
                  <small>Processed locally · {item.time}</small>
                </span>
                <span className="live-badge">
                  <Check size={11} /> Completed
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="activity-empty">
            <div className="empty-icon">
              <Activity size={22} />
            </div>
            <div>
              <strong>No files processed in this session yet.</strong>
              <p>Pick any tool above or drag a file to get started.</p>
            </div>
            <button onClick={() => navigate("merge-pdf")}>
              Try Merge PDF <ArrowUpRight size={14} />
            </button>
          </div>
        )}
      </section>

      {/* --- FOOTER --- */}
      <footer>
        <span>
          <ShieldCheck size={14} /> Local-first productivity. Built for seamless
          workflow.
        </span>
        <span>
          {brand.tagline} <span className="footer-brand">{brand.name}.</span>
        </span>
      </footer>
    </div>
  )
}
