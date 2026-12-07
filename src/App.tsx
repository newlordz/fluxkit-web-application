import { lazy, Suspense, useEffect, useState, useRef, useMemo, type CSSProperties } from "react"
import { createPortal } from "react-dom"

import {
  Activity,
  AlertCircle,
  AudioLines,
  ArrowDownToLine,
  ArrowRight,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Command,
  Cpu,
  Database,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Grid2X2,
  HelpCircle,
  Key,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Palette,
  PanelLeftClose,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  WandSparkles,
  X,
  Zap,
} from "lucide-react"

import {
  brand,
  categories,
  tools,
  type AccentId,
  type Category,
  type Tool,
} from "./config"

import {
  converterDirectionLabel,
  converterGroupFor,
  converterMemberIds,
  isConverterTail,
  type ConverterGroup,
} from "./converterGroups"
import {
  familyMemberIds,
  isFamilyTail,
  isSameFamilySwitch,
  toolCardPreviewIds,
  toolFamilyFor,
  type ToolFamily,
} from "./toolFamilies"

import MasterfileLogo from "./MasterfileLogo"

import AuthPage, { type AuthPageMode } from "./AuthPage"

import Overview from "./Overview"

import ToolBadgeIcon from "./ToolBadgeIcon"

import { useNotify } from "./Notifications"

import {
  clearCurrentUser,
  getCurrentUser,
  getRegisteredAccounts,
  listDevices,
  removeDevice,
  saveCurrentUser,
  saveRegisteredAccounts,
  signOut,
  signOutEverywhere,
  onAuthStateChanged,
  reconcileSessionWithServer,
  resendVerificationEmail,
  setBackupPassword,
  verifyEmail,
  type LoginDeviceSummary,
  type UserAccount,
} from "./authService"

import {
  canUseToolNow,
  isToolPro,
  getFormattedToolPrice,
  syncToolTiersFromDatabase,
  syncUsersWithServer,
  getToolPaymentStatus,
} from "./adminService"

import {
  getAdminConfig,
  updateAdminSettings,
  initializeDatabaseSync,
  type DatabaseStatus,
} from "./adminDbService"

import {
  getActiveCurrency,
  setActiveCurrency,
  syncLiveExchangeRate,
  type SupportedCurrency,
} from "./currencyService"

import {
  getCustomPageBySlug,
  getPublishedCustomPages,
} from "./pageManagerService"

import ForcedPasswordResetModal from "./ForcedPasswordResetModal"

import QuickFeedback from "./QuickFeedback"

import { GoogleIcon } from "./GoogleAuth"
import { verifyLivePaystackPayment } from "./paymentIntegrationService"
import {
  clearPendingPayment,
  loadPendingPayment,
  recordPendingAttempt,
  savePendingPayment,
} from "./pendingPayment"
import {
  pageFromLocation,
  pageFromPath,
  pathForPage,
  updatePageMetadata,
} from "./seo"
import { isEverydayTool } from "./everydayToolIds"

const ToolPage = lazy(() => import("./ToolPage"))
const EverydayToolPage = lazy(() => import("./EverydayTools"))
const AudioToText = lazy(() => import("./AudioToText"))
// Explicit .tsx: "src/AudioEditor" is ambiguous with the "src/audioEditor" folder on
// case-insensitive filesystems (Windows/macOS), where path resolution can pick the directory.
const AudioEditor = lazy(() => import("./AudioEditor.tsx"))
// Same .tsx reason: "src/MediaConverter" is ambiguous with "src/mediaConverter".
const MediaConverter = lazy(() => import("./MediaConverter.tsx"))
const AdminPanel = lazy(() => import("./AdminPanel"))
const ProActivationModal = lazy(() => import("./ProActivationModal"))
const ImageShowcaseViewer = lazy(() => import("./ImageShowcaseViewer"))
const SignerPortal = lazy(() => import("./SignerPortal"))
const VisitorPassStudio = lazy(() => import("./VisitorPassStudio"))
const FileTransferTool = lazy(() => import("./FileTransferTool"))

function RouteLoading() {
  return (
    <div
      className="panel page-enter"
      role="status"
      aria-live="polite"
      style={{ margin: "24px auto", maxWidth: 640, padding: 24 }}
    >
      Loading…
    </div>
  )
}

function getQueryValue(query: string, key: string): string {
  for (const entry of query.split("&")) {
    const [name, value = ""] = entry.split("=")
    if (name === key) {
      try {
        return decodeURIComponent(value)
      } catch {
        return value
      }
    }
  }
  return ""
}

function stored(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) || fallback
  } catch {
    return fallback
  }
}

function persist(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* Storage may be unavailable in private browser contexts. */
  }
}

const SCROLL_POSITIONS_KEY = "masterfilepro_scroll_positions_v1"

// The admin panel rewrites the hash to #admin-<tab> via replaceState, which App
// never sees as a page change, so a reload can resolve "admin-apis" while the
// position was stored under "admin". All admin tabs share one scroll surface.
function scrollKeyFor(pageId: string): string {
  return pageId.startsWith("admin") ? "admin" : pageId
}

function readScrollPositions(): Map<string, number> {
  try {
    const raw = window.sessionStorage?.getItem(SCROLL_POSITIONS_KEY)
    if (!raw) return new Map()
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const map = new Map<string, number>()
    for (const [pageId, value] of Object.entries(parsed || {})) {
      if (typeof value === "number" && value > 0) map.set(pageId, value)
    }
    return map
  } catch {
    return new Map()
  }
}

function writeScrollPositions(positions: Map<string, number>) {
  try {
    window.sessionStorage?.setItem(
      SCROLL_POSITIONS_KEY,
      JSON.stringify(Object.fromEntries(positions)),
    )
  } catch {
    /* Storage may be unavailable in private browser contexts. */
  }
}

const navItems = [
  { id: "overview", name: "Overview", icon: LayoutDashboard },

  { id: "all", name: "All tools", icon: Grid2X2 },

  { id: "files", name: "File tools", icon: FolderOpen },

  { id: "qr-tools", name: "QR tools", icon: QrCode },

  { id: "ai", name: "AI text tools", icon: Sparkles },

  { id: "audio", name: "Audio tools", icon: AudioLines },
]

type ActivityItem = {
  name: string

  time: string
}

function getToolThemeClass(tool: Tool) {
  if (tool.category === "File tools") return "theme-blue"

  if (tool.category === "QR tools") return "theme-teal"

  if (tool.category === "AI text tools") return "theme-violet"

  if (tool.category === "Audio tools") return "theme-amber"

  return "theme-blue"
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

function ToolCard({
  tool,

  navigate,

  currentUser,

  converter,

  family,
}: {
  tool: Tool

  navigate: (id: string) => void

  currentUser: UserAccount | null

  converter?: ConverterGroup

  family?: ToolFamily
}) {
  const payStatus = getToolPaymentStatus(tool.id, currentUser)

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

  const href = pathForPage(tool.id) || `/#${tool.id}`

  return (
    <a
      href={href}
      className={`tool-card ${getToolThemeClass(tool)}`}
      onClick={(event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) return
        event.preventDefault()
        navigate(tool.id)
      }}
    >
      <div className="tool-card-top">
        {(() => {
          const previewIds = toolCardPreviewIds(tool.id)
          if (!previewIds.length) {
            return (
              <ToolBadgeIcon
                type={tool.badgeIconType}
                fallbackIcon={tool.icon}
                color={tool.badgeColor || "blue"}
                size={42}
              />
            )
          }
          return (
            <div
              className="member-rail tool-card-cluster"
              role="group"
              aria-label={`Includes ${previewIds
                .map((id) => converterDirectionLabel(tools.find((item) => item.id === id)?.name ?? id))
                .join(", ")}`}
            >
              {previewIds.map((id, index) => {
                const member = tools.find((item) => item.id === id)
                if (!member) return null
                const label = converterDirectionLabel(member.name)
                const isPrimary = id === tool.id
                return (
                  <span
                    key={id}
                    className={`member-chip tool-card-chip${isPrimary ? " is-primary" : ""}`}
                    style={{ "--chip-index": index } as CSSProperties}
                    onClick={(event) => {
                      // The chip sits inside the card's <a>; without this the
                      // browser would also follow the card's href.
                      event.preventDefault()
                      event.stopPropagation()
                      if (isTouchFirst()) {
                        if (chipTip?.id !== member.id) {
                          const rect =
                            event.currentTarget.getBoundingClientRect()
                          const below = rect.top < 56
                          openChipTip(
                            {
                              id: member.id,
                              name: label,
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
                      const rect = event.currentTarget.getBoundingClientRect()
                      const below = rect.top < 56
                      openChipTip({
                        id: member.id,
                        name: label,
                        x: rect.left + rect.width / 2,
                        y: below ? rect.bottom : rect.top,
                        below,
                      })
                    }}
                    onMouseLeave={() => closeChipTip()}
                    aria-hidden="true"
                  >
                    <ToolBadgeIcon
                      type={member.badgeIconType}
                      fallbackIcon={member.icon}
                      color={member.badgeColor || "blue"}
                      size={isPrimary ? 38 : 22}
                    />
                  </span>
                )
              })}
            </div>
          )
        })()}
        <ArrowUpRight className="card-arrow" size={19} />
      </div>
      <h3>
        {converter?.label ?? family?.label ?? tool.name}
        {converter && (
          <span className="converter-card-chip" title="Choose the direction inside">
            2-WAY
          </span>
        )}
        {family && (
          <span className="converter-card-chip" title="Choose the tool inside">
            {family.members.length} TOOLS
          </span>
        )}
      </h3>
      <p>{converter?.description ?? family?.description ?? tool.description}</p>
      <span className="tool-card-bottom">
        <span className="tool-card-category">{tool.category}</span>
        <span
          style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}
        >
          {(() => {
            if (payStatus.badgeType === "paid") {
              return (
                <span
                  style={{
                    fontSize: "11px",
                    padding: "2px 7px",
                    borderRadius: "4px",
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                    background: "rgba(16,185,129,0.18)",
                    color: "var(--ok-ink)",
                    border: "1px solid rgba(16,185,129,0.35)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <CheckCircle2 size={11} /> {payStatus.statusLabel}
                </span>
              )
            }
            if (payStatus.badgeType === "all-access") {
              return (
                <span
                  style={{
                    fontSize: "11px",
                    padding: "2px 7px",
                    borderRadius: "4px",
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                    background: "rgba(168,85,247,0.18)",
                    color: "#c084fc",
                    border: "1px solid rgba(168,85,247,0.35)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <Sparkles size={11} /> PRO UNLOCKED
                </span>
              )
            }
            if (payStatus.badgeType === "admin") {
              return (
                <span
                  style={{
                    fontSize: "11px",
                    padding: "2px 7px",
                    borderRadius: "4px",
                    fontWeight: 700,
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                    background: "rgba(59,130,246,0.18)",
                    color: "#60a5fa",
                    border: "1px solid rgba(59,130,246,0.35)",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <ShieldCheck size={11} /> ADMIN
                </span>
              )
            }
            return (
              <span
                style={{
                  fontSize: "11px",

                  padding: "2px 6px",

                  borderRadius: "4px",

                  fontWeight: 700,

                  whiteSpace: "nowrap",

                  flexShrink: 0,

                  background: isToolPro(tool.id)
                    ? "rgba(var(--accent-rgb),0.15)"
                    : "rgba(16,185,129,0.15)",

                  color: isToolPro(tool.id) ? "var(--accent)" : "#10b981",
                }}
              >
                {isToolPro(tool.id)
                  ? `PRO · ${getFormattedToolPrice(tool.id, undefined, "month")}`
                  : "FREE"}
              </span>
            )
          })()}
          <span
            className={`tool-badge ${tool.available ? "badge-live" : "badge-soon"}`}
          >
            {tool.available ? "Open tool" : "Coming soon"}{" "}
            <ArrowRight size={12} />
          </span>
        </span>
      </span>
      {chipTip &&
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
    </a>
  )
}

// Both the URL return and the saved-reference retry adopt the same server payload.
function adoptVerifiedPayment(payment: any): boolean {
  if (!payment?.user) return false

  const existing = getCurrentUser()

  const verified: UserAccount = {
    id: payment.user.id,
    email: payment.user.email,
    name: payment.user.name,
    avatar: existing?.avatar,
    provider: existing?.provider || "email",
    role: payment.user.role,
    subscriptionTier: payment.user.subscriptionTier,
    proStatus: payment.user.proStatus,
    proExpiresAt: payment.user.proExpiresAt ?? null,
    unlockedTools: payment.user.unlockedTools || [],
    createdAt: existing?.createdAt || new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  }

  saveRegisteredAccounts([
    ...getRegisteredAccounts().filter((account) => account.id !== verified.id),
    verified,
  ])

  saveCurrentUser(verified)

  return true
}

function deviceLastSeenLabel(iso: string): string {
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return "recently"
  const days = Math.floor((Date.now() - time) / 86_400_000)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  if (days < 30) return `${days} days ago`
  return "over a month ago"
}

export default function App() {
  const notify = useNotify()

  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() =>
    getCurrentUser(),
  )
  const [sessionReady, setSessionReady] = useState(() => {
    const role = getCurrentUser()?.role
    return role !== "admin" && role !== "sub-admin"
  })

  const [page, setPage] = useState(() => {
    const fromHash = location.hash.slice(1)
    if (fromHash) return fromHash

    const fromPath = pageFromPath(location.pathname || "/")
    if (fromPath) return fromPath

    const initialUser = getCurrentUser()

    if (initialUser?.role === "admin" || initialUser?.role === "sub-admin") {
      return "admin"
    }

    return "overview"
  })

  const [theme, setTheme] = useState(() => {
    const v2 = stored("masterfilepro-theme-v2", "")

    if (v2) return v2

    return "light"
  })

  const [accent, setAccent] = useState<AccentId>(() => {
    const saved = stored("masterfilepro-accent", "teal")

    return saved in brand.accents ? (saved as AccentId) : "teal"
  })

  const [collapsed, setCollapsed] = useState(
    () => stored("masterfilepro-sidebar", "false") === "true",
  )

  const [mobile, setMobile] = useState(false)

  const [mobileViewport, setMobileViewport] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(max-width: 960px)").matches
      : false,
  )

  const [stagingToken, setStagingToken] = useState(0)

  const previousPageRef = useRef(page)

  const [query, setQuery] = useState("")

  const [filter, setFilter] = useState<Category | "All tools">("All tools")

  const [activity, setActivity] = useState<ActivityItem[]>([])

  const [menu, setMenu] = useState(false)

  const [notifications, setNotifications] = useState(false)

  const [accentMenu, setAccentMenu] = useState(false)

  const [profile, setProfile] = useState(() => stored("masterfilepro-name", ""))

  const [saved, setSaved] = useState(false)

  const [showBackupPasswordForm, setShowBackupPasswordForm] = useState(false)
  const [backupCurrentPassword, setBackupCurrentPassword] = useState("")
  const [backupNewPassword, setBackupNewPassword] = useState("")
  const [backupConfirmPassword, setBackupConfirmPassword] = useState("")
  const [backupShowPassword, setBackupShowPassword] = useState(false)
  const [backupPasswordSaving, setBackupPasswordSaving] = useState(false)
  const [backupPasswordMessage, setBackupPasswordMessage] = useState<{
    type: "success" | "error"
    text: string
  } | null>(null)

  const [signOutAllConfirm, setSignOutAllConfirm] = useState(false)
  const [signOutAllBusy, setSignOutAllBusy] = useState(false)

  const [devices, setDevices] = useState<LoginDeviceSummary[] | null>(null)
  const [deviceLimitInfo, setDeviceLimitInfo] = useState<{ pro: boolean; limit: number } | null>(null)
  const [devicesBusy, setDevicesBusy] = useState(false)

  useEffect(() => {
    if (!currentUser) {
      setDevices(null)
      setDeviceLimitInfo(null)
      return
    }
    let cancelled = false
    listDevices().then((result) => {
      if (cancelled || !result) return
      setDevices(result.devices)
      setDeviceLimitInfo({ pro: result.pro, limit: result.limit })
    })
    return () => {
      cancelled = true
    }
  }, [currentUser?.id])

  const handleRemoveDevice = async (device: LoginDeviceSummary) => {
    setDevicesBusy(true)
    const result = await removeDevice(device.id)
    setDevicesBusy(false)
    if (result.ok) {
      setDevices((current) => (current || []).filter((item) => item.id !== device.id))
      notify(`${device.label} was signed out.`, "success")
    } else {
      notify(result.error || "Could not remove that device.", "error")
    }
  }

  const [verificationCode, setVerificationCode] = useState("")
  const [verificationBusy, setVerificationBusy] = useState(false)
  const [verificationMessage, setVerificationMessage] = useState<{
    type: "success" | "error"
    text: string
  } | null>(null)

  // The avatar letter is visible text, so speech-input users need it in the
  // accessible name as well (WCAG 2.5.3).
  const avatarInitial = currentUser
    ? (currentUser.name || "U").slice(0, 1).toUpperCase()
    : "G"

  const [activeCurrency, setActiveCurrencyState] =
    useState<SupportedCurrency>(getActiveCurrency)

  // Admin & Database Settings State

  const [, setAdminConfigState] = useState(() => getAdminConfig())

  const [, setDbStatusState] = useState<DatabaseStatus | null>(null)

  const [adminEditName, setAdminEditName] = useState(
    () => getAdminConfig().name,
  )

  const [adminEditEmail, setAdminEditEmail] = useState(
    () => getAdminConfig().email,
  )

  const [adminCurrentPassword, setAdminCurrentPassword] = useState("")

  const [adminNewPassword, setAdminNewPassword] = useState("")

  const [adminConfirmPassword, setAdminConfirmPassword] = useState("")

  const [adminShowPass, setAdminShowPass] = useState(false)

  const [adminSaveLoading, setAdminSaveLoading] = useState(false)

  const [adminSaveMessage, setAdminSaveMessage] = useState<{
    type: "success" | "error"

    text: string
  } | null>(null)

  // The cached account only renders the shell; the server decides who keeps it.
  // Every boot-time read waits for that answer, otherwise an expired session
  // gets one last privileged request and a signed-out visitor sees a flash of
  // admin data.
  useEffect(() => {
    let cancelled = false

    void reconcileSessionWithServer().then(async (state) => {
      if (cancelled) return

      if (state === "signed-out") {
        notify("Your session expired. Please sign in again.", "info")
      }

      setCurrentUser(getCurrentUser())
      setSessionReady(true)

      // Both read the admin record, so they run together and share one request.
      const [status] = await Promise.all([
        initializeDatabaseSync(),
        syncToolTiersFromDatabase().catch(() => null),
      ])

      if (cancelled) return

      setDbStatusState(status)

      const cfg = getAdminConfig()

      setAdminConfigState(cfg)

      setAdminEditName(cfg.name)

      setAdminEditEmail(cfg.email)

      void syncLiveExchangeRate().catch(() => null)
      void syncUsersWithServer().catch(() => null)
    }).catch(() => {
      if (cancelled) return
      clearCurrentUser()
      setCurrentUser(null)
      setSessionReady(true)
      notify("Could not verify your session. Please sign in again.", "info")
    })

    const handleFocus = () => {
      syncUsersWithServer().catch(() => null)
      syncToolTiersFromDatabase().catch(() => null)
    }
    window.addEventListener("focus", handleFocus)
    return () => {
      cancelled = true
      window.removeEventListener("focus", handleFocus)
    }
  }, [notify])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const reference = params.get("reference") || params.get("trxref")
    if (!reference) return

    // Saved before verifying: the URL reference is stripped below, so a failed
    // verification needs this record to retry on the next load.
    savePendingPayment(reference)

    let cancelled = false
    void verifyLivePaystackPayment(reference)
      .then((payment) => {
        if (cancelled) return
        clearPendingPayment()
        // Settled by the webhook while the tab was closed: refresh entitlements
        // rather than claiming a failure.
        if (payment?.status === "already-settled") {
          void reconcileSessionWithServer().catch(() => null)
          notify("Payment received. Your purchase is already active.", "success")
          return
        }
        if (!adoptVerifiedPayment(payment)) return
        notify("Payment verified. Your purchase is now active.", "success")
      })
      .catch((error: any) => {
        if (!cancelled) notify(error?.message || "Payment verification is still pending.", "info")
      })
      .finally(() => {
        window.history.replaceState({}, "", window.location.pathname + window.location.hash)
      })

    return () => {
      cancelled = true
    }
  }, [notify])

  // Retries a saved reference from an earlier load whose browser verification failed.
  // The webhook normally settles first; this keeps a second chance for the buyer.
  useEffect(() => {
    if (!sessionReady || !currentUser) return

    const params = new URLSearchParams(window.location.search)
    if (params.get("reference") || params.get("trxref")) return

    const pending = loadPendingPayment()
    if (!pending) return

    let cancelled = false
    recordPendingAttempt()
    void verifyLivePaystackPayment(pending.reference)
      .then((payment) => {
        if (cancelled) return
        clearPendingPayment()
        if (payment?.status === "already-settled") {
          void reconcileSessionWithServer().catch(() => null)
          notify("Payment received. Your purchase is already active.", "success")
          return
        }
        if (!adoptVerifiedPayment(payment)) return
        notify("Payment verified. Your purchase is now active.", "success")
      })
      .catch(() => {
        // Keep the record for the next load; the webhook may settle it first.
      })

    return () => {
      cancelled = true
    }
  }, [sessionReady, currentUser, notify])

  useEffect(() => {
    const handleCurr = (e: any) => {
      if (e.detail) setActiveCurrencyState(e.detail)
    }

    window.addEventListener("masterfilepro-currency-changed", handleCurr)

    return () =>
      window.removeEventListener("masterfilepro-currency-changed", handleCurr)
  }, [])

  useEffect(() => {
    return onAuthStateChanged((user) => {
      setCurrentUser(user)

      if (user?.name) {
        setProfile(user.name.split(" ")[0])
      }
    })
  }, [])

  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      "scrollRestoration" in window.history
    ) {
      window.history.scrollRestoration = "manual"
    }

    const change = () => {
      setPage(pageFromLocation(window.location))
    }

    window.addEventListener("hashchange", change)
    window.addEventListener("popstate", change)

    return () => {
      window.removeEventListener("hashchange", change)
      window.removeEventListener("popstate", change)
    }
  }, [])

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return

    const media = window.matchMedia("(max-width: 960px)")
    const update = () => {
      setMobileViewport(media.matches)
      if (!media.matches) setMobile(false)
    }
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])

  useEffect(() => {
    if (!mobile || !mobileViewport) return

    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    const sidebar = document.getElementById("workspace-sidebar")
    document.body.style.overflow = "hidden"

    const getControls = () =>
      Array.from(
        sidebar?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) || [],
      ).filter((element) => element.getClientRects().length > 0)

    const frame = requestAnimationFrame(() => {
      const close = sidebar?.querySelector<HTMLElement>(".sidebar-close")
      ;(close || getControls()[0])?.focus()
    })

    const trapFocus = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobile(false)
        return
      }
      if (event.key !== "Tab") return
      const controls = getControls()
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (!first || !last) return
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener("keydown", trapFocus)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("keydown", trapFocus)
      document.body.style.overflow = previousOverflow
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true })
    }
  }, [mobile, mobileViewport])

  useEffect(() => {
    if (previousPageRef.current === page) return
    previousPageRef.current = page
    const frame = requestAnimationFrame(() => {
      document.getElementById("main-content")?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [page])

  useEffect(() => {
    document.documentElement.dataset.theme = theme

    document.documentElement.dataset.accent = accent

    const mode = theme === "light" ? "light" : "dark"

    const palette = brand.colors[mode]

    const tone = brand.accents[accent][mode]

    for (const [key, value] of Object.entries({
      "--accent": tone.accent,

      "--accent-hover": tone.accentHover,

      "--accent-text": tone.accentText,

      "--accent-soft": tone.accentSoft,

      "--accent-border": tone.accentBorder,

      "--accent-ink": tone.accentInk,

      "--accent-rgb": tone.accentRgb,

      "--bg": palette.background,

      "--surface": palette.surface,

      "--text": palette.text,
    }))
      document.documentElement.style.setProperty(key, value)

    persist("masterfilepro-theme", theme)

    persist("masterfilepro-theme-v2", theme)

    persist("masterfilepro-accent", accent)
  }, [theme, accent])

  useEffect(() => {
    updatePageMetadata(page)
  }, [page])

  useEffect(() => {
    persist("masterfilepro-sidebar", String(collapsed))
  }, [collapsed])

  useEffect(() => {
    const close = (event: PointerEvent) => {
      if (
        event.target instanceof Element &&
        !event.target.closest(".popover-wrap")
      ) {
        setMenu(false)

        setNotifications(false)

        setAccentMenu(false)
      }
    }

    document.addEventListener("pointerdown", close)

    return () => document.removeEventListener("pointerdown", close)
  }, [])

  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()

        window.history.pushState({}, "", pathForPage("all") || "/#all")

        setPage("all")

        setTimeout(() => document.getElementById("catalog-search")?.focus(), 50)
      }

      if (event.key === "Escape") {
        setMenu(false)

        setNotifications(false)

        setAccentMenu(false)

        setMobile(false)
      }
    }

    window.addEventListener("keydown", shortcut)

    return () => window.removeEventListener("keydown", shortcut)
  }, [])

  const pageScrollPositions = useRef<Map<string, number>>(new Map())

  const isRestoringScroll = useRef(false)

  // Reloads start from a fresh ref, so hydrate the positions saved for this
  // tab before the restore effect below runs.

  useEffect(() => {
    pageScrollPositions.current = readScrollPositions()
  }, [])

  // Continuously record scroll position of the active page (unless currently restoring)

  useEffect(() => {
    if (typeof window === "undefined") return

    let ticking = false

    let lastPersisted = 0

    const persistNow = () => writeScrollPositions(pageScrollPositions.current)

    const handleScroll = () => {
      if (isRestoringScroll.current) return

      if (!ticking) {
        window.requestAnimationFrame(() => {
          if (!isRestoringScroll.current) {
            const currentY =
              window.scrollY || document.documentElement.scrollTop || 0

            pageScrollPositions.current.set(scrollKeyFor(page), currentY)

            const now = performance.now()

            if (now - lastPersisted > 250) {
              lastPersisted = now

              persistNow()
            }
          }

          ticking = false
        })

        ticking = true
      }
    }

    window.addEventListener("scroll", handleScroll, { passive: true })

    window.addEventListener("pagehide", persistNow)

    return () => {
      window.removeEventListener("scroll", handleScroll)

      window.removeEventListener("pagehide", persistNow)
    }
  }, [page])

  // Restore scroll position whenever `page` changes

  useEffect(() => {
    if (typeof window === "undefined") return

    const isTool = tools.some((t) => t.id === page)

    if (isTool) {
      isRestoringScroll.current = false

      window.scrollTo({ top: 0, behavior: "instant" })
    } else {
      const savedY = pageScrollPositions.current.get(scrollKeyFor(page))

      if (typeof savedY === "number" && savedY > 0) {
        isRestoringScroll.current = true

        let attempts = 0

        const maxAttempts = 40

        let timer: ReturnType<typeof setTimeout> | null = null

        // Lazy chunks and admin data can arrive after the first paint, so keep
        // retrying briefly; also stop fighting the visitor if they scroll.
        const stop = () => {
          isRestoringScroll.current = false

          if (timer) clearTimeout(timer)

          window.removeEventListener("wheel", stop)

          window.removeEventListener("touchstart", stop)

          window.removeEventListener("keydown", stop)
        }

        window.addEventListener("wheel", stop, { passive: true })

        window.addEventListener("touchstart", stop, { passive: true })

        window.addEventListener("keydown", stop)

        const restore = () => {
          window.scrollTo({ top: savedY, behavior: "instant" })

          const currentY =
            window.scrollY || document.documentElement.scrollTop || 0

          attempts++

          if (
            Math.abs(currentY - savedY) < 10 ||
            document.documentElement.scrollHeight >=
              savedY + window.innerHeight ||
            attempts >= maxAttempts
          ) {
            stop()

            return
          }

          timer = setTimeout(restore, attempts < 8 ? 16 : 60)
        }

        timer = setTimeout(restore, 0)

        return stop
      }
    }
  }, [page])

  const [stagedFiles, setStagedFiles] = useState<File[]>([])

  function navigate(id: string, initialFiles?: File[]) {
    if (typeof window !== "undefined") {
      const currentScroll =
        window.scrollY || document.documentElement.scrollTop || 0

      pageScrollPositions.current.set(scrollKeyFor(page), currentScroll)

      writeScrollPositions(pageScrollPositions.current)
    }

    if (initialFiles && initialFiles.length > 0) {
      setStagedFiles(initialFiles)
      setStagingToken((value) => value + 1)
    } else {
      setStagedFiles([])
    }

    const path = pathForPage(id)
    // Tabs on one merged card replace the current entry so Back exits the card
    // instead of retracing every tool the user opened inside it.
    if (isSameFamilySwitch(page.split("?")[0], id)) {
      window.history.replaceState({}, "", path || `/#${id}`)
    } else {
      window.history.pushState({}, "", path || `/#${id}`)
    }

    setPage(id)

    setMobile(false)

    setMenu(false)

    setQuery("")

    setFilter("All tools")
  }

  const pageRoute = page.split("?")[0]
  const pageQuery = page.includes("?") ? page.slice(page.indexOf("?") + 1) : ""
  const customPage = getCustomPageBySlug(pageRoute)

  const selected = tools.find((t) => t.id === pageRoute)

  const isPaywallActive =
    (page === "audio-text" && !canUseToolNow("audio-text", currentUser)) ||
    (page === "visitor-pass" &&
      !canUseToolNow("visitor-pass", currentUser)) ||
    Boolean(selected?.available && !canUseToolNow(selected.id, currentUser))

  const heading =
    navItems.find((n) => n.id === page)?.name ||
    (page === "settings"
      ? "Settings"
      : page === "activity"
        ? "Activity"
        : page === "admin" || page.startsWith("admin-")
          ? page === "admin-integrations"
            ? "Payment Gateways & APIs"
            : page === "admin-transactions"
              ? "Transactions"
              : page === "admin-apis"
              ? "PDF & Cloud APIs"
              : page === "admin-users"
                ? "User Approvals"
                : page === "admin-pages"
                  ? "Page Manager"
                  : page === "admin-settings"
                    ? "Database & Settings"
                    : "Admin Dashboard"
          : customPage?.title ||
            selected?.name ||
            (page === "help" ? "Help & resources" : "Page not found"))

  const category: Category | undefined =
    page === "files"
      ? "File tools"
      : page === "qr-tools"
        ? "QR tools"
        : page === "ai"
          ? "AI text tools"
          : page === "audio"
            ? "Audio tools"
            : undefined

  // Mirrored directions and related-tool families share their head card; every
  // member keeps its own route, so search still lands on the right tool.
  const catalogTools = useMemo(
    () => tools.filter((t) => !isConverterTail(t.id) && !isFamilyTail(t.id)),
    [],
  )
  const toolsById = useMemo(
    () => new Map(tools.map((t) => [t.id, t])),
    [],
  )

  const filtered = useMemo(
    () =>
      catalogTools.filter(
        (t) =>
          (category
            ? t.category === category
            : filter === "All tools" || t.category === filter) &&
          [
            t.name,
            t.description,
            ...[...converterMemberIds(t.id), ...familyMemberIds(t.id)].map(
              (id) => toolsById.get(id)?.name ?? "",
            ),
          ]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),

    [catalogTools, toolsById, category, filter, query],
  )

  const activityContent = (
    <section className="panel activity-panel">
      <div className="section-heading">
        <div>
          <h2>Recent activity</h2>
          <p>Your latest work, all in one place.</p>
        </div>
        {page !== "activity" && (
          <button className="text-button" onClick={() => navigate("activity")}>
            View activity <ArrowRight size={15} />
          </button>
        )}
      </div>
      {activity.length ? (
        <div className="activity-list">
          {activity.map((item, i) => (
            <div key={i}>
              <span className="small-icon">
                <FileText size={20} />
              </span>
              <span>
                <strong>{item.name}</strong>
                <small>Completed this session · {item.time}</small>
              </span>
              <span className="live-badge">Completed</span>
            </div>
          ))}
        </div>
      ) : (
        <div className="activity-empty">
          <div className="empty-icon">
            <Activity size={22} />
          </div>
          <div>
            <strong>A fresh start. Make something happen.</strong>
            <p>Tools you use in this session will show up here.</p>
          </div>
          <button onClick={() => navigate("all")}>
            Explore tools <ArrowUpRight size={16} />
          </button>
        </div>
      )}
    </section>
  )

  if (["sign-in", "sign-up", "reset-password"].includes(page))
    return (
      <AuthPage
        key={page}
        mode={page as AuthPageMode}
        theme={theme}
        toggleTheme={() => setTheme(theme === "dark" ? "light" : "dark")}
        navigate={navigate}
        currentUser={currentUser}
        onAuthSuccess={(user) => {
          setCurrentUser(user)

          if (user.role === "admin" || user.role === "sub-admin") {
            navigate("admin")
          } else {
            const redirect =
              typeof sessionStorage !== "undefined"
                ? sessionStorage.getItem("masterfilepro-post-auth-redirect")
                : null
            if (redirect) {
              sessionStorage.removeItem("masterfilepro-post-auth-redirect")
              navigate(redirect)
            } else {
              navigate("overview")
            }
          }
        }}
      />
    )

  if (page.startsWith("showcase") || page.startsWith("image-qr"))
    return (
      <Suspense fallback={<RouteLoading />}>
        <ImageShowcaseViewer />
      </Suspense>
    )

  if (page.startsWith("sign/") && page.length > 5)
    return (
      <Suspense fallback={<RouteLoading />}>
        <SignerPortal token={page.slice(5)} />
      </Suspense>
    )

  if (!sessionReady && (page === "admin" || page.startsWith("admin-")))
    return <RouteLoading />

  const isAdmin =
    currentUser?.role === "admin" || currentUser?.role === "sub-admin"

  return (
    <div
      className={`app-shell ${collapsed ? "is-collapsed" : ""}`}
      data-page={page}
    >
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()

          document.getElementById("main-content")?.focus()
        }}
      >
        Skip to content
      </a>
      {mobile && (
        <button
          className="mobile-scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <aside
        id="workspace-sidebar"
        className={`sidebar ${mobile ? "mobile-open" : ""}`}
        role={mobile ? "dialog" : undefined}
        aria-modal={mobile || undefined}
        aria-label="Workspace navigation"
        inert={mobileViewport && !mobile ? true : undefined}
      >
        {mobile && (
          <button
            type="button"
            className="sidebar-close icon-button"
            aria-label="Close navigation"
            onClick={() => setMobile(false)}
          >
            <X size={19} />
          </button>
        )}
        <div className="sidebar-scroll">
          <button
            className="brand"
            onClick={() => navigate(isAdmin ? "admin" : "overview")}
            style={{
              display: "flex",

              alignItems: "center",

              width: "100%",

              textDecoration: "none",

              border: "none",

              background: "none",

              cursor: "pointer",
            }}
          >
            {collapsed ? (
              <MasterfileLogo variant="icon" size="sm" height={28} />
            ) : (
              <MasterfileLogo
                variant="full"
                size="md"
                height={30}
                theme={theme === "light" ? "light" : "dark"}
              />
            )}
          </button>
          <button
            className="workspace-switch"
            onClick={() => {
              if (isAdmin) {
                navigate("admin")
              } else {
                navigate("settings")
              }
            }}
          >
            <span
              className="workspace-avatar"
              style={
                isAdmin
                  ? {
                      background:
                        "linear-gradient(135deg, #06204D 0%, #0A2558 100%)",

                      color: "var(--accent)",

                      border: "1.5px solid var(--accent)",

                      fontWeight: 800,
                    }
                  : undefined
              }
            >
              M
            </span>
            <span>
              Masterfile Pro Workspace
              <small>
                {isAdmin
                  ? currentUser?.role === "sub-admin"
                    ? "Sub-Administrator"
                    : "Administrator (Full Access)"
                  : currentUser?.subscriptionTier === "pro"
                    ? "Pro plan"
                    : currentUser
                      ? "Standard plan"
                      : "Free plan"}
              </small>
            </span>
            <ChevronDown size={15} />
          </button>
          <nav>
            {isAdmin && (
              <>
                <div className="nav-label">ADMINISTRATION</div>
                <button
                  key="admin"
                  className={
                    page === "admin" || page.startsWith("admin-")
                      ? "active"
                      : ""
                  }
                  onClick={() => navigate("admin")}
                  aria-current={page === "admin" || page.startsWith("admin-") ? "page" : undefined}
                  style={{ color: "var(--accent)", fontWeight: 600 }}
                >
                  <ShieldCheck size={18} />
                  <span>Admin Portal</span>
                </button>
                <div className="nav-divider" />
              </>
            )}

            <div className="nav-label">
              {isAdmin ? "WORKSTATION" : "WORKSPACE"}
            </div>
            {navItems.map((n) => (
              <button
                title={collapsed ? n.name : undefined}
                key={n.id}
                aria-label={
                  n.id === "all"
                    ? `${n.name} ${catalogTools.length}`
                    : n.id === "ai"
                      ? `${n.name} NEW`
                      : n.name
                }
                className={page === n.id ? "active" : ""}
                aria-current={page === n.id ? "page" : undefined}
                onClick={() => navigate(n.id)}
              >
                {/* The trailing space keeps textContent ("All tools 41") aligned with
                    the aria-label; without it axe reports label-content-name-mismatch. */}
                <n.icon size={18} />
                <span>{n.name}</span>{" "}
                {n.id === "all" && <small>{catalogTools.length}</small>}
                {n.id === "ai" && <span className="new-label">NEW</span>}
              </button>
            ))}
            <div className="nav-divider" />
            {[
              { id: "documents", name: "My documents", icon: FileText },

              { id: "activity", name: "Activity", icon: Activity },
            ].map((n) => (
              <button
                key={n.id}
                aria-label={n.name}
                className={page === n.id ? "active" : ""}
                aria-current={page === n.id ? "page" : undefined}
                onClick={() => navigate(n.id)}
              >
                <n.icon size={18} />
                <span>{n.name}</span>
              </button>
            ))}
            {getPublishedCustomPages()

              .filter((p) => p.showInNav)

              .map((p) => (
                <button
                  key={p.slug}
                  aria-label={p.navTitle || p.title}
                  className={page === p.slug ? "active" : ""}
                  onClick={() => navigate(p.slug)}
                >
                  <FileText size={18} />
                  <span>{p.navTitle || p.title}</span>
                </button>
              ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="flow-card">
              <span className="small-spark">
                <Sparkles size={17} />
              </span>
              <h3>
                {isAdmin ? "Admin & Tools Ready." : "A little less busywork."}
              </h3>
              <p>
                {isAdmin
                  ? "All workstation tools & gateway integrations at your disposal."
                  : "A little more possibility. Find your next favorite tool."}
              </p>
              <button onClick={() => navigate("all")}>
                Explore the toolkit <ArrowUpRight size={15} />
              </button>
            </div>
            <button
              className="bottom-nav"
              aria-label="Settings"
              aria-current={page === "settings" ? "page" : undefined}
              onClick={() => navigate("settings")}
            >
              <Settings size={18} />
              <span>Settings</span>
            </button>
            <button
              className="bottom-nav"
              aria-label="Help & resources"
              aria-current={page === "help" ? "page" : undefined}
              onClick={() => navigate("help")}
            >
              <HelpCircle size={18} />
              <span>Help & resources</span>
              <ArrowUpRight size={14} />
            </button>
            <button
              className="user-profile"
              onClick={() =>
                currentUser
                  ? isAdmin
                    ? navigate("admin")
                    : navigate("settings")
                  : navigate("sign-in")
              }
            >
              <span
                className="avatar"
                style={
                  isAdmin
                    ? {
                        background:
                          "linear-gradient(135deg, #06204D 0%, #0A2558 100%)",

                        color: "var(--accent)",

                        border: "1.5px solid var(--accent)",

                        fontWeight: 800,
                      }
                    : undefined
                }
              >
                {isAdmin ||
                currentUser?.name?.includes("Masterfilepro") ||
                currentUser?.name?.includes("Masterfilepro")
                  ? "M"
                  : currentUser
                    ? (currentUser.name || "M").slice(0, 1).toUpperCase()
                    : "M"}
              </span>
              <span>
                {isAdmin ||
                currentUser?.name?.includes("Masterfilepro") ||
                currentUser?.name?.includes("Masterfilepro") ||
                currentUser?.name?.includes("Masterfile Pro")
                  ? currentUser?.name &&
                    !currentUser.name.includes("Masterfilepro") &&
                    !currentUser.name.includes("Masterfilepro")
                    ? currentUser.name
                    : "Masterfile Pro Administrator"
                  : currentUser
                    ? currentUser.name
                    : "Guest"}
                <small>
                  {isAdmin
                    ? currentUser?.role === "sub-admin"
                      ? "Sub-Administrator"
                      : "Administrator"
                    : currentUser
                      ? currentUser.email
                      : "Not signed in"}
                </small>
              </span>
              <ChevronDown size={15} />
            </button>
          </div>
        </div>
        <button
          className="collapse-control"
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          onClick={() => setCollapsed(!collapsed)}
        >
          <PanelLeftClose size={15} />
        </button>
      </aside>
      <div className="main-shell" inert={mobileViewport && mobile ? true : undefined}>
        <header className="topbar">
          <div className="breadcrumbs" aria-label="Breadcrumb navigation">
            <button
              className="mobile-menu icon-button"
              aria-label="Open navigation"
              aria-expanded={mobile}
              aria-controls="workspace-sidebar"
              onClick={() => {
                setMenu(false)
                setNotifications(false)
                setAccentMenu(false)
                setMobile(true)
              }}
            >
              <Menu size={20} />
            </button>
            <button
              type="button"
              className="breadcrumb-link breadcrumb-root"
              onClick={() => navigate("overview")}
              title="Return to Workspace Overview"
              aria-label="Return to Workspace Overview"
            >
              Workspace
            </button>
            <span className="breadcrumb-slash">/</span>
            <strong>{heading}</strong>
          </div>
          <div className="top-actions">
            <button
              className="top-search"
              onClick={() => {
                navigate("all")

                setTimeout(
                  () => document.getElementById("catalog-search")?.focus(),

                  50,
                )
              }}
            >
              <Search size={15} />
              <span>Find a tool</span>
              <kbd>⌘ K</kbd>
            </button>
            {isAdmin && (
              <button
                type="button"
                className="top-admin-shortcut"
                onClick={() => navigate("admin")}
                style={{
                  display: "inline-flex",

                  alignItems: "center",

                  gap: "6px",

                  padding: "5px 12px",

                  borderRadius: "20px",

                  background: "rgba(var(--accent-rgb), 0.12)",

                  color: "var(--accent)",

                  fontSize: "12px",

                  fontWeight: 600,

                  border: "1px solid rgba(var(--accent-rgb), 0.25)",

                  cursor: "pointer",
                }}
                title="Open Admin Dashboard"
                aria-label="Open Admin Dashboard"
              >
                <ShieldCheck size={14} />
                <span>Admin Console</span>
              </button>
            )}
            <div className="top-divider" />
            {/* Header Currency Switcher */}
            <div
              className="currency-header-switch"
              style={{
                display: "inline-flex",

                alignItems: "center",

                background: "var(--surface)",

                border: "1px solid var(--border)",

                borderRadius: "20px",

                padding: "2px",

                gap: "2px",
              }}
              title="Change platform currency (USD / Ghanaian Cedi)"
            >
              <button
                type="button"
                onClick={() => {
                  setActiveCurrency("USD")

                  setActiveCurrencyState("USD")
                }}
                style={{
                  padding: "3px 8px",

                  borderRadius: "16px",

                  border: "none",

                  background:
                    activeCurrency === "USD" ? "var(--accent)" : "transparent",

                  color: activeCurrency === "USD" ? "var(--accent-ink)" : "var(--muted)",

                  cursor: "pointer",

                  fontSize: "11px",

                  fontWeight: 700,

                  display: "flex",

                  alignItems: "center",

                  gap: "4px",
                }}
              >
                <span>🇺🇸</span>
                <span>$</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveCurrency("GHS")

                  setActiveCurrencyState("GHS")
                }}
                style={{
                  padding: "3px 8px",

                  borderRadius: "16px",

                  border: "none",

                  background:
                    activeCurrency === "GHS" ? "var(--accent)" : "transparent",

                  color: activeCurrency === "GHS" ? "var(--accent-ink)" : "var(--muted)",

                  cursor: "pointer",

                  fontSize: "11px",

                  fontWeight: 700,

                  display: "flex",

                  alignItems: "center",

                  gap: "4px",
                }}
              >
                <span>🇬🇭</span>
                <span>GH₵</span>
              </button>
            </div>
            <button
              className="icon-button"
              aria-label="Toggle color theme"
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun size={18} /> : <Moon size={18} />}
            </button>
            <div className="popover-wrap">
              <button
                className="icon-button"
                aria-label="Accent colour"
                aria-expanded={accentMenu}
                onClick={() => setAccentMenu(!accentMenu)}
              >
                <Palette size={18} />
              </button>
              {accentMenu && (
                <div className="popover popover-accent">
                  <strong>Accent colour</strong>
                  <div
                    className="accent-swatches"
                    role="group"
                    aria-label="Accent colour"
                  >
                    {Object.entries(brand.accents).map(([id, tone]) => (
                      <button
                        key={id}
                        type="button"
                        className={
                          accent === id
                            ? "accent-swatch is-selected"
                            : "accent-swatch"
                        }
                        style={{
                          background:
                            tone[theme === "light" ? "light" : "dark"].accent,
                        }}
                        title={tone.label}
                        aria-label={`${tone.label} accent`}
                        aria-pressed={accent === id}
                        onClick={() => setAccent(id as AccentId)}
                      />
                    ))}
                  </div>
                  <p>Changes the brand colour only, on any screen.</p>
                </div>
              )}
            </div>
            <div className="popover-wrap">
              <button
                className="icon-button"
                aria-label="Notifications"
                aria-expanded={notifications}
                onClick={() => setNotifications(!notifications)}
              >
                <Bell size={18} />
              </button>
              {notifications && (
                <div className="popover">
                  <strong>You're all caught up</strong>
                  <p>No notifications right now.</p>
                </div>
              )}
            </div>
            <div className="popover-wrap">
              <button
                className="avatar top-avatar"
                aria-label={`Account menu, ${avatarInitial}`}
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                {avatarInitial}
              </button>
              {menu && (
                <div className="popover popover-user">
                  <div className="popover-user-header">
                    <span className="avatar">{avatarInitial}</span>
                    <div className="popover-user-meta">
                      <strong>{currentUser ? currentUser.name : "Guest"}</strong>
                      <p className="popover-email">
                        {currentUser ? currentUser.email : "Not signed in"}
                      </p>
                    </div>
                  </div>
                  {currentUser ? (
                    <div className="popover-badge">
                      {currentUser.provider === "google" && (
                        <GoogleIcon size={13} />
                      )}
                      <span>
                        {currentUser.role === "admin"
                          ? "Administrator Account"
                          : currentUser.provider === "google"
                            ? "Google Account Active"
                            : "Masterfile Pro Account Active"}
                      </span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="popover-google-btn"
                      onClick={() => {
                        setMenu(false)

                        navigate("sign-in")
                      }}
                    >
                      <GoogleIcon size={14} />
                      <span>Sign in with Google</span>
                    </button>
                  )}
                  {currentUser && currentUser.emailVerified === false && (
                    <button
                      onClick={() => {
                        setMenu(false)

                        navigate("settings")
                      }}
                    >
                      Verify your email <ShieldCheck size={14} />
                    </button>
                  )}
                  <div className="popover-divider" />
                  {!currentUser ? (
                    <>
                      <button onClick={() => navigate("sign-in")}>
                        Sign in with email <ArrowRight size={14} />
                      </button>
                      <button onClick={() => navigate("sign-up")}>
                        Create an account <ArrowUpRight size={14} />
                      </button>
                    </>
                  ) : null}
                  {isAdmin ? (
                    <button
                      onClick={() => {
                        setMenu(false)

                        navigate("admin")
                      }}
                    >
                      Admin Portal <ShieldCheck size={14} />
                    </button>
                  ) : (
                    <>
                      <button onClick={() => navigate("settings")}>
                        Account settings <ArrowUpRight size={14} />
                      </button>
                      <button onClick={() => navigate("activity")}>
                        Session activity <Activity size={14} />
                      </button>
                    </>
                  )}
                  {currentUser && (
                    <>
                      <div className="popover-divider" />
                      <button
                        type="button"
                        className="popover-signout"
                        onClick={() => {
                          signOut()

                          setCurrentUser(null)

                          setMenu(false)

                          notify("Signed out of administrator account.", "info")

                          navigate("sign-in")
                        }}
                      >
                        Sign out <LogOut size={14} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </header>
        <main
          id="main-content"
          tabIndex={-1}
          className={isPaywallActive ? "paywall-active" : ""}
        >
          {page === "overview" ? (
            <Overview navigate={navigate} activity={activity} />
          ) : ["all", "files", "qr-tools", "ai", "audio"].includes(page) ? (
            <div
              className={`page-enter${page === "qr-tools" ? " qr-hub" : ""}`}
            >
              <div className="eyebrow">THE TOOLKIT</div>
              <h1>
                {page === "all" ? "A tool for every next step." : heading}
              </h1>
              <p className="page-subtitle">
                Find a little more possibility in your everyday.
              </p>
              <div className="directory-search">
                <Search size={20} />
                <input
                  id="catalog-search"
                  aria-label="Search the tool catalog"
                  placeholder="Search tools by name or description…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button
                    aria-label="Clear search"
                    onClick={() => setQuery("")}
                  >
                    <X size={17} />
                  </button>
                )}
              </div>
              {!category && (
                <div className="category-tabs">
                  {["All tools", ...categories].map((c) => {
                    const isSelected = filter === c

                    const tabColor = isSelected
                      ? c === "File tools"
                        ? "selected tab-blue"
                        : c === "QR tools"
                          ? "selected tab-teal"
                          : c === "AI text tools"
                            ? "selected tab-violet"
                            : c === "Audio tools"
                              ? "selected tab-amber"
                              : "selected tab-popular"
                      : ""

                    return (
                      <button
                        key={c}
                        className={tabColor}
                        onClick={() => setFilter(c as Category | "All tools")}
                      >
                        {c}
                      </button>
                    )
                  })}
                </div>
              )}
              <div className="directory-meta">
                {filtered.length} tools{" "}
                <span>Local tools + clearly labeled service integrations</span>
              </div>
              <div className="tool-grid">
                {filtered.map((t) => (
                  <ToolCard
                    key={t.id}
                    tool={t}
                    navigate={navigate}
                    currentUser={currentUser}
                    converter={converterGroupFor(t.id)}
                    family={toolFamilyFor(t.id)}
                  />
                ))}
              </div>
              {(page === "qr-tools" || (!category && filter === "QR tools")) && (
                <div style={{ marginTop: "28px" }}>
                  <div className="directory-meta" style={{ marginBottom: "12px" }}>
                    QR Studio Generators{" "}
                    <span>Open QR Code Studio directly in any format</span>
                  </div>
                  <div className="tool-grid">
                    {[
                      {
                        mode: "URL",
                        name: "URL / Website QR",
                        desc: "Link any website, menu, form, or landing page to a scannable QR code.",
                        badge: "URL",
                      },
                      {
                        mode: "Image / Photo Showcase",
                        name: "Image / Photo Showcase QR",
                        desc: "Design a mobile photo gallery landing page with an instant QR code.",
                        badge: "SHOWCASE",
                      },
                      {
                        mode: "Wi-Fi",
                        name: "Wi-Fi Network QR",
                        desc: "Let guests scan to join your Wi-Fi network without typing passwords.",
                        badge: "WI-FI",
                      },
                      {
                        mode: "WhatsApp",
                        name: "WhatsApp Chat QR",
                        desc: "Start a WhatsApp conversation with a pre-filled message on scan.",
                        badge: "CHAT",
                      },
                      {
                        mode: "Email",
                        name: "Email QR",
                        desc: "Open a pre-addressed email draft with subject and message.",
                        badge: "EMAIL",
                      },
                      {
                        mode: "Text",
                        name: "Plain Text QR",
                        desc: "Encode notes, serial numbers, instructions, or offline text.",
                        badge: "TEXT",
                      },
                    ]
                      .filter((q) =>
                        `${q.name} ${q.desc}`
                          .toLowerCase()
                          .includes(query.toLowerCase()),
                      )
                      .map((q) => (
                        <button
                          key={q.mode}
                          className="tool-card theme-teal"
                          onClick={() => {
                            try {
                              window.sessionStorage?.setItem(
                                "masterfilepro-qr-kind-preset",
                                q.mode,
                              )
                            } catch {}
                            navigate("qr")
                          }}
                        >
                          <div className="tool-card-top">
                            <span className="tool-badge-box color-teal">
                              <QrCode size={18} />
                            </span>
                            <span className="badge-live">{q.badge}</span>
                          </div>
                          <h3>{q.name}</h3>
                          <p>{q.desc}</p>
                          <div className="tool-card-bottom">
                            <span className="category-label">
                              QR Code Studio
                            </span>
                            <span className="tool-action">
                              Open <ArrowUpRight size={14} />
                            </span>
                          </div>
                        </button>
                      ))}
                  </div>
                </div>
              )}
              {!filtered.length && (
                <div className="panel coming-soon">
                  <Search size={32} />
                  <h2>No tools found</h2>
                  <p>Try another search or change your category.</p>
                  <button
                    className="primary"
                    onClick={() => {
                      setQuery("")

                      setFilter("All tools")
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              )}
            </div>
          ) : page === "activity" ? (
            <>
              <div className="eyebrow">YOUR WORKSPACE</div>
              <h1>A little progress, in one place.</h1>
              <p className="page-subtitle">
                Real activity from your current session. Nothing made up.
              </p>
              {activityContent}
              {activity.length > 0 && (
                <button
                  className="text-button clear-activity"
                  onClick={() => {
                    if (
                      window.confirm(
                        "Clear activity from this session? This cannot be undone.",
                      )
                    ) {
                      setActivity([])

                      notify("Session activity cleared.")
                    }
                  }}
                >
                  Clear session activity <X size={14} />
                </button>
              )}
            </>
          ) : page === "settings" ? (
            <div className="page-enter">
              <div className="eyebrow">MAKE IT YOURS</div>
              <h1>Workspace settings</h1>
              <p className="page-subtitle">
                A few small details. A space that feels like you.
              </p>
              <div className="panel settings-panel">
                <h2>Account & Authentication</h2>
                {currentUser ? (
                  <div className="settings-account-card">
                    <h3>
                      {currentUser.provider === "google" ? (
                        <>
                          <GoogleIcon size={16} /> Connected Google Account
                        </>
                      ) : isAdmin ? (
                        <>
                          <ShieldCheck size={16} color="#00C9B7" />{" "}
                          Administrator Account (Pro)
                        </>
                      ) : (
                        <>
                          <ShieldCheck size={16} color="#3b82f6" /> Email
                          Account (
                          {currentUser.subscriptionTier === "pro"
                            ? "Pro"
                            : "Standard"}
                          )
                        </>
                      )}
                    </h3>
                    <div className="settings-account-row">
                      <span>Account Name</span>
                      <strong>{currentUser.name}</strong>
                    </div>
                    <div className="settings-account-row">
                      <span>Email Address</span>
                      <span className="settings-account-badge">
                        <ShieldCheck size={13} /> {currentUser.email}
                      </span>
                    </div>
                    <div className="settings-account-row">
                      <span>Role & Privileges</span>
                      <strong
                        style={{ color: isAdmin ? "var(--accent)" : "inherit" }}
                      >
                        {isAdmin
                          ? "Root Administrator"
                          : currentUser.role || "User"}
                      </strong>
                    </div>
                    <div className="settings-account-row">
                      <span>Status</span>
                      {currentUser.emailVerified === false ? (
                        <span
                          className="live-badge"
                          style={{ background: "rgba(245, 158, 11, 0.16)", color: "#b45309" }}
                        >
                          Email not verified
                        </span>
                      ) : (
                        <span className="live-badge">Verified & Active</span>
                      )}
                    </div>
                    {currentUser.emailVerified === false && (
                      <div className="settings-backup-access">
                        <div className="settings-backup-heading">
                          <div>
                            <h4>
                              <ShieldCheck size={14} /> Confirm your email
                            </h4>
                            <p id="email-verification-description">
                              Cloud tools stay locked until you confirm{" "}
                              {currentUser.email} with the 6-digit code we
                              emailed. Built-in tools keep working.
                            </p>
                          </div>
                        </div>
                        {verificationMessage && (
                          <div
                            className={`settings-backup-message ${verificationMessage.type}`}
                            role={verificationMessage.type === "error" ? "alert" : "status"}
                          >
                            {verificationMessage.type === "success" && <CheckCircle2 size={14} />}
                            {verificationMessage.type === "error" && <AlertCircle size={14} />}
                            {verificationMessage.text}
                          </div>
                        )}
                        <form
                          className="settings-backup-form"
                          aria-describedby="email-verification-description"
                          onSubmit={async (event) => {
                            event.preventDefault()
                            setVerificationMessage(null)
                            if (!verificationCode.trim().match(/^\d{6}$/)) {
                              setVerificationMessage({ type: "error", text: "Enter the 6-digit code from the email." })
                              return
                            }
                            setVerificationBusy(true)
                            try {
                              const result = await verifyEmail(currentUser.email, verificationCode)
                              if (!result.ok) throw new Error(result.error || "That code did not work.")
                              setVerificationCode("")
                              setVerificationMessage({
                                type: "success",
                                text: result.message || "Email verified.",
                              })
                              await reconcileSessionWithServer()
                              setCurrentUser(getCurrentUser())
                              notify("Email verified. Cloud processing is now available.", "success")
                            } catch (error: any) {
                              setVerificationMessage({
                                type: "error",
                                text: error?.message || "Could not verify that code.",
                              })
                            } finally {
                              setVerificationBusy(false)
                            }
                          }}
                        >
                          <div className="settings-backup-field">
                            <label htmlFor="email-verification-code">Verification code</label>
                            <input
                              id="email-verification-code"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              value={verificationCode}
                              onChange={(event) => setVerificationCode(event.target.value.replace(/\D/g, ""))}
                              placeholder="6-digit code"
                            />
                          </div>
                          <div className="settings-backup-actions">
                            <button
                              type="button"
                              className="secondary"
                              disabled={verificationBusy}
                              onClick={async () => {
                                setVerificationMessage(null)
                                setVerificationBusy(true)
                                try {
                                  const result = await resendVerificationEmail()
                                  if (!result.ok) throw new Error(result.error || "Could not resend the code.")
                                  setVerificationMessage({
                                    type: "success",
                                    text: result.message || "Verification code sent.",
                                  })
                                } catch (error: any) {
                                  setVerificationMessage({
                                    type: "error",
                                    text: error?.message || "Could not resend the code.",
                                  })
                                } finally {
                                  setVerificationBusy(false)
                                }
                              }}
                            >
                              Resend code
                            </button>
                            <button
                              type="submit"
                              className="primary"
                              disabled={verificationBusy || verificationCode.length !== 6}
                            >
                              {verificationBusy ? "Checking…" : "Verify email"}
                            </button>
                          </div>
                        </form>
                      </div>
                    )}
                    {currentUser && (
                      <div style={{ marginBottom: "16px" }}>
                        <strong style={{ display: "block", fontSize: "13px", marginBottom: "4px" }}>
                          Devices
                        </strong>
                        <p style={{ margin: "0 0 10px", fontSize: "12px", color: "var(--muted)" }}>
                          {deviceLimitInfo?.pro
                            ? `Pro keeps ${deviceLimitInfo.limit} devices signed in. Removing one signs it out immediately.`
                            : "Browsers and phones that signed in to this account recently."}
                        </p>
                        {devices === null ? (
                          <p style={{ margin: 0, fontSize: "12px", color: "var(--muted)" }}>
                            Loading devices…
                          </p>
                        ) : devices.length === 0 ? (
                          <p style={{ margin: 0, fontSize: "12px", color: "var(--muted)" }}>
                            No devices recorded yet. They appear after your next sign-in.
                          </p>
                        ) : (
                          <div style={{ display: "grid", gap: "8px" }}>
                            {devices.map((device) => (
                              <div
                                key={device.id}
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  alignItems: "center",
                                  gap: "10px",
                                  padding: "10px 12px",
                                  border: "1px solid var(--border)",
                                  borderRadius: "10px",
                                  background: "var(--surface)",
                                }}
                              >
                                <span>
                                  <strong style={{ display: "block", fontSize: "13px" }}>
                                    {device.label}
                                    {device.current ? " (this device)" : ""}
                                  </strong>
                                  <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                                    Last used {deviceLastSeenLabel(device.lastSeenAt)}
                                    {device.maskedIp ? ` · ${device.maskedIp}` : ""}
                                  </span>
                                </span>
                                {!device.current && (
                                  <button
                                    type="button"
                                    className="secondary"
                                    disabled={devicesBusy}
                                    onClick={() => handleRemoveDevice(device)}
                                    style={{ padding: "6px 10px", fontSize: "12px" }}
                                  >
                                    Remove
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    <div
                      style={{
                        display: "flex",
                        gap: "10px",
                        flexWrap: "wrap",
                        alignItems: "center",
                      }}
                    >
                      <button
                        type="button"
                        className="settings-signout-btn"
                        onClick={() => {
                          signOut()

                          setCurrentUser(null)

                          notify("Signed out of session.")
                        }}
                      >
                        Sign out <LogOut size={13} />
                      </button>
                      {!signOutAllConfirm ? (
                        <button
                          type="button"
                          className="settings-signout-btn"
                          onClick={() => setSignOutAllConfirm(true)}
                        >
                          Sign out of all devices <LogOut size={13} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="settings-signout-btn"
                          disabled={signOutAllBusy}
                          onClick={async () => {
                            setSignOutAllBusy(true)
                            const ok = await signOutEverywhere()
                            setSignOutAllBusy(false)
                            setSignOutAllConfirm(false)
                            setCurrentUser(null)
                            notify(
                              ok
                                ? "Signed out on every device."
                                : "Signed out here. The server could not be reached, so other devices may still be signed in.",
                              ok ? "success" : "info",
                            )
                          }}
                        >
                          {signOutAllBusy ? "Signing out…" : "Yes, end every session"}
                        </button>
                      )}
                      {signOutAllConfirm && (
                        <button
                          type="button"
                          className="secondary"
                          disabled={signOutAllBusy}
                          onClick={() => setSignOutAllConfirm(false)}
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                    {signOutAllConfirm && (
                      <p style={{ fontSize: "12px", color: "var(--muted)", margin: "8px 0 0" }}>
                        Ends every signed-in session for {currentUser.email}, including this one.
                      </p>
                    )}
                    {currentUser.provider === "google" && (
                      <div className="settings-backup-access">
                        <div className="settings-backup-heading">
                          <div>
                            <h4><Key size={14} /> Backup email sign-in</h4>
                            <p id="backup-password-description">
                              Add a MasterfilePro password so you can sign in with your email if Google is unavailable. Google sign-in will keep working.
                            </p>
                          </div>
                          {!showBackupPasswordForm && (
                            <button
                              type="button"
                              className="secondary settings-backup-toggle"
                              onClick={() => {
                                setBackupPasswordMessage(null)
                                setShowBackupPasswordForm(true)
                              }}
                            >
                              Set or change password
                            </button>
                          )}
                        </div>
                        {backupPasswordMessage && !showBackupPasswordForm && (
                          <div
                            className={`settings-backup-message ${backupPasswordMessage.type}`}
                            role={backupPasswordMessage.type === "error" ? "alert" : "status"}
                          >
                            {backupPasswordMessage.type === "success" && <CheckCircle2 size={14} />}
                            {backupPasswordMessage.text}
                          </div>
                        )}
                        {showBackupPasswordForm && (
                          <form
                            className="settings-backup-form"
                            aria-describedby="backup-password-description"
                            onSubmit={async (event) => {
                              event.preventDefault()
                              setBackupPasswordMessage(null)
                              if (backupNewPassword.length < 12 || backupNewPassword.length > 1024) {
                                setBackupPasswordMessage({ type: "error", text: "Password must be between 12 and 1024 characters." })
                                return
                              }
                              if (backupNewPassword !== backupConfirmPassword) {
                                setBackupPasswordMessage({ type: "error", text: "The confirmation password does not match." })
                                return
                              }
                              setBackupPasswordSaving(true)
                              try {
                                await setBackupPassword(backupNewPassword, backupCurrentPassword)
                                setBackupCurrentPassword("")
                                setBackupNewPassword("")
                                setBackupConfirmPassword("")
                                setBackupShowPassword(false)
                                setShowBackupPasswordForm(false)
                                setBackupPasswordMessage({ type: "success", text: "Backup password saved. You can now sign in with Google or your email and password." })
                                notify("Backup password saved.", "success")
                              } catch (error: any) {
                                setBackupPasswordMessage({ type: "error", text: error?.message || "Could not save the backup password." })
                              } finally {
                                setBackupPasswordSaving(false)
                              }
                            }}
                          >
                            <div className="settings-backup-field">
                              <div className="settings-backup-label-row">
                                <label htmlFor="backup-current-password">Current MasterfilePro password</label>
                                <button
                                  type="button"
                                  onClick={() => setBackupShowPassword((visible) => !visible)}
                                  aria-label={backupShowPassword ? "Hide passwords" : "Show passwords"}
                                >
                                  {backupShowPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                                  {backupShowPassword ? "Hide" : "Show"}
                                </button>
                              </div>
                              <input
                                id="backup-current-password"
                                type={backupShowPassword ? "text" : "password"}
                                value={backupCurrentPassword}
                                onChange={(event) => setBackupCurrentPassword(event.target.value)}
                                placeholder="Leave blank if this is your first backup password"
                                autoComplete="current-password"
                                maxLength={1024}
                              />
                            </div>
                            <div className="settings-backup-field">
                              <label htmlFor="backup-new-password">New password</label>
                              <input
                                id="backup-new-password"
                                type={backupShowPassword ? "text" : "password"}
                                value={backupNewPassword}
                                onChange={(event) => setBackupNewPassword(event.target.value)}
                                placeholder="At least 12 characters"
                                autoComplete="new-password"
                                minLength={12}
                                maxLength={1024}
                                required
                              />
                            </div>
                            <div className="settings-backup-field">
                              <label htmlFor="backup-confirm-password">Confirm new password</label>
                              <input
                                id="backup-confirm-password"
                                type={backupShowPassword ? "text" : "password"}
                                value={backupConfirmPassword}
                                onChange={(event) => setBackupConfirmPassword(event.target.value)}
                                autoComplete="new-password"
                                minLength={12}
                                maxLength={1024}
                                required
                              />
                            </div>
                            {backupPasswordMessage && (
                              <div
                                className={`settings-backup-message ${backupPasswordMessage.type}`}
                                role={backupPasswordMessage.type === "error" ? "alert" : "status"}
                              >
                                {backupPasswordMessage.type === "error" && <AlertCircle size={14} />}
                                {backupPasswordMessage.text}
                              </div>
                            )}
                            <div className="settings-backup-actions">
                              <button
                                type="button"
                                className="secondary"
                                disabled={backupPasswordSaving}
                                onClick={() => {
                                  setBackupCurrentPassword("")
                                  setBackupNewPassword("")
                                  setBackupConfirmPassword("")
                                  setBackupShowPassword(false)
                                  setBackupPasswordMessage(null)
                                  setShowBackupPasswordForm(false)
                                }}
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className="primary"
                                disabled={backupPasswordSaving || backupNewPassword.length < 12 || backupNewPassword !== backupConfirmPassword}
                              >
                                {backupPasswordSaving ? "Saving…" : "Save backup password"}
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="settings-account-card">
                    <h3>Guest Mode (Local Only)</h3>
                    <p>
                      Sign in with your email or Google account to access your
                      workspace, save your preferences, and access premium
                      tools.
                    </p>
                    <div
                      style={{
                        display: "flex",
                        gap: "10px",
                        marginTop: "12px",
                        flexWrap: "wrap",
                      }}
                    >
                      <button
                        type="button"
                        className="google-direct-btn"
                        style={{ width: "fit-content" }}
                        onClick={() => navigate("sign-in")}
                      >
                        <GoogleIcon size={18} />
                        <span>Sign in with Google</span>
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        style={{ fontSize: "13px", padding: "8px 14px" }}
                        onClick={() => navigate("sign-in")}
                      >
                        Sign in with Email
                      </button>
                    </div>
                  </div>
                )}

                {/* Database-Backed Administrator Security & Credentials Card (Admins Only) */}
                {isAdmin && (
                  <>
                    <div
                      className="settings-account-card"
                      style={{
                        marginTop: "20px",

                        border: "1px solid rgba(168, 85, 247, 0.35)",

                        background: "rgba(168, 85, 247, 0.04)",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",

                          justifyContent: "space-between",

                          alignItems: "flex-start",

                          flexWrap: "wrap",

                          gap: "10px",
                        }}
                      >
                        <div>
                          <h3
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              margin: 0,
                            }}
                          >
                            <Database size={17} color="#00C9B7" />
                            <span>Administrator Security & Database</span>
                          </h3>
                          <p
                            style={{
                              fontSize: "12px",
                              color: "var(--muted)",
                              margin: "4px 0 0 0",
                            }}
                          >
                            Modify root administrator email, name, or password
                            at any time. All updates are automatically saved to
                            the database.
                          </p>
                        </div>
                        <div
                          style={{
                            display: "inline-flex",

                            alignItems: "center",

                            gap: "6px",

                            padding: "4px 10px",

                            borderRadius: "12px",

                            fontSize: "11px",

                            fontWeight: 600,

                            background: "rgba(16, 185, 129, 0.12)",

                            color: "var(--ok-ink)",

                            border: "1px solid rgba(16, 185, 129, 0.3)",
                          }}
                        >
                          <span
                            style={{
                              width: "6px",

                              height: "6px",

                              borderRadius: "50%",

                              background: "#10b981",
                            }}
                          />
                          Database: Disk DB & IndexedDB
                        </div>
                      </div>

                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()

                          setAdminSaveLoading(true)

                          setAdminSaveMessage(null)

                          try {
                            if (
                              adminNewPassword &&
                              adminNewPassword !== adminConfirmPassword
                            ) {
                              throw new Error(
                                "New password and confirmation do not match.",
                              )
                            }

                            if (
                              adminNewPassword &&
                              !adminCurrentPassword
                            ) {
                              throw new Error(
                                "Please enter your current password to set a new password.",
                              )
                            }

                            if (
                              adminNewPassword &&
                              adminNewPassword.length < 12
                            ) {
                              throw new Error(
                                "New password must be at least 12 characters long.",
                              )
                            }

                            const result = await updateAdminSettings({
                              newName: adminEditName,

                              newEmail: adminEditEmail,

                              currentPassword: adminCurrentPassword,

                              newPassword: adminNewPassword || undefined,
                            })

                            setAdminSaveMessage({
                              type: "success",
                              text: result.message,
                            })

                            notify(
                              "Admin credentials successfully saved to database!",
                              "success",
                            )

                            setAdminCurrentPassword("")

                            setAdminNewPassword("")

                            setAdminConfirmPassword("")
                          } catch (err: any) {
                            setAdminSaveMessage({
                              type: "error",

                              text:
                                err.message ||
                                "Failed to update admin credentials.",
                            })

                            notify(
                              err.message ||
                                "Failed to update admin credentials.",
                              "error",
                            )
                          } finally {
                            setAdminSaveLoading(false)
                          }
                        }}
                        style={{
                          marginTop: "16px",
                          display: "flex",
                          flexDirection: "column",
                          gap: "12px",
                        }}
                      >
                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr 1fr",
                            gap: "12px",
                          }}
                        >
                          <div>
                            <label
                              style={{
                                fontSize: "11.5px",

                                color: "var(--muted)",

                                display: "block",

                                marginBottom: "4px",
                              }}
                            >
                              Administrator Display Name
                            </label>
                            <input
                              aria-label="Administrator Display Name"
                              required
                              type="text"
                              value={adminEditName}
                              onChange={(e) => setAdminEditName(e.target.value)}
                              placeholder="e.g. Masterfile Pro Administrator"
                              style={{
                                width: "100%",

                                padding: "8px 10px",

                                fontSize: "12.5px",

                                borderRadius: "6px",

                                background: "var(--bg)",

                                border: "1px solid var(--border)",

                                color: "var(--text)",
                              }}
                            />
                          </div>
                          <div>
                            <label
                              style={{
                                fontSize: "11.5px",

                                color: "var(--muted)",

                                display: "block",

                                marginBottom: "4px",
                              }}
                            >
                              Administrator Email Address
                            </label>
                            <input
                              aria-label="Administrator Email Address"
                              required
                              type="email"
                              value={adminEditEmail}
                              onChange={(e) =>
                                setAdminEditEmail(e.target.value)
                              }
                              placeholder="e.g. admin@masterfilepro.com"
                              style={{
                                width: "100%",

                                padding: "8px 10px",

                                fontSize: "12.5px",

                                borderRadius: "6px",

                                background: "var(--bg)",

                                border: "1px solid var(--border)",

                                color: "var(--text)",
                              }}
                            />
                          </div>
                        </div>

                        <div>
                          <label
                            style={{
                              fontSize: "11.5px",
                              color: "var(--muted)",
                              display: "block",
                              marginBottom: "4px",
                            }}
                          >
                            Current Password (required when changing password)
                          </label>
                          <input
                            aria-label="Current Password"
                            autoComplete="off"
                            type={adminShowPass ? "text" : "password"}
                            value={adminCurrentPassword}
                            onChange={(e) =>
                              setAdminCurrentPassword(e.target.value)
                            }
                            style={{
                              width: "100%",
                              padding: "8px 10px",
                              fontSize: "12.5px",
                              borderRadius: "6px",
                              background: "var(--bg)",
                              border: "1px solid var(--border)",
                              color: "var(--text)",
                            }}
                          />
                        </div>

                        <div
                          style={{
                            display: "grid",
                            gridTemplateColumns: "1fr 1fr",
                            gap: "12px",
                          }}
                        >
                          <div>
                            <label
                              style={{
                                fontSize: "11.5px",

                                color: "var(--muted)",

                                display: "block",

                                marginBottom: "4px",
                              }}
                            >
                              New Password (optional)
                            </label>
                            <input
                              aria-label="New Password (optional)"
                              type={adminShowPass ? "text" : "password"}
                              value={adminNewPassword}
                              onChange={(e) =>
                                setAdminNewPassword(e.target.value)
                              }
                              placeholder="Leave blank to keep current"
                              style={{
                                width: "100%",

                                padding: "8px 10px",

                                fontSize: "12.5px",

                                borderRadius: "6px",

                                background: "var(--bg)",

                                border: "1px solid var(--border)",

                                color: "var(--text)",
                              }}
                            />
                          </div>
                          <div>
                            <label
                              style={{
                                fontSize: "11.5px",

                                color: "var(--muted)",

                                display: "block",

                                marginBottom: "4px",
                              }}
                            >
                              Confirm New Password
                            </label>
                            <input
                              aria-label="Re type new password"
                              type={adminShowPass ? "text" : "password"}
                              value={adminConfirmPassword}
                              onChange={(e) =>
                                setAdminConfirmPassword(e.target.value)
                              }
                              placeholder="Re-type new password"
                              style={{
                                width: "100%",

                                padding: "8px 10px",

                                fontSize: "12.5px",

                                borderRadius: "6px",

                                background: "var(--bg)",

                                border: "1px solid var(--border)",

                                color: "var(--text)",
                              }}
                            />
                          </div>
                        </div>

                        <div
                          style={{
                            display: "flex",

                            justifyContent: "space-between",

                            alignItems: "center",

                            marginTop: "4px",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => setAdminShowPass(!adminShowPass)}
                            style={{
                              background: "none",

                              border: "none",

                              color: "var(--muted)",

                              cursor: "pointer",

                              fontSize: "11.5px",

                              display: "inline-flex",

                              alignItems: "center",

                              gap: "4px",

                              padding: 0,
                            }}
                          >
                            {adminShowPass ? (
                              <EyeOff size={13} />
                            ) : (
                              <Eye size={13} />
                            )}
                            {adminShowPass
                              ? "Hide Passwords"
                              : "Show Passwords"}
                          </button>

                          <div style={{ display: "flex", gap: "8px" }}>
                            <button
                              type="submit"
                              disabled={adminSaveLoading}
                              className="primary"
                              style={{
                                fontSize: "12px",

                                padding: "7px 16px",

                                borderRadius: "6px",

                                display: "inline-flex",

                                alignItems: "center",

                                gap: "6px",
                              }}
                            >
                              <Save size={13} />
                              {adminSaveLoading
                                ? "Saving to Database..."
                                : "Save Admin Credentials"}
                            </button>
                          </div>
                        </div>

                        {adminSaveMessage && (
                          <div
                            style={{
                              marginTop: "8px",

                              padding: "8px 12px",

                              borderRadius: "6px",

                              fontSize: "12px",

                              background:
                                adminSaveMessage.type === "success"
                                  ? "rgba(16, 185, 129, 0.12)"
                                  : "rgba(239, 68, 68, 0.12)",

                              border: `1px solid ${
                                adminSaveMessage.type === "success"
                                  ? "rgba(16, 185, 129, 0.3)"
                                  : "rgba(239, 68, 68, 0.3)"
                              }`,

                              color:
                                adminSaveMessage.type === "success"
                                  ? "#10b981"
                                  : "#ef4444",
                            }}
                          >
                            {adminSaveMessage.text}
                          </div>
                        )}
                      </form>
                    </div>

                    {/* PDF & Cloud APIs Priority Card */}
                    <div
                      style={{
                        background: "var(--surface)",

                        border: "1px solid var(--border)",

                        borderRadius: "12px",

                        padding: "20px 24px",

                        marginBottom: "24px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",

                          alignItems: "center",

                          justifyContent: "space-between",

                          marginBottom: "10px",

                          flexWrap: "wrap",

                          gap: "10px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                          }}
                        >
                          <Cpu size={18} color="#00C9B7" />
                          <h2 style={{ margin: 0, fontSize: "16px" }}>
                            PDF & Cloud APIs Failover Pipeline
                          </h2>
                        </div>
                        <span
                          style={{
                            fontSize: "11px",

                            padding: "3px 8px",

                            borderRadius: "12px",

                            background: "rgba(16, 185, 129, 0.15)",

                            color: "var(--ok-ink)",

                            fontWeight: 600,
                          }}
                        >
                          Priority Failover Active
                        </span>
                      </div>
                      <p
                        style={{
                          fontSize: "12px",
                          color: "var(--muted)",
                          margin: "0 0 14px 0",
                          lineHeight: 1.5,
                        }}
                      >
                        Masterfile Pro dynamically processes PDF compressions
                        and conversions through a multi-engine priority
                        pipeline: <strong>Priority #1 Adobe Acrobat</strong> ➔{" "}
                        <strong>Priority #2 iLovePDF</strong> ➔{" "}
                        <strong>Priority #3 Local WebAssembly Engine</strong>.
                        If monthly credits run out or an API error occurs,
                        requests fail over automatically with zero user
                        interruption.
                      </p>
                      <button
                        type="button"
                        onClick={() => navigate("admin-apis")}
                        style={{
                          fontSize: "12px",

                          padding: "8px 14px",

                          borderRadius: "6px",

                          background: "rgba(var(--accent-rgb), 0.15)",

                          color: "var(--accent)",

                          border: "1px solid rgba(var(--accent-rgb), 0.3)",

                          fontWeight: 600,

                          cursor: "pointer",

                          display: "inline-flex",

                          alignItems: "center",

                          gap: "6px",
                        }}
                      >
                        <Cpu size={14} /> Configure PDF API Priorities in Admin
                        Panel →
                      </button>
                    </div>
                  </>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault()

                    persist("masterfilepro-name", profile.trim())

                    setSaved(true)

                    notify("Preferences saved in this browser.", "success")
                  }}
                >
                  <h2>Personal profile</h2>
                  <label>
                    First name (optional)
                    <input
                      aria-label="Personal profile"
                      maxLength={40}
                      placeholder="Your first name"
                      value={profile}
                      onChange={(e) => {
                        setProfile(e.target.value)

                        setSaved(false)
                      }}
                    />
                  </label>
                  <label>
                    Appearance
                    <select
                      value={theme}
                      onChange={(e) => setTheme(e.target.value)}
                    >
                      <option value="dark">Dark</option>
                      <option value="light">Light</option>
                    </select>
                  </label>
                  <div className="accent-picker">
                    <span className="accent-picker-label">Accent colour</span>
                    <div
                      className="accent-swatches"
                      role="group"
                      aria-label="Accent colour"
                    >
                      {Object.entries(brand.accents).map(([id, tone]) => (
                        <button
                          key={id}
                          type="button"
                          className={
                            accent === id
                              ? "accent-swatch is-selected"
                              : "accent-swatch"
                          }
                          style={{
                            background:
                              tone[theme === "light" ? "light" : "dark"].accent,
                          }}
                          title={tone.label}
                          aria-label={`${tone.label} accent`}
                          aria-pressed={accent === id}
                          onClick={() => setAccent(id as AccentId)}
                        />
                      ))}
                    </div>
                    <small>
                      Changes the brand colour only. Backgrounds, text and
                      success or error states are untouched.
                    </small>
                  </div>
                  <p>
                    Preferences stay in this browser. Files and document
                    contents are never saved to local storage.
                  </p>
                  <button className="primary">Save preferences</button>
                  {saved && (
                    <span className="save-confirmation" role="status">
                      Preferences saved.
                    </span>
                  )}
                </form>
              </div>
            </div>
          ) : page === "admin" || page.startsWith("admin-") ? (
            <Suspense fallback={<RouteLoading />}>
              <AdminPanel
                currentUser={currentUser}
                navigate={navigate}
                initialTab={
                  page === "admin-apis"
                    ? "apis"
                    : page === "admin-integrations"
                      ? "integrations"
                      : page === "admin-transactions"
                        ? "transactions"
                        : page === "admin-users"
                          ? "users"
                          : page === "admin-pages"
                            ? "pages"
                            : page === "admin-settings"
                              ? "settings"
                              : page === "admin-tiers"
                                ? "tiers"
                                : undefined
                }
              />
            </Suspense>
          ) : customPage ? (
            <div
              className="page-enter custom-page-view"
              style={{ maxWidth: "800px", margin: "20px auto" }}
            >
              <div className="eyebrow">CUSTOM PAGE</div>
              <h1>{customPage.title}</h1>
              {customPage.description && (
                <p className="page-subtitle">{customPage.description}</p>
              )}
              <div
                className="panel"
                style={{
                  marginTop: "20px",

                  padding: "24px",

                  lineHeight: 1.8,

                  fontSize: "14px",

                  whiteSpace: "pre-wrap",
                }}
              >
                {customPage.content}
              </div>
            </div>
          ) : pageRoute === "transfer" ? (
            <Suspense fallback={<RouteLoading />}>
              {!canUseToolNow("transfer", currentUser) ? (
                <ProActivationModal
                  tool={tools.find((t) => t.id === "transfer")!}
                  currentUser={currentUser}
                  onActivated={(upgraded) => setCurrentUser(upgraded)}
                  onNavigate={navigate}
                />
              ) : (
                <FileTransferTool
                  key={page}
                  initialRoom={getQueryValue(pageQuery, "room")}
                  onBack={() => {
                    const previousPage = Array.from(pageScrollPositions.current.keys()).at(-1)
                    navigate(previousPage && previousPage !== pageRoute ? previousPage : "overview")
                  }}
                />
              )}
            </Suspense>
          ) : page === "audio-editor" ? (
            <Suspense fallback={<RouteLoading />}>
              {!canUseToolNow("audio-editor", currentUser) ? (
                <ProActivationModal
                  tool={tools.find((t) => t.id === "audio-editor")!}
                  currentUser={currentUser}
                  onActivated={(upgraded) => setCurrentUser(upgraded)}
                  onNavigate={navigate}
                />
              ) : (
                <AudioEditor
                  key={`${page}-${stagingToken}`}
                  initialFile={stagedFiles[0]}
                  currentUser={currentUser}
                />
              )}
            </Suspense>
          ) : page === "video-to-audio" || page === "audio-to-video" ? (
            <Suspense fallback={<RouteLoading />}>
              {!canUseToolNow(page, currentUser) ? (
                <ProActivationModal
                  tool={tools.find((t) => t.id === page)!}
                  currentUser={currentUser}
                  onActivated={(upgraded) => setCurrentUser(upgraded)}
                  onNavigate={navigate}
                />
              ) : (
                <MediaConverter
                  key={`${page}-${stagingToken}`}
                  initialDirection={page === "audio-to-video" ? "audio" : "video"}
                  initialFile={stagedFiles[0]}
                  currentUser={currentUser}
                />
              )}
            </Suspense>
          ) : page === "audio-text" ? (
            <Suspense fallback={<RouteLoading />}>
              {!canUseToolNow("audio-text", currentUser) ? (
                <ProActivationModal
                  tool={tools.find((t) => t.id === "audio-text")!}
                  currentUser={currentUser}
                  onActivated={(upgraded) => {
                    setCurrentUser(upgraded)
                  }}
                  onNavigate={navigate}
                />
              ) : (
                <AudioToText
                  key={`${page}-${stagingToken}`}
                  initialFile={stagedFiles[0]}
                  currentUser={currentUser}
                  onComplete={() =>
                    setActivity((a) => [
                      {
                        name: "Audio to Text",

                        time: new Date().toLocaleTimeString([], {
                          hour: "2-digit",

                          minute: "2-digit",
                        }),
                      },

                      ...a,
                    ])
                  }
                />
              )}
            </Suspense>
          ) : page === "visitor-pass" ? (
            <Suspense fallback={<RouteLoading />}>
              {!canUseToolNow("visitor-pass", currentUser) ? (
                <ProActivationModal
                  tool={tools.find((t) => t.id === "visitor-pass")!}
                  currentUser={currentUser}
                  onActivated={(upgraded) => {
                    setCurrentUser(upgraded)
                  }}
                  onNavigate={navigate}
                />
              ) : (
                <VisitorPassStudio
                  navigate={navigate}
                  currentUser={currentUser}
                  onComplete={() =>
                    setActivity((a) => [
                      {
                        name: "Visitor Pass & Badges",

                        time: new Date().toLocaleTimeString([], {
                          hour: "2-digit",

                          minute: "2-digit",
                        }),
                      },

                      ...a,
                    ])
                  }
                />
              )}
            </Suspense>
          ) : selected?.available ? (
            <Suspense fallback={<RouteLoading />}>
              {!canUseToolNow(selected.id, currentUser) ? (
                <ProActivationModal
                  tool={selected}
                  currentUser={currentUser}
                  onActivated={(upgraded) => {
                    setCurrentUser(upgraded)
                  }}
                  onNavigate={navigate}
                />
              ) : isEverydayTool(selected.id) ? (
                <EverydayToolPage
                  key={`${page}-${stagingToken}`}
                  tool={selected}
                  initialFiles={stagedFiles}
                  navigate={navigate}
                  onComplete={(name) =>
                    setActivity((a) => [
                      {
                        name,

                        time: new Date().toLocaleTimeString([], {
                          hour: "2-digit",

                          minute: "2-digit",
                        }),
                      },

                      ...a,
                    ])
                  }
                />
              ) : (
                <ToolPage
                  key={`${page}-${stagingToken}-${currentUser?.id || "guest"}`}
                  tool={selected}
                  initialFiles={stagedFiles}
                  navigate={navigate}
                  currentUser={currentUser}
                  onComplete={(name) =>
                    setActivity((a) => [
                      {
                        name,

                        time: new Date().toLocaleTimeString([], {
                          hour: "2-digit",

                          minute: "2-digit",
                        }),
                      },

                      ...a,
                    ])
                  }
                />
              )}
            </Suspense>
          ) : page === "help" ? (
            <div className="page-enter">
              <button className="text-button" onClick={() => navigate("all")}>
                <ChevronLeft size={16} /> Back to tools
              </button>
              <section className="panel coming-soon">
                <span className="coming-icon">
                  <HelpCircle size={34} />
                </span>
                <span className="eyebrow">A LITTLE GUIDANCE</span>
                <h1>Help & resources</h1>
                <p>
                  Most file tools run in your browser. Some signed-in jobs can
                  use a cloud engine after the tool explains the upload. PDF and
                  image uploads are limited to 25 MB each. Anonymous product
                  metrics record only the tool, funnel stage, and a random visit
                  ID — never file names, document contents, or account details.
                </p>
                <button className="primary" onClick={() => navigate("all")}>
                  Explore tools <ArrowRight size={16} />
                </button>
                <QuickFeedback compact />
              </section>
            </div>
          ) : (
            <section className="panel coming-soon page-enter">
              <div className="eyebrow">404 · A SMALL DETOUR</div>
              <h1>This page isn’t in the toolkit.</h1>
              <p>
                The link may be outdated. Your next useful tool is still right
                here.
              </p>
              <button className="primary" onClick={() => navigate("overview")}>
                Back to workspace <ArrowRight size={16} />
              </button>
            </section>
          )}
        </main>
      </div>

      {currentUser && currentUser.requirePasswordReset && (
        <ForcedPasswordResetModal
          user={currentUser}
          onPasswordResetComplete={(updatedUser) => {
            setCurrentUser(updatedUser)
            notify(
              "Your password has been successfully updated! Welcome to your workspace.",
              "success",
            )
          }}
          onSignOut={() => {
            signOut()
            setCurrentUser(null)
          }}
        />
      )}
    </div>
  )
}
