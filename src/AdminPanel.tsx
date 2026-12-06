import React, { Fragment, useState, useEffect, useRef } from "react"
import { createPortal } from "react-dom"
import {
  ShieldAlert,
  SlidersHorizontal,
  Users,
  FileCode2,
  ChevronLeft,
  ChevronRight,
  CheckCircle,
  XCircle,
  Plus,
  Trash2,
  Edit2,
  ExternalLink,
  Search,
  Lock,
  Unlock,
  Check,
  CreditCard,
  Key,
  RotateCcw,
  Globe,
  RefreshCw,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Coins,
  ArrowRightLeft,
  TrendingUp,
  Database,
  Save,
  Server,
  Cpu,
  ArrowUp,
  ArrowDown,
  Activity,
  Zap,
  Sparkles,
  Layers,
  Power,
  Download,
  Upload,
  UserCheck,
  Filter,
  Receipt,
  BarChart3,
} from "lucide-react"

const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/

function escapeCsvField(value: unknown): string {
  const text = value == null ? "" : String(value)
  const safe = CSV_FORMULA_PREFIX.test(text) ? `'${text}` : text
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}
import {
  getCloudApis,
  saveCloudApis,
  moveApiPriority,
  setApiPriorityPosition,
  testApiHealth,
  syncCloudApisWithServer,
  isDispatchableEndpoint,
  getCustomAdapterId,
  deleteCloudApi,
  type CloudApiConfig,
  type ApiHealthResult,
} from "./apiPoolService"
import { groupApiAccounts } from "./apiPoolGrouping"
import { authHeaders } from "./sessionService"
import {
  getAdminConfig,
  updateAdminSettings,
  resetAdminToDefaults,
  initializeDatabaseSync,
  type DatabaseStatus,
} from "./adminDbService"
import type { UserAccount } from "./authService"
import {
  getAllToolTiers,
  setToolTier,
  getAllToolPrices,
  setToolPrice,
  getFormattedToolPrice,
  setBulkToolPrices,
  setCategoryPrice,
  getAllUsers,
  syncUsersWithServer,
  pushUsersToServer,
  approveProSubscription,
  revokeProSubscription,
  updateUserRole,
  isRootAdmin,
  deleteUser,
  createUserByAdmin,
  changeUserPassword,
  updateUserDetails,
  requireUserPasswordReset,
} from "./adminService"
import {
  getActiveCurrency,
  setActiveCurrency,
  getExchangeRate,
  setExchangeRate,
  convertCurrencyOnBackend,
  fetchAndApplyLiveMarketRate,
  type SupportedCurrency,
} from "./currencyService"
import {
  getCustomPages,
  createCustomPage,
  updateCustomPage,
  deleteCustomPage,
  type CustomPage,
} from "./pageManagerService"
import {
  getAllGateways,
  saveGateway,
  setActiveGateway,
  getActiveGateway,
  testGatewayConnection,
  syncGatewaysWithServer,
  type PaymentGatewayConfig,
  type PaymentProvider,
} from "./paymentIntegrationService"
import { tools } from "./config"
import { getLocalFeedbackEntries } from "./privacyTelemetry"
import AdminTransactions from "./AdminTransactions"

export type AdminTab =
  | "tiers"
  | "users"
  | "pages"
  | "integrations"
  | "transactions"
  | "apis"
  | "spend"
  | "insights"
  | "settings"

export const VALID_ADMIN_TABS: AdminTab[] = [
  "tiers",
  "users",
  "pages",
  "integrations",
  "transactions",
  "apis",
  "spend",
  "insights",
  "settings",
]

export const ADMIN_TAB_STORAGE_KEY = "masterfilepro-admin-tab"

export function resolveInitialAdminTab(initialTab?: AdminTab): AdminTab {
  if (initialTab && VALID_ADMIN_TABS.includes(initialTab)) {
    return initialTab
  }

  if (typeof window !== "undefined") {
    // 1. Check window.location.hash (e.g. #admin-users, #admin/users, #admin?tab=users)
    const hash = (window.location?.hash || "").toLowerCase().replace(/^#/, "")
    for (const tab of VALID_ADMIN_TABS) {
      if (
        hash === `admin-${tab}` ||
        hash === `admin/${tab}` ||
        hash.includes(`tab=${tab}`) ||
        hash === tab
      ) {
        return tab
      }
    }

    // 2. Check sessionStorage (persists tab state across page reloads & refreshes)
    try {
      const saved = window.sessionStorage?.getItem(ADMIN_TAB_STORAGE_KEY) as AdminTab | null
      if (saved && VALID_ADMIN_TABS.includes(saved)) {
        return saved
      }
    } catch {
      // ignore storage errors in restricted contexts
    }
  }

  return "tiers"
}

const API_CATEGORY_LABELS: Record<string, string> = {
  "pdf-compression": "PDF optimization",
  "pdf-tools": "PDF tools",
  "ocr-text": "OCR & extraction",
  "image-tools": "Image compression",
  "audio-speech": "Audio transcription",
  "ai-text": "AI & translation",
  finance: "Finance & rates",
}

// Free tiers worth offering as templates even when they are not in the pool yet.
const EXTRA_API_TEMPLATES = [
  {
    name: "CloudConvert",
    provider: "custom" as const,
    category: "pdf-compression" as const,
    quota: 750,
    endpoint: "https://api.cloudconvert.com/v2",
    dashboardUrl: "https://cloudconvert.com/dashboard/api/v2/keys",
  },
  {
    name: "PDF.co",
    provider: "custom" as const,
    category: "pdf-compression" as const,
    quota: 300,
    endpoint: "https://api.pdf.co/v1",
    dashboardUrl: "https://app.pdf.co/api-keys",
  },
  {
    name: "ConvertAPI",
    provider: "custom" as const,
    category: "pdf-compression" as const,
    quota: 250,
    endpoint: "https://v2.convertapi.com",
    dashboardUrl: "https://www.convertapi.com/a/auth",
  },
]

export interface AdminPanelProps {
  currentUser: UserAccount | null
  navigate: (id: string) => void
  initialTab?: AdminTab
}

export default function AdminPanel({
  currentUser,
  navigate,
  initialTab,
}: AdminPanelProps) {
  // Check access: users with role === 'admin' or 'sub-admin' can access
  if (
    !currentUser ||
    (currentUser.role !== "admin" && currentUser.role !== "sub-admin")
  ) {
    return (
      <div
        className="panel coming-soon page-enter"
        style={{
          maxWidth: "560px",
          margin: "60px auto",
          textAlign: "center",
          padding: "40px 24px",
        }}
      >
        <div
          style={{
            color: "#ef4444",
            marginBottom: "16px",
            display: "grid",
            placeItems: "center",
          }}
        >
          <ShieldAlert size={48} />
        </div>
        <div className="eyebrow" style={{ color: "var(--danger-ink)" }}>
          403 · RESTRICTED ACCESS
        </div>
        <h1 style={{ fontSize: "24px", margin: "10px 0" }}>Access Denied</h1>
        <p
          style={{
            color: "var(--muted)",
            fontSize: "13px",
            lineHeight: 1.6,
            maxWidth: "420px",
            margin: "0 auto 20px",
          }}
        >
          Administrator privileges are required to view the management console.
          Please sign in with an authorized administrator account.
        </p>
        <button className="primary" onClick={() => navigate("sign-in")}>
          Sign in as Admin
        </button>
      </div>
    )
  }

  const [activeTab, setActiveTab] = useState<AdminTab>(() =>
    resolveInitialAdminTab(initialTab),
  )

  // Persist active tab to sessionStorage and mirror to URL hash so page reload preserves the tab
  useEffect(() => {
    if (typeof window === "undefined") return
    try {
      window.sessionStorage?.setItem(ADMIN_TAB_STORAGE_KEY, activeTab)
      const currentHash = (window.location.hash || "").toLowerCase()
      if (
        !currentHash ||
        currentHash.startsWith("#admin") ||
        currentHash === "#"
      ) {
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, "", `#admin-${activeTab}`)
        }
      }
    } catch {
      // ignore in restricted envs
    }
  }, [activeTab])

  // Horizontal Scroll Management for Navigation Tabs
  const adminNavTrackRef = useRef<HTMLDivElement>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)

  const updateScrollState = () => {
    const el = adminNavTrackRef.current
    if (!el) return
    const hasOverflow = el.scrollWidth > el.clientWidth + 4
    setCanScrollLeft(el.scrollLeft > 6)
    setCanScrollRight(
      hasOverflow && el.scrollLeft < el.scrollWidth - el.clientWidth - 6,
    )
  }

  useEffect(() => {
    updateScrollState()
    const timer = setTimeout(updateScrollState, 150)
    const handleResize = () => updateScrollState()
    window.addEventListener("resize", handleResize)
    return () => {
      clearTimeout(timer)
      window.removeEventListener("resize", handleResize)
    }
  }, [])

  // Auto-scroll active tab into view when selected
  useEffect(() => {
    const el = adminNavTrackRef.current
    if (!el) return
    const activeEl = el.querySelector(
      ".admin-nav-tab.active",
    ) as HTMLElement | null
    if (activeEl) {
      activeEl.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "nearest",
      })
      setTimeout(updateScrollState, 250)
    }
  }, [activeTab])

  const scrollNav = (direction: "left" | "right") => {
    const el = adminNavTrackRef.current
    if (!el) return
    const offset = direction === "left" ? -240 : 240
    el.scrollBy({ left: offset, behavior: "smooth" })
    setTimeout(updateScrollState, 280)
  }

  // Cloud API & Priority State
  const [cloudApis, setCloudApis] = useState<CloudApiConfig[]>(() =>
    getCloudApis(),
  )
  const [testingApiId, setTestingApiId] = useState<string | null>(null)
  const [savingApiId, setSavingApiId] = useState<string | null>(null)
  const [insightsData, setInsightsData] = useState<{
    totals: {
      visits?: number
      avgVisitsPerDay?: number
      opened: number
      filesAdded: number
      results: number
      downloads: number
      resultRate: number
      downloadRate: number
    }
    visitsByDay?: { day: string; count: number }[]
    feedback: {
      "works-well": number
      "could-be-easier": number
      "found-a-problem": number
    }
    tools: {
      toolId: string
      opened: number
      filesAdded: number
      results: number
      downloads: number
      resultRate: number
      downloadRate: number
    }[]
    feedbackByTool: {
      toolId: string
      worksWell: number
      couldBeEasier: number
      foundAProblem: number
      latestAt: string | null
    }[]
    recentFeedback: {
      id: number
      toolId: string
      sentiment: string
      comment?: string | null
      createdAt: string
    }[]
    triage: Record<
      string,
      {
        status: "open" | "investigating" | "resolved"
        note: string
        updatedAt?: string
        updatedBy?: string
      }
    >
  } | null>(null)
  const [reactionFilter, setReactionFilter] = useState<
    "all" | "problems" | "works-well" | "could-be-easier"
  >("all")
  const [insightsLoading, setInsightsLoading] = useState(false)
  const [triageDrafts, setTriageDrafts] = useState<
    Record<string, { status: "open" | "investigating" | "resolved"; note: string }>
  >({})
  const [savingTriageToolId, setSavingTriageToolId] = useState<string | null>(null)
  const [apiHealthResults, setApiHealthResults] =
    useState<Record<string, ApiHealthResult>>({})
  const [editingApiId, setEditingApiId] = useState<string | null>(null)
  const apiImportFileRef = useRef<HTMLInputElement>(null)
  // A text-selection drag that starts inside the modal and ends on the backdrop
  // should not count as "clicked outside"; only a press that began on the backdrop closes.
  const apiModalBackdropPressRef = useRef(false)
  const [editApiKeyInput, setEditApiKeyInput] = useState("")
  const [editApiSecretInput, setEditApiSecretInput] = useState("")
  const [editApiQuotaInput, setEditApiQuotaInput] = useState<number>(500)
  const [isAddingCustomApi, setIsAddingCustomApi] = useState(false)
  // Accounts saved for one provider are folded into one card; "add account"
  // carries the card's provider/endpoint into the same modal.
  const [addAccountTarget, setAddAccountTarget] = useState<{
    name: string
    provider: string
    category: CloudApiConfig["category"]
    endpoint?: string
    quota: number
  } | null>(null)
  const [collapsedApiGroups, setCollapsedApiGroups] = useState<
    Record<string, boolean>
  >({})
  const [newApiName, setNewApiName] = useState("")
  const [newApiEndpoint, setNewApiEndpoint] = useState("")
  const [newApiKey, setNewApiKey] = useState("")
  const [newApiSecret, setNewApiSecret] = useState("")
  const [newApiQuota, setNewApiQuota] = useState(1000)
  const [newApiCategory, setNewApiCategory] =
    useState<"pdf-compression" | "ocr-text">("pdf-compression")
  const [apiCategoryFilter, setApiCategoryFilter] = useState<string>("all")
  const [apiVaultQuery, setApiVaultQuery] = useState("")

  const apiTemplateOptions = [
    ...cloudApis
      .filter((api) => api.provider !== "custom" && api.provider !== "local")
      .map((api) => ({
        name: api.name,
        category: api.category,
        quota: api.monthlyQuota,
        endpoint: api.endpoint || "",
        provider: api.provider as string | undefined,
        dashboardUrl: api.dashboardUrl,
      })),
    ...EXTRA_API_TEMPLATES.filter(
      (template) => !cloudApis.some((api) => api.name === template.name),
    ),
  ]
  const selectedApiTemplate = apiTemplateOptions.find(
    (template) => template.name === newApiName,
  )

  useEffect(() => {
    syncGatewaysWithServer().then((gws) => {
      setGateways(gws)
    })
    syncCloudApisWithServer().then((apis) => {
      setCloudApis(apis)
    })

    const handleApisUpdated = (e: any) => {
      if (e?.detail?.apis && Array.isArray(e.detail.apis)) {
        setCloudApis(e.detail.apis)
      } else {
        setCloudApis(getCloudApis())
      }
    }
    window.addEventListener("masterfilepro-apis-updated", handleApisUpdated)
    return () => {
      window.removeEventListener("masterfilepro-apis-updated", handleApisUpdated)
    }
  }, [])

  const handleSetExactPriority = async (
    apiId: string,
    targetPriority: number,
    category?: string,
    scope: "all" | "enabled" = "all",
  ) => {
    const api = cloudApis.find((a) => a.id === apiId)
    const result = await setApiPriorityPosition(
      apiId,
      targetPriority,
      category,
      scope,
    )
    setCloudApis(result.apis)
    showToast(
      `Set ${api?.name || "provider"} to Priority #${targetPriority}` +
        (result.syncedToServer
          ? ""
          : " — saved on this device only; server sync failed"),
    )
  }

  // Database-Backed Admin Settings State
  const [, setAdminConfig] = useState(() => getAdminConfig())
  const [dbStatus, setDbStatus] = useState<DatabaseStatus | null>(null)
  const [adminNameInput, setAdminNameInput] = useState(
    () => getAdminConfig().name,
  )
  const [adminEmailInput, setAdminEmailInput] = useState(
    () => getAdminConfig().email,
  )
  const [adminCurrentPassInput, setAdminCurrentPassInput] = useState("")
  const [adminPassInput, setAdminPassInput] = useState("")
  const [adminConfirmPassInput, setAdminConfirmPassInput] = useState("")
  const [adminShowPassText, setAdminShowPassText] = useState(false)
  const [adminSaving, setAdminSaving] = useState(false)
  const [adminSaveStatus, setAdminSaveStatus] = useState<{
    type: "success" | "error"
    msg: string
  } | null>(null)

  useEffect(() => {
    initializeDatabaseSync().then((s) => {
      setDbStatus(s)
      const cfg = getAdminConfig()
      setAdminConfig(cfg)
      setAdminNameInput(cfg.name)
      setAdminEmailInput(cfg.email)
    })
  }, [])
  const [toolTiers, setToolTiers] =
    useState<Record<string, "standard" | "pro">>(getAllToolTiers)
  const [toolPrices, setToolPrices] =
    useState<Record<string, number>>(getAllToolPrices)
  const [activeCurrency, setActiveCurrencyState] =
    useState<SupportedCurrency>(getActiveCurrency)
  const [exchangeRate, setExchangeRateState] = useState<number>(getExchangeRate)
  const [rateInput, setRateInput] = useState<string>(() =>
    getExchangeRate().toString(),
  )
  const [isUpdatingRate, setIsUpdatingRate] = useState(false)

  // Real-time GHS prices cache for instantaneous inputs
  const [ghsPrices, setGhsPrices] = useState<Record<string, number>>(() => {
    const prices = getAllToolPrices()
    const rate = getExchangeRate()
    const mapped: Record<string, number> = {}
    tools.forEach((t) => {
      const isPro = (getAllToolTiers()[t.id] || "standard") === "pro"
      const usd = prices[t.id] ?? (isPro ? 4.99 : 0)
      mapped[t.id] = Math.round(usd * rate * 100) / 100
    })
    return mapped
  })

  // Quick Currency Converter Sandbox State
  const [calcUsd, setCalcUsd] = useState("10")
  const [calcGhs, setCalcGhs] = useState(() =>
    (10 * getExchangeRate()).toFixed(2),
  )
  const [calcLoading, setCalcLoading] = useState(false)

  // Listen to currency & rate change events across tabs/windows
  useEffect(() => {
    const handleCurrChange = (e: any) => {
      if (e.detail) setActiveCurrencyState(e.detail)
    }
    const handleRateChange = (e: any) => {
      if (typeof e.detail === "number") {
        setExchangeRateState(e.detail)
        setRateInput(e.detail.toString())
      }
    }
    window.addEventListener("masterfilepro-currency-changed", handleCurrChange)
    window.addEventListener("masterfilepro-rate-changed", handleRateChange)
    return () => {
      window.removeEventListener("masterfilepro-currency-changed", handleCurrChange)
      window.removeEventListener("masterfilepro-rate-changed", handleRateChange)
    }
  }, [])

  const [userList, setUserList] = useState<UserAccount[]>(getAllUsers)
  const [isRefreshingUsers, setIsRefreshingUsers] = useState(false)

  useEffect(() => {
    let mounted = true
    syncUsersWithServer().then((users) => {
      if (mounted) setUserList(users)
    })

    // Real-time background sync polling every 12 seconds
    const interval = setInterval(() => {
      syncUsersWithServer().then((users) => {
        if (mounted) setUserList(users)
      })
    }, 12000)

    const handleFocus = () => {
      syncUsersWithServer().then((users) => {
        if (mounted) setUserList(users)
      })
    }

    const handleSynced = (e: any) => {
      if (mounted && Array.isArray(e.detail)) {
        setUserList(e.detail)
      }
    }

    window.addEventListener("focus", handleFocus)
    window.addEventListener("masterfilepro-users-synced", handleSynced)

    return () => {
      mounted = false
      clearInterval(interval)
      window.removeEventListener("focus", handleFocus)
      window.removeEventListener("masterfilepro-users-synced", handleSynced)
    }
  }, [])

  const handleRefreshUsers = async () => {
    setIsRefreshingUsers(true)
    try {
      const updated = await syncUsersWithServer()
      setUserList(updated)
      showToast(`Cloud Sync Complete: ${updated.length} accounts synchronized.`)
    } catch {
      showToast("Cloud sync failed. Using local cached directory.")
    } finally {
      setIsRefreshingUsers(false)
    }
  }
  const [customPages, setCustomPages] = useState<CustomPage[]>(getCustomPages)
  const [gateways, setGateways] =
    useState<PaymentGatewayConfig[]>(getAllGateways)
  const [activeGatewayId, setActiveGatewayId] = useState<PaymentProvider>(
    () => getActiveGateway()?.id || "paystack",
  )
  const [testingGatewayId, setTestingGatewayId] = useState<string | null>(null)
  // Server only returns a mask for stored credentials, so "show" can never reveal
  // the key. These flags mean "the admin is typing a replacement key" instead.
  const [replacingGatewaySecret, setReplacingGatewaySecret] = useState<
    Record<string, boolean>
  >({})
  // Drafts stay in component state until committed, so a half-typed key never
  // reaches the server and a blur on an empty box cannot clear a working key.
  const [gatewaySecretDrafts, setGatewaySecretDrafts] = useState<
    Record<string, string>
  >({})
  const [revealGatewayDraft, setRevealGatewayDraft] = useState<
    Record<string, boolean>
  >({})
  const [toolQuery, setToolQuery] = useState("")
  const [toastMessage, setToastMessage] = useState("")
  const [toastTone, setToastTone] = useState<"success" | "error" | "info">(
    "success",
  )
  const [justSavedGatewayId, setJustSavedGatewayId] = useState<string | null>(
    null,
  )

  // User Management & Security States
  const [showAddUserModal, setShowAddUserModal] = useState(false)
  const [newUserForm, setNewUserForm] = useState<{
    name: string
    email: string
    password: string
    role: "admin" | "sub-admin" | "user"
    subscriptionTier: "standard" | "pro"
  }>({
    name: "",
    email: "",
    password: "",
    role: "user",
    subscriptionTier: "standard",
  })
  const [newUserError, setNewUserError] = useState("")
  const [showImportModal, setShowImportModal] = useState(false)
  const [importText, setImportText] = useState("")
  const [importTier, setImportTier] = useState<"standard" | "pro">("standard")
  const [importRole, setImportRole] = useState<"user" | "sub-admin">("user")
  const [isImporting, setIsImporting] = useState(false)
  const [importError, setImportError] = useState("")
  const [showPasswordModal, setShowPasswordModal] = useState(false)
  const [passwordTargetUser, setPasswordTargetUser] =
    useState<UserAccount | null>(null)
  const [newPasswordValue, setNewPasswordValue] = useState("")
  const [confirmPasswordValue, setConfirmPasswordValue] = useState("")
  const [passwordError, setPasswordError] = useState("")
  const [showPasswordText, setShowPasswordText] = useState(false)

  // User Management: search, filters & edit user state
  const [userSearchQuery, setUserSearchQuery] = useState("")
  const [userRoleFilter, setUserRoleFilter] =
    useState<"all" | "admin" | "sub-admin" | "user">("all")
  const [userStatusFilter, setUserStatusFilter] =
    useState<"all" | "pro" | "pending" | "standard">("all")
  const [showEditUserModal, setShowEditUserModal] = useState(false)
  const [editingUser, setEditingUser] = useState<UserAccount | null>(null)
  const [editUserForm, setEditUserForm] = useState<{
    name: string
    email: string
    role: "admin" | "sub-admin" | "user"
    subscriptionTier: "standard" | "pro"
    proStatus: "active" | "pending" | "none"
  }>({
    name: "",
    email: "",
    role: "user",
    subscriptionTier: "standard",
    proStatus: "none",
  })
  const [editUserRequireReset, setEditUserRequireReset] = useState(false)
  const [editUserError, setEditUserError] = useState("")

  useEffect(() => {
    if (initialTab && VALID_ADMIN_TABS.includes(initialTab)) {
      setActiveTab(initialTab)
    }
  }, [initialTab])

  const loadInsights = async () => {
    setInsightsLoading(true)
    const localEntries = getLocalFeedbackEntries()
    const mergeWithLocal = (serverData: any) => {
      const base = serverData || {
        periodDays: 30,
        totals: { visits: 0, avgVisitsPerDay: 0, opened: 0, filesAdded: 0, results: 0, downloads: 0, resultRate: 0, downloadRate: 0 },
        visitsByDay: [],
        tools: [],
        feedback: { "works-well": 0, "could-be-easier": 0, "found-a-problem": 0 },
        feedbackByTool: [],
        recentFeedback: [],
        triage: {},
      }
      if (!localEntries.length) return base
      const feedback = { ...base.feedback }
      const toolMap = new Map<string, any>(
        (base.feedbackByTool || []).map((f: any) => [f.toolId, { ...f }]),
      )
      for (const entry of localEntries) {
        if (entry.sentiment in feedback) {
          feedback[entry.sentiment] = (feedback[entry.sentiment] || 0) + 1
        }
        const existing = toolMap.get(entry.toolId) || {
          toolId: entry.toolId,
          worksWell: 0,
          couldBeEasier: 0,
          foundAProblem: 0,
          latestAt: entry.createdAt,
        }
        if (entry.sentiment === "works-well") existing.worksWell += 1
        else if (entry.sentiment === "could-be-easier") existing.couldBeEasier += 1
        else if (entry.sentiment === "found-a-problem") existing.foundAProblem += 1
        toolMap.set(entry.toolId, existing)
      }
      return {
        ...base,
        feedback,
        feedbackByTool: Array.from(toolMap.values()),
        recentFeedback: [...localEntries, ...(base.recentFeedback || [])].slice(0, 80),
      }
    }

    try {
      const res = await fetch("/api/db/insights", { headers: authHeaders() })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.ok) {
        setInsightsData(mergeWithLocal(data))
        const nextDrafts: Record<
          string,
          { status: "open" | "investigating" | "resolved"; note: string }
        > = {}
        const triage = data.triage || {}
        for (const [toolId, entry] of Object.entries<any>(triage)) {
          nextDrafts[toolId] = {
            status:
              entry?.status === "investigating" || entry?.status === "resolved"
                ? entry.status
                : "open",
            note: typeof entry?.note === "string" ? entry.note : "",
          }
        }
        setTriageDrafts(nextDrafts)
      } else if (localEntries.length) {
        setInsightsData(mergeWithLocal(null))
      }
    } catch {
      if (localEntries.length) {
        setInsightsData(mergeWithLocal(null))
      }
    } finally {
      setInsightsLoading(false)
    }
  }

  useEffect(() => {
    if (activeTab === "insights") {
      void loadInsights()
    }
  }, [activeTab])

  // Monthly provider spend: the same api_usage ledger the quota gate reads.
  const [spendData, setSpendData] = useState<{
    monthStart: string
    daysElapsed: number
    daysInMonth: number
    providers: {
      id: string
      name: string
      provider: string
      enabled: boolean
      monthlyQuota: number
      quota: number | null
      usedThisMonth: number
      anonymousThisMonth: number
      remaining: number | null
      percentUsed: number | null
      exhausted: boolean
      projectedCalls: number
      byTool: { tool: string; calls: number; anonymous: number; failed: number }[]
      history: { month: string; calls: number }[]
    }[]
    totals: {
      calls: number
      anonymous: number
      remaining: number
      nearQuota: number
      exhausted: number
    }
  } | null>(null)
  const [spendLoading, setSpendLoading] = useState(false)
  const [spendError, setSpendError] = useState("")

  const loadSpend = async () => {
    setSpendLoading(true)
    setSpendError("")
    try {
      const res = await fetch("/api/db/usage", { headers: authHeaders() })
      const data = await res.json().catch(() => null)
      if (res.ok && data?.ok) {
        setSpendData(data)
      } else {
        setSpendError(data?.error || "Could not load provider usage.")
      }
    } catch {
      setSpendError("Could not reach the usage ledger.")
    } finally {
      setSpendLoading(false)
    }
  }

  useEffect(() => {
    if (activeTab === "spend") {
      void loadSpend()
    }
  }, [activeTab])

  // Page Editor State
  const [editingPageId, setEditingPageId] = useState<string | null>(null)
  const [pageForm, setPageForm] = useState({
    slug: "",
    title: "",
    navTitle: "",
    description: "",
    content: "",
    showInNav: true,
    status: "published" as "published" | "draft",
  })
  const [pageError, setPageError] = useState("")

  // Single notification surface for the admin console. Firing the app-wide
  // notify stack too drew the same message twice in the same corner.
  const showToast = (
    msg: string,
    tone: "success" | "error" | "info" = "success",
  ) => {
    setToastTone(tone)
    setToastMessage(msg)
    setTimeout(() => setToastMessage(""), 3500)
  }

  const handlePriceChange = (toolId: string, rawVal: string) => {
    handleUsdPriceChange(toolId, rawVal)
  }

  const handlePriceBlur = (toolId: string, toolName: string) => {
    const p = toolPrices[toolId] ?? (toolTiers[toolId] === "pro" ? 4.99 : 0)
    const ghs =
      ghsPrices[toolId] ?? Math.round(Number(p) * exchangeRate * 100) / 100
    showToast(
      `Price for '${toolName}' set to $${Number(p).toFixed(2)} USD (GH₵ ${ghs.toFixed(2)} GHS).`,
    )
  }

  // Change store-wide active currency
  const handleCurrencySelect = (currency: SupportedCurrency) => {
    setActiveCurrency(currency)
    setActiveCurrencyState(currency)
    showToast(
      `Store display currency set to ${
        currency === "GHS" ? "Ghanaian Cedi (GH₵)" : "US Dollar ($)"
      }.`,
    )
  }

  // Update backend exchange rate
  const handleUpdateBackendRate = async () => {
    const parsed = parseFloat(rateInput)
    if (isNaN(parsed) || parsed <= 0) {
      showToast("Please enter a valid positive exchange rate.")
      return
    }
    setIsUpdatingRate(true)
    try {
      await fetch("/api/currency", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "set_rate", rate: parsed }),
      })
    } catch {}
    setExchangeRate(parsed)
    setExchangeRateState(parsed)

    // Recalculate all GHS equivalents with the new backend rate
    const updatedGhs: Record<string, number> = {}
    for (const [id, usd] of Object.entries(toolPrices)) {
      updatedGhs[id] = Math.round(usd * parsed * 100) / 100
    }
    setGhsPrices(updatedGhs)
    setCalcGhs((parseFloat(calcUsd || "0") * parsed).toFixed(2))
    setIsUpdatingRate(false)
    showToast(`Exchange rate updated: 1 USD = ${parsed.toFixed(2)} GHS`)
  }

  // Fetch real-time market exchange rate
  const handleFetchLiveRate = async () => {
    setIsUpdatingRate(true)
    const res = await fetchAndApplyLiveMarketRate()
    setIsUpdatingRate(false)
    if (res.success && res.rate > 0) {
      setRateInput(res.rate.toString())
      setExchangeRate(res.rate)
      setExchangeRateState(res.rate)

      const updatedGhs: Record<string, number> = {}
      for (const [id, usd] of Object.entries(toolPrices)) {
        updatedGhs[id] = Math.round(usd * res.rate * 100) / 100
      }
      setGhsPrices(updatedGhs)
      setCalcGhs((parseFloat(calcUsd || "0") * res.rate).toFixed(2))
      showToast(res.message)
    } else {
      showToast(res.message)
    }
  }

  // Real-time backend conversion when user edits USD price
  const handleUsdPriceChange = async (toolId: string, rawVal: string) => {
    const val = parseFloat(rawVal)
    const newUsd = isNaN(val) || val < 0 ? 0 : Math.round(val * 100) / 100
    // setToolPrice syncs the tier and sends both in one request.
    await setToolPrice(toolId, newUsd)
    setToolPrices((prev) => ({ ...prev, [toolId]: newUsd }))
    setToolTiers((prev) => ({
      ...prev,
      [toolId]: newUsd > 0 ? "pro" : "standard",
    }))

    // Trigger backend conversion from USD -> GHS
    try {
      const conv = await convertCurrencyOnBackend(
        newUsd,
        "USD",
        "GHS",
        exchangeRate,
      )
      setGhsPrices((prev) => ({ ...prev, [toolId]: conv.convertedAmount }))
    } catch {
      setGhsPrices((prev) => ({
        ...prev,
        [toolId]: Math.round(newUsd * exchangeRate * 100) / 100,
      }))
    }
  }

  // Real-time backend conversion when user edits GHS (Cedi) price
  const handleGhsPriceChange = async (toolId: string, rawVal: string) => {
    const val = parseFloat(rawVal)
    const newGhs = isNaN(val) || val < 0 ? 0 : Math.round(val * 100) / 100
    setGhsPrices((prev) => ({ ...prev, [toolId]: newGhs }))

    // Trigger backend conversion from GHS -> USD
    let convertedUsd: number
    try {
      const conv = await convertCurrencyOnBackend(
        newGhs,
        "GHS",
        "USD",
        exchangeRate,
      )
      convertedUsd = conv.convertedAmount
    } catch {
      convertedUsd = Math.round((newGhs / exchangeRate) * 100) / 100
    }

    // setToolPrice syncs the tier and sends both in one request.
    await setToolPrice(toolId, convertedUsd)
    setToolPrices((prev) => ({ ...prev, [toolId]: convertedUsd }))
    setToolTiers((prev) => ({
      ...prev,
      [toolId]: convertedUsd > 0 ? "pro" : "standard",
    }))
  }

  // Interactive quick calculator converters
  const handleCalcUsdChange = async (val: string) => {
    setCalcUsd(val)
    const num = parseFloat(val) || 0
    setCalcLoading(true)
    try {
      const res = await convertCurrencyOnBackend(
        num,
        "USD",
        "GHS",
        exchangeRate,
      )
      setCalcGhs(res.convertedAmount.toFixed(2))
    } catch {
      setCalcGhs((num * exchangeRate).toFixed(2))
    } finally {
      setCalcLoading(false)
    }
  }

  const handleCalcGhsChange = async (val: string) => {
    setCalcGhs(val)
    const num = parseFloat(val) || 0
    setCalcLoading(true)
    try {
      const res = await convertCurrencyOnBackend(
        num,
        "GHS",
        "USD",
        exchangeRate,
      )
      setCalcUsd(res.convertedAmount.toFixed(2))
    } catch {
      setCalcUsd((num / exchangeRate).toFixed(2))
    } finally {
      setCalcLoading(false)
    }
  }

  const handleTierToggle = async (toolId: string) => {
    const current = toolTiers[toolId] || "standard"
    const next = current === "pro" ? "standard" : "pro"
    // setToolTier keeps the price in step and sends both in one request.
    const saved = await setToolTier(toolId, next)
    const tiers = getAllToolTiers()
    const prices = getAllToolPrices()
    setToolTiers(tiers)
    setToolPrices(prices)
    const p = prices[toolId] ?? 0
    setGhsPrices((prev) => ({
      ...prev,
      [toolId]: Math.round(p * exchangeRate * 100) / 100,
    }))
    showToast(
      saved
        ? `Tool '${toolId}' updated to ${next.toUpperCase()} tier.`
        : `Tool '${toolId}' changed to ${next.toUpperCase()} in this browser only — the server did not accept the write, so other visitors still see the old tier. Check the administrator session and retry.`,
    )
  }

  const handleLoadPricingPageTemplate = () => {
    const lines = [
      "# Plans & Tool Pricing",
      "",
      "Transparent, flexible pricing for all 37 creative, conversion, and intelligence tools. Run tools completely client-side in your browser with zero upload latency.",
      "",
      "## All-Access Pro Subscription",
      `- **Monthly Pro Plan:** $19.00 USD / month (or GH₵ ${(19 * exchangeRate).toFixed(2)} GHS / month via Mobile Money / Card)`,
      "- **Unlimited access** to all Pro PDF utilities, OCR scanners, AI workflows, and Studio workspaces.",
      "- Commercial-use rights and priority local client processing.",
      "",
      "## Individual Tool Tiers & Prices",
      "| Tool | Category | Tier | Price (USD / GHS) |",
      "| :--- | :--- | :--- | :--- |",
    ]
    tools.forEach((t) => {
      const isPro = (toolTiers[t.id] || "standard") === "pro"
      const price = toolPrices[t.id] ?? (isPro ? 4.99 : 0)
      const priceLabel =
        price === 0
          ? "Free"
          : `$${price.toFixed(2)} USD (GH₵ ${(price * exchangeRate).toFixed(2)} GHS)`
      lines.push(
        `| ${t.name} | ${t.category} | ${
          isPro ? "PRO" : "Standard"
        } | ${priceLabel} |`,
      )
    })
    lines.push(
      "",
      "### Need Custom Enterprise Volumes?",
      "Contact support or request approval directly from the workspace console.",
    )

    setEditingPageId(null)
    setPageForm({
      slug: "pricing",
      title: "Plans & Tool Pricing",
      navTitle: "Pricing",
      description:
        "Complete list of Masterfilepro subscription tiers and per-tool prices.",
      content: lines.join("\n"),
      showInNav: true,
      status: "published",
    })
    showToast("Loaded dynamic Pricing Page template into editor.")
  }

  const handleApprovePro = (userId: string) => {
    if (isRootAdmin(userId)) {
      showToast(
        "Root administrator Pro status is permanently active and locked.",
      )
      return
    }
    approveProSubscription(userId)
    setUserList(getAllUsers())
    showToast("User subscription successfully approved.")
  }

  const handleRevokePro = (userId: string) => {
    if (isRootAdmin(userId)) {
      showToast(
        "Root administrator Pro status is permanently active and locked.",
      )
      return
    }
    revokeProSubscription(userId)
    setUserList(getAllUsers())
    showToast("User subscription reverted to standard.")
  }

  const handleRoleToggle = (
    userId: string,
    currentRole: "admin" | "sub-admin" | "user",
  ) => {
    if (isRootAdmin(userId)) {
      showToast(
        "Root administrator account is locked and cannot have its role changed.",
      )
      return
    }
    const nextRole = currentRole === "admin" ? "user" : "admin"
    try {
      updateUserRole(userId, nextRole)
      setUserList(getAllUsers())
      showToast(`User role updated to ${nextRole.toUpperCase()}.`)
    } catch (e: any) {
      showToast(e.message || "Failed to update role.")
    }
  }

  const handleRoleChange = (
    userId: string,
    newRole: "admin" | "sub-admin" | "user",
  ) => {
    if (isRootAdmin(userId)) {
      showToast(
        "Root administrator account is locked and cannot have its role changed.",
      )
      return
    }
    try {
      updateUserRole(userId, newRole)
      setUserList(getAllUsers())
      showToast(`User role updated to ${newRole.toUpperCase()}.`)
    } catch (e: any) {
      showToast(e.message || "Failed to update role.")
    }
  }

  const handleDeleteUser = (userId: string, userName: string) => {
    if (isRootAdmin(userId)) {
      showToast("Root administrator account is locked and cannot be deleted.")
      return
    }
    if (
      typeof window !== "undefined" &&
      window.confirm &&
      !window.confirm(`Permanently remove account for "${userName}"?`)
    ) {
      return
    }
    try {
      deleteUser(userId)
      setUserList(getAllUsers())
      showToast(`User "${userName}" has been removed.`)
    } catch (e: any) {
      showToast(e.message || "Failed to delete user.")
    }
  }

  const handleToggleRequirePasswordReset = (u: UserAccount) => {
    try {
      const nextVal = !u.requirePasswordReset
      requireUserPasswordReset(u.id, nextVal)
      setUserList(getAllUsers())
      showToast(
        nextVal
          ? `Password reset required for ${u.name} upon next sign-in.`
          : `Password reset requirement cleared for ${u.name}.`,
      )
    } catch (err: any) {
      showToast(err.message || "Failed to update password policy.")
    }
  }

  const handleOpenChangePassword = (u: UserAccount) => {
    // Only allow root admin password modification via modal
    if (!isRootAdmin(u)) {
      showToast(
        "Administrators cannot view or set users' passwords directly. Use 'Require Reset' instead.",
      )
      return
    }
    setPasswordTargetUser(u)
    setNewPasswordValue("")
    setConfirmPasswordValue("")
    setPasswordError("")
    setShowPasswordText(false)
    setShowPasswordModal(true)
  }

  const handleSavePassword = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!passwordTargetUser) return
    if (!newPasswordValue || newPasswordValue.length < 12) {
      setPasswordError("Password must be at least 12 characters long.")
      return
    }
    if (newPasswordValue !== confirmPasswordValue) {
      setPasswordError("Passwords do not match.")
      return
    }
    try {
      await changeUserPassword(passwordTargetUser.id, newPasswordValue)
      setShowPasswordModal(false)
      const targetName = passwordTargetUser.name
      setPasswordTargetUser(null)
      showToast(`Password successfully updated for ${targetName}.`)
    } catch (err: any) {
      setPasswordError(err.message || "Failed to update password.")
    }
  }

  const handleCreateUser = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    setNewUserError("")
    try {
      const created = await createUserByAdmin(newUserForm)
      setUserList(getAllUsers())
      setShowAddUserModal(false)
      setNewUserForm({
        name: "",
        email: "",
        password: "",
        role: "user",
        subscriptionTier: "standard",
      })
      showToast(`User "${created.name}" created successfully.`)
    } catch (err: any) {
      setNewUserError(err.message || "Failed to create user.")
    }
  }

  const handleBatchImportUsers = async () => {
    const lines = importText
      .split(/[\r\n]+/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (lines.length === 0) {
      setImportError("Please enter at least one user email or line.")
      return
    }

    setIsImporting(true)
    setImportError("")
    try {
      const existing = getAllUsers()
      const newAccounts: UserAccount[] = []
      const now = new Date().toISOString()

      for (const line of lines) {
        // Supported formats: email OR email, name OR email, name, role, tier
        const parts = line.split(",").map((p) => p.trim())
        const email = parts[0]?.toLowerCase()
        if (!email || !email.includes("@")) continue

        if (existing.some((e) => e.email.toLowerCase() === email)) continue
        if (newAccounts.some((n) => n.email.toLowerCase() === email)) continue

        const name = parts[1] || email.split("@")[0].replace(/[._-]/g, " ")
        const role = parts[2] as any || importRole
        const tier = parts[3] as any || importTier
        const proStatus = tier === "pro" ? "active" : "none"

        newAccounts.push({
          id: `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
          name,
          email,
          provider: "email",
          role: role === "admin" || role === "sub-admin" ? role : "user",
          subscriptionTier: tier === "pro" ? "pro" : "standard",
          proStatus,
          createdAt: now,
          lastLoginAt: now,
        })
      }

      if (newAccounts.length === 0) {
        setImportError(
          "All entered email addresses already exist in directory or are invalid.",
        )
        setIsImporting(false)
        return
      }

      await pushUsersToServer(newAccounts)
      const refreshed = await syncUsersWithServer()
      setUserList(refreshed)
      setShowImportModal(false)
      setImportText("")
      showToast(
        `Successfully imported ${newAccounts.length} user accounts to cloud database.`,
      )
    } catch (err: any) {
      setImportError(err.message || "Failed to import users.")
    } finally {
      setIsImporting(false)
    }
  }

  const handleOpenEditUser = (u: UserAccount) => {
    setEditingUser(u)
    setEditUserForm({
      name: u.name,
      email: u.email,
      role: u.role || "user",
      subscriptionTier: u.subscriptionTier || "standard",
      proStatus: u.proStatus || "none",
    })
    setEditUserRequireReset(!!u.requirePasswordReset)
    setEditUserError("")
    setShowEditUserModal(true)
  }

  const handleSaveEditUser = async (e?: React.FormEvent) => {
    if (e) e.preventDefault()
    if (!editingUser) return
    setEditUserError("")

    const isRoot = isRootAdmin(editingUser)

    try {
      const updated = await updateUserDetails(editingUser.id, {
        ...editUserForm,
        ...(isRoot
          ? {
              name: editingUser.name,
              role: "admin",
              subscriptionTier: "pro",
              proStatus: "active",
            }
          : {
              requirePasswordReset: editUserRequireReset,
            }),
      })
      setUserList(getAllUsers())
      setShowEditUserModal(false)
      setEditingUser(null)
      showToast(
        isRoot
          ? `Root administrator credentials updated successfully.`
          : `User "${updated.name}" updated successfully.`,
      )
    } catch (err: any) {
      setEditUserError(err.message || "Failed to update user details.")
    }
  }

  const handleExportUsers = (format: "csv" | "json") => {
    try {
      const usersToExport = getAllUsers()
      let content = ""
      let mimeType = ""
      let filename = ""

      if (format === "json") {
        content = JSON.stringify(usersToExport, null, 2)
        mimeType = "application/json"
        filename = `masterfilepro-users-${new Date().toISOString().slice(0, 10)}.json`
      } else {
        const headers = [
          "ID",
          "Name",
          "Email",
          "Role",
          "Subscription Tier",
          "Pro Status",
          "Created At",
          "Last Login At",
        ]
        const rows = usersToExport.map((u) => [
          u.id,
          u.name || "",
          u.email || "",
          u.role || "user",
          u.subscriptionTier || "standard",
          u.proStatus || "none",
          u.createdAt || "",
          u.lastLoginAt || "",
        ])
        content = [
          headers.join(","),
          ...rows.map((r) => r.map(escapeCsvField).join(",")),
        ].join("\n")
        mimeType = "text/csv;charset=utf-8;"
        filename = `masterfilepro-users-${new Date().toISOString().slice(0, 10)}.csv`
      }

      if (typeof window !== "undefined" && typeof document !== "undefined") {
        const blob = new Blob([content], { type: mimeType })
        const url = URL.createObjectURL(blob)
        const link = document.createElement("a")
        link.href = url
        link.download = filename
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        URL.revokeObjectURL(url)
      }
      showToast(
        `Exported ${usersToExport.length} registered accounts as ${format.toUpperCase()}.`,
      )
    } catch {
      showToast("Failed to export user accounts.", "error")
    }
  }

  // Payment Gateway Handlers
  const handleToggleGatewayEnabled = (id: PaymentProvider) => {
    const gw = gateways.find((g) => g.id === id)
    if (!gw) return
    const updated = { ...gw, enabled: !gw.enabled }
    saveGateway(updated)
    setGateways(getAllGateways())
    showToast(`${gw.name} is now ${updated.enabled ? "ACTIVE" : "DISABLED"}.`)
  }

  const handleToggleGatewayMode = (id: PaymentProvider) => {
    const gw = gateways.find((g) => g.id === id)
    if (!gw) return
    const nextMode: "test" | "live" = gw.mode === "test" ? "live" : "test"
    const updated = { ...gw, mode: nextMode }
    saveGateway(updated)
    setGateways(getAllGateways())
    showToast(`${gw.name} switched to ${nextMode.toUpperCase()} mode.`)
  }

  const handleUpdateGatewayField = (
    id: PaymentProvider,
    field: keyof PaymentGatewayConfig,
    value: any,
  ) => {
    const gw = gateways.find((g) => g.id === id)
    if (!gw) return
    const updated = { ...gw, [field]: value }
    // Answer from the typed value, not from storage: the cache only holds a mask,
    // and re-reading it after every keystroke replaced what was being typed.
    setGateways((prev) => prev.map((g) => (g.id === id ? updated : g)))
    // Text fields are written on blur: a save fired per keystroke races itself and
    // can persist a partial key.
    const textFields: (keyof PaymentGatewayConfig)[] = [
      "publicKey",
      "secretKey",
      "webhookSecret",
      "endpointUrl",
    ]
    if (!textFields.includes(field)) saveGateway(updated)
  }

  const handleCommitGatewayField = (id: PaymentProvider) => {
    const gw = gateways.find((g) => g.id === id)
    if (!gw) return
    saveGateway(gw)
    setGateways(getAllGateways())
  }

  type GatewaySecretField = "secretKey" | "webhookSecret"

  const startGatewaySecretDraft = (id: PaymentProvider, field: GatewaySecretField) => {
    const key = `${id}:${field}`
    setReplacingGatewaySecret((prev) => ({ ...prev, [key]: true }))
    setGatewaySecretDrafts((prev) => ({ ...prev, [key]: "" }))
    // Replacement text starts masked; "Show what I typed" is an opt-in reveal of
    // the admin's own draft, never of the stored key.
    setRevealGatewayDraft((prev) => ({ ...prev, [key]: false }))
  }

  const cancelGatewaySecretDraft = (id: PaymentProvider, field: GatewaySecretField) => {
    const key = `${id}:${field}`
    setReplacingGatewaySecret((prev) => ({ ...prev, [key]: false }))
    setGatewaySecretDrafts((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
    setRevealGatewayDraft((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const commitGatewaySecretDraft = (
    id: PaymentProvider,
    field: GatewaySecretField,
  ) => {
    const key = `${id}:${field}`
    const draft = (gatewaySecretDrafts[key] ?? "").trim()
    // An empty box means the admin backed out, not "erase the working key".
    if (!draft) {
      cancelGatewaySecretDraft(id, field)
      return
    }
    const gw = gateways.find((g) => g.id === id)
    if (!gw) return
    const previous = (gw[field] as string) || ""
    const mask = previous.includes("•") ? previous : "••••••••"
    const flag =
      field === "secretKey" ? "hasSecretKey" : "hasWebhookSecret"
    // The masked value here is a guess; the server's reply carries the new key's
    // real last-4 tail, so refresh from it once the write has landed.
    void saveGateway({ ...gw, [field]: draft }).then(async () => {
      const fresh = await syncGatewaysWithServer()
      if (fresh.length) setGateways(fresh)
    })
    setGateways((prev) =>
      prev.map((g) =>
        g.id === id ? { ...g, [field]: mask, [flag]: true } : g,
      ),
    )
    cancelGatewaySecretDraft(id, field)
    showToast(
      `${gw.name} ${field === "secretKey" ? "secret key" : "webhook secret"} replaced.`,
    )
  }

  const handleSetPrimaryGateway = (id: PaymentProvider) => {
    setActiveGateway(id)
    setActiveGatewayId(id)
    setGateways(getAllGateways())
    showToast(`Primary checkout gateway set to ${id.toUpperCase()}.`)
  }

  const handleTestGateway = async (id: PaymentProvider) => {
    setTestingGatewayId(id)
    try {
      const result = await testGatewayConnection(id)
      setGateways(getAllGateways())
      if (result.success) {
        showToast(result.message)
      } else {
        showToast(`Test failed: ${result.message}`)
      }
    } finally {
      setTestingGatewayId(null)
    }
  }

  // Page Manager Handlers
  const handleSavePage = (e: React.FormEvent) => {
    e.preventDefault()
    setPageError("")
    try {
      if (editingPageId) {
        updateCustomPage(editingPageId, pageForm)
        showToast("Page updated successfully.")
      } else {
        createCustomPage(pageForm)
        showToast("New page created and route registered.")
      }
      setCustomPages(getCustomPages())
      setEditingPageId(null)
      setPageForm({
        slug: "",
        title: "",
        navTitle: "",
        description: "",
        content: "",
        showInNav: true,
        status: "published",
      })
    } catch (err) {
      setPageError(err instanceof Error ? err.message : "Failed to save page")
    }
  }

  const handleDeletePage = (id: string, slug: string) => {
    if (
      typeof window !== "undefined" &&
      window.confirm &&
      !window.confirm(`Delete page '/${slug}'?`)
    ) {
      return
    }
    deleteCustomPage(id)
    setCustomPages(getCustomPages())
    showToast(`Page '/${slug}' deleted.`)
  }

  const handleStartEdit = (page: CustomPage) => {
    setEditingPageId(page.id)
    setPageForm({
      slug: page.slug,
      title: page.title,
      navTitle: page.navTitle || page.title,
      description: page.description || "",
      content: page.content,
      showInNav: page.showInNav,
      status: page.status,
    })
  }

  const [selectedCategory, setSelectedCategory] = useState("all")

  const handleBulkSetProPrice = async (amount: number) => {
    const proIds = tools
      .filter((t) => (toolTiers[t.id] || "standard") === "pro")
      .map((t) => t.id)
    const saved = await setBulkToolPrices(proIds, amount)
    setToolPrices(getAllToolPrices())
    setToolTiers(getAllToolTiers())
    showToast(
      saved
        ? `Updated all ${proIds.length} Pro tools to $${amount.toFixed(2)} USD.`
        : `Pricing for ${proIds.length} tools did not reach the server, so other visitors still see the old tiers.`,
    )
  }

  const handleBulkSetStandardFree = async () => {
    const stdIds = tools
      .filter((t) => (toolTiers[t.id] || "standard") === "standard")
      .map((t) => t.id)
    const saved = await setBulkToolPrices(stdIds, 0)
    setToolPrices(getAllToolPrices())
    setToolTiers(getAllToolTiers())
    showToast(
      saved
        ? `Reset all ${stdIds.length} Standard tools to FREE ($0.00).`
        : `Reset for ${stdIds.length} tools did not reach the server, so other visitors still see the old tiers.`,
    )
  }

  const proCount = Object.values(toolTiers).filter((t) => t === "pro").length
  const filteredTools = tools.filter((t) => {
    const matchesQuery =
      t.name.toLowerCase().includes(toolQuery.toLowerCase()) ||
      t.category.toLowerCase().includes(toolQuery.toLowerCase()) ||
      t.id.toLowerCase().includes(toolQuery.toLowerCase())
    const matchesCategory =
      selectedCategory === "all" ||
      t.category.toLowerCase() === selectedCategory.toLowerCase()
    return matchesQuery && matchesCategory
  })

  return (
    <div
      className="page-enter admin-console"
      style={{ maxWidth: "1080px", margin: "0 auto", paddingBottom: "60px" }}
    >
      {/* Header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          marginBottom: "24px",
        }}
      >
        <div>
          <div className="eyebrow" style={{ color: "#00C9B7" }}>
            CONTROL PANEL
          </div>
          <h1 style={{ fontSize: "28px", marginTop: "4px" }}>
            Administrator Dashboard
          </h1>
          <p className="page-subtitle">
            Manage tool subscription tiers, user Pro activations, payment
            transactions, gateways, and dynamic custom page routes.
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <span
            style={{
              fontSize: "11px",
              padding: "4px 8px",
              borderRadius: "4px",
              background: "rgba(0,201,183,0.15)",
              color: "#00C9B7",
              fontWeight: 600,
            }}
          >
            Admin: {currentUser.email}
          </span>
        </div>
      </div>

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: "fixed",
            bottom: "28px",
            right: "28px",
            zIndex: 99999,
            padding: "12px 20px",
            background: "var(--surface)",
            border: `1px solid ${
              toastTone === "error"
                ? "rgba(239,68,68,0.5)"
                : toastTone === "info"
                  ? "rgba(59,130,246,0.5)"
                  : "rgba(16,185,129,0.5)"
            }`,
            borderRadius: "10px",
            color:
              toastTone === "error"
                ? "#ef4444"
                : toastTone === "info"
                  ? "#3b82f6"
                  : "#10b981",
            boxShadow: "0 10px 30px rgba(0,0,0,0.4)",
            fontSize: "13px",
            fontWeight: 600,
            display: "flex",
            alignItems: "center",
            gap: "10px",
            backdropFilter: "blur(12px)",
          }}
        >
          {toastTone === "error" ? (
            <AlertCircle size={18} />
          ) : (
            <Check size={18} />
          )}{" "}
          {toastMessage}
        </div>
      )}

      {/* Tabs */}
      <div
        className="admin-nav-bar"
        role="navigation"
        aria-label="Admin Dashboard Navigation"
      >
        <div className="admin-nav-wrapper">
          {canScrollLeft && (
            <button
              type="button"
              className="admin-nav-scroll-btn left"
              onClick={() => scrollNav("left")}
              aria-label="Scroll navigation left"
              title="Scroll left"
            >
              <ChevronLeft size={16} />
            </button>
          )}

          <div
            ref={adminNavTrackRef}
            className="admin-nav-track"
            onScroll={updateScrollState}
            onWheel={(e) => {
              if (adminNavTrackRef.current && e.deltaY !== 0) {
                adminNavTrackRef.current.scrollLeft += e.deltaY * 0.9
                updateScrollState()
              }
            }}
          >
            <button
              type="button"
              className={`admin-nav-tab ${
                activeTab === "tiers" ? "active" : ""
              }`}
              onClick={() => setActiveTab("tiers")}
              title="Tool Tiers"
            >
              <SlidersHorizontal size={16} className="admin-nav-icon" />
              <span className="admin-nav-label">Tool Tiers</span>
              <span className="admin-nav-badge pro">{proCount} Pro</span>
            </button>

            <button
              type="button"
              className={`admin-nav-tab ${
                activeTab === "users" ? "active" : ""
              }`}
              onClick={() => setActiveTab("users")}
              title="User Approvals"
            >
              <Users size={16} className="admin-nav-icon" />
              <span className="admin-nav-label">User Approvals</span>
              <span
                className={`admin-nav-badge ${
                  userList.length > 0 ? "highlight" : ""
                }`}
              >
                {userList.length}
              </span>
            </button>

            <button
              type="button"
              className={`admin-nav-tab ${
                activeTab === "pages" ? "active" : ""
              }`}
              onClick={() => setActiveTab("pages")}
              title="Page Manager"
            >
              <FileCode2 size={16} className="admin-nav-icon" />
              <span className="admin-nav-label">Page Manager</span>
              <span className="admin-nav-badge">{customPages.length}</span>
            </button>

            <button
              type="button"
              className={`admin-nav-tab ${
                activeTab === "integrations" ? "active" : ""
              }`}
              onClick={() => setActiveTab("integrations")}
              title="Payment Gateways"
            >
              <CreditCard size={16} className="admin-nav-icon" />
              <span className="admin-nav-label">Payment Gateways</span>
              <span
                className={`admin-nav-badge ${
                  gateways.filter((g) => g.enabled).length > 0
                    ? "active-badge"
                    : ""
                }`}
              >
                {gateways.filter((g) => g.enabled).length} Active
              </span>
            </button>

            <button
              type="button"
              className={`admin-nav-tab ${
                activeTab === "transactions" ? "active" : ""
              }`}
              onClick={() => setActiveTab("transactions")}
              title="Transactions"
            >
              <Receipt size={16} className="admin-nav-icon" />
              <span className="admin-nav-label">Transactions</span>
            </button>

            <button
              type="button"
              className={`admin-nav-tab ${
                activeTab === "apis" ? "active" : ""
              }`}
              onClick={() => setActiveTab("apis")}
              title="PDF & Cloud APIs"
            >
              <Cpu size={16} className="admin-nav-icon" />
              <span className="admin-nav-label">PDF & Cloud APIs</span>
              <span className="admin-nav-badge subtle">Priorities</span>
            </button>

            <button
              type="button"
              className={`admin-nav-tab ${
                activeTab === "spend" ? "active" : ""
              }`}
              onClick={() => setActiveTab("spend")}
              title="Monthly Provider Spend"
            >
              <BarChart3 size={16} className="admin-nav-icon" />
              <span className="admin-nav-label">Cloud Spend</span>
            </button>

            <button
              type="button"
              className={`admin-nav-tab ${
                activeTab === "insights" ? "active" : ""
              }`}
              onClick={() => setActiveTab("insights")}
              title="Customer Feedback & Insights"
            >
              <Activity size={16} className="admin-nav-icon" />
              <span className="admin-nav-label">Feedback & Insights</span>
            </button>

            <button
              type="button"
              className={`admin-nav-tab ${
                activeTab === "settings" ? "active" : ""
              }`}
              onClick={() => setActiveTab("settings")}
              title="Database & Settings"
            >
              <Database size={16} className="admin-nav-icon" />
              <span className="admin-nav-label">Database & Settings</span>
              <span className="admin-nav-badge db-status">
                <span className="admin-status-dot" />
                Live
              </span>
            </button>
          </div>

          {canScrollRight && (
            <button
              type="button"
              className="admin-nav-scroll-btn right"
              onClick={() => scrollNav("right")}
              aria-label="Scroll navigation right"
              title="Scroll right"
            >
              <ChevronRight size={16} />
            </button>
          )}
        </div>
      </div>

      {/* TAB 1: TOOL TIER MANAGER */}
      {activeTab === "tiers" && (
        <div>
          {/* Pricing & Tier Stats */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fit, minmax(min(100%, 160px), 1fr))",
              gap: "12px",
              marginBottom: "16px",
            }}
          >
            <div
              className="panel"
              style={{
                padding: "12px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
              }}
            >
              <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                TOTAL PLATFORM TOOLS
              </span>
              <span style={{ fontSize: "20px", fontWeight: 700 }}>
                {tools.length}
              </span>
            </div>
            <div
              className="panel"
              style={{
                padding: "12px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
              }}
            >
              <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                PRO / PAID TOOLS
              </span>
              <span
                style={{ fontSize: "20px", fontWeight: 700, color: "#00C9B7" }}
              >
                {proCount}
              </span>
            </div>
            <div
              className="panel"
              style={{
                padding: "12px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
              }}
            >
              <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                STANDARD / FREE TOOLS
              </span>
              <span
                style={{ fontSize: "20px", fontWeight: 700, color: "#10b981" }}
              >
                {tools.length - proCount}
              </span>
            </div>
            <div
              className="panel"
              style={{
                padding: "12px 16px",
                display: "flex",
                flexDirection: "column",
                gap: "4px",
              }}
            >
              <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                PRO ACCESS PLAN
              </span>
              <span
                style={{ fontSize: "16px", fontWeight: 700, marginTop: "2px" }}
              >
                {activeCurrency === "GHS"
                  ? `GH₵ ${(19 * exchangeRate).toFixed(2)} GHS / mo`
                  : "$19 USD / mo"}
              </span>
            </div>
          </div>

          {/* Currency Control & Real-time Backend Conversion Station */}
          <div
            className="panel"
            style={{
              padding: "14px 18px",
              marginBottom: "16px",
              background:
                "linear-gradient(135deg, var(--surface) 0%, rgba(99, 102, 241, 0.05) 100%)",
              border: "1px solid rgba(99, 102, 241, 0.25)",
              borderRadius: "10px",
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
              <div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    fontWeight: 700,
                    fontSize: "13px",
                    color: "var(--text)",
                  }}
                >
                  <Coins size={16} style={{ color: "#00C9B7" }} />
                  <span>Currency &amp; Backend Conversion Station</span>
                  <span
                    style={{
                      fontSize: "10px",
                      padding: "2px 8px",
                      borderRadius: "12px",
                      background: "rgba(16, 185, 129, 0.15)",
                      color: "#10b981",
                      fontWeight: 700,
                    }}
                  >
                    ● Backend API Active (/api/currency)
                  </span>
                </div>
                <p
                  style={{
                    fontSize: "11px",
                    color: "var(--muted)",
                    margin: "2px 0 0 0",
                  }}
                >
                  Exchange rates and pricing calculations are automatically
                  handled via the backend conversion engine.
                </p>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "14px",
                paddingTop: "10px",
                borderTop: "1px solid var(--border)",
              }}
            >
              {/* Backend Exchange Rate Setting */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "12px",
                }}
              >
                <span style={{ fontWeight: 600, color: "var(--text)" }}>
                  Backend Rate:
                </span>
                <span style={{ color: "var(--muted)" }}>1 USD =</span>
                <div style={{ position: "relative", display: "inline-block" }}>
                  <input
                    aria-label="Backend rate (cedis per US dollar)"
                    type="number"
                    step="0.05"
                    min="0.1"
                    value={rateInput}
                    onChange={(e) => setRateInput(e.target.value)}
                    style={{
                      width: "80px",
                      padding: "4px 8px 4px 18px",
                      fontSize: "12px",
                      borderRadius: "5px",
                      border: "1px solid var(--border)",
                      background: "var(--surface)",
                      color: "var(--text)",
                      fontWeight: 700,
                    }}
                  />
                  <span
                    style={{
                      position: "absolute",
                      left: "6px",
                      top: "4px",
                      fontSize: "11px",
                      color: "var(--muted)",
                    }}
                  >
                    ₵
                  </span>
                </div>
                <span style={{ color: "var(--muted)" }}>GHS</span>
                <button
                  type="button"
                  className="secondary"
                  style={{
                    fontSize: "11px",
                    padding: "4px 10px",
                    borderRadius: "5px",
                  }}
                  disabled={isUpdatingRate}
                  onClick={handleUpdateBackendRate}
                >
                  {isUpdatingRate ? "Syncing..." : "Update Rate"}
                </button>
                <button
                  type="button"
                  style={{
                    fontSize: "11px",
                    padding: "4px 10px",
                    borderRadius: "5px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    background: "rgba(0, 201, 183, 0.12)",
                    border: "1px solid rgba(0, 201, 183, 0.35)",
                    color: "var(--accent)",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                  disabled={isUpdatingRate}
                  onClick={handleFetchLiveRate}
                  title="Fetch current live real-time rate from foreign exchange market"
                >
                  <RefreshCw size={11} />
                  <span>Sync Live Rate</span>
                </button>
              </div>

              {/* Real-time Bidirectional Sandbox Calculator */}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "11px",
                  background: "var(--surface)",
                  padding: "4px 10px",
                  borderRadius: "6px",
                  border: "1px solid var(--border)",
                }}
              >
                <span style={{ color: "var(--muted)", fontWeight: 600 }}>
                  Live Test Converter:
                </span>
                <div
                  style={{ display: "flex", alignItems: "center", gap: "3px" }}
                >
                  <span>$</span>
                  <input
                    aria-label="Amount in US dollars"
                    type="number"
                    step="1"
                    value={calcUsd}
                    onChange={(e) => handleCalcUsdChange(e.target.value)}
                    style={{
                      width: "60px",
                      padding: "2px 4px",
                      fontSize: "11px",
                      borderRadius: "3px",
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      color: "var(--text)",
                      fontWeight: 600,
                    }}
                  />
                  <span style={{ color: "var(--muted)" }}>USD</span>
                </div>
                <ArrowRightLeft
                  size={12}
                  style={{
                    color: calcLoading ? "#00C9B7" : "var(--muted)",
                  }}
                />
                <div
                  style={{ display: "flex", alignItems: "center", gap: "3px" }}
                >
                  <span>GH₵</span>
                  <input
                    aria-label="Amount in Ghana cedis"
                    type="number"
                    step="1"
                    value={calcGhs}
                    onChange={(e) => handleCalcGhsChange(e.target.value)}
                    style={{
                      width: "65px",
                      padding: "2px 4px",
                      fontSize: "11px",
                      borderRadius: "3px",
                      border: "1px solid var(--border)",
                      background: "var(--bg)",
                      color: "var(--text)",
                      fontWeight: 600,
                    }}
                  />
                  <span style={{ color: "var(--muted)" }}>GHS</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bulk Pricing Actions */}
          <div
            className="panel"
            style={{
              padding: "10px 16px",
              marginBottom: "16px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span
                style={{
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "var(--text)",
                }}
              >
                Bulk Price Adjust:
              </span>
              <button
                type="button"
                className="secondary"
                style={{
                  fontSize: "11px",
                  padding: "4px 10px",
                  borderRadius: "5px",
                }}
                onClick={() => handleBulkSetProPrice(4.99)}
              >
                Set All Pro → $4.99
              </button>
              <button
                type="button"
                className="secondary"
                style={{
                  fontSize: "11px",
                  padding: "4px 10px",
                  borderRadius: "5px",
                }}
                onClick={() => handleBulkSetProPrice(2.99)}
              >
                Set All Pro → $2.99
              </button>
              <button
                type="button"
                className="secondary"
                style={{
                  fontSize: "11px",
                  padding: "4px 10px",
                  borderRadius: "5px",
                }}
                onClick={handleBulkSetStandardFree}
              >
                Reset Standard → Free ($0)
              </button>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "16px",
              gap: "12px",
            }}
          >
            <p style={{ fontSize: "12px", color: "var(--muted)", margin: 0 }}>
              Adjust individual tool prices and toggle <strong>PRO</strong> or{" "}
              <strong>STANDARD</strong> tiers.
            </p>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <select
                aria-label="Filter tools by category"
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                style={{
                  padding: "6px 12px",
                  fontSize: "12px",
                  borderRadius: "6px",
                  border: "1px solid var(--border)",
                  background: "var(--surface)",
                  color: "var(--text)",
                }}
              >
                <option value="all">All Categories</option>
                <option value="File tools">File tools</option>
                <option value="AI text tools">AI text tools</option>
                <option value="Audio tools">Audio tools</option>
                <option value="QR tools">QR tools</option>
                <option value="Studio & Collaboration">
                  Studio & Collaboration
                </option>
              </select>
              <div style={{ position: "relative", width: "220px" }}>
                <input
                  aria-label="Tools"
                  type="text"
                  placeholder="Filter tools..."
                  value={toolQuery}
                  onChange={(e) => setToolQuery(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "6px 12px 6px 30px",
                    fontSize: "12px",
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "6px",
                    color: "var(--text)",
                  }}
                />
                <Search
                  size={14}
                  style={{
                    position: "absolute",
                    left: "10px",
                    top: "9px",
                    color: "var(--muted)",
                  }}
                />
              </div>
            </div>
          </div>

          <div className="panel" style={{ padding: "0", overflow: "hidden" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: "12px",
                textAlign: "left",
              }}
            >
              <thead>
                <tr
                  style={{
                    background: "var(--surface)",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                    }}
                  >
                    Tool
                  </th>
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                    }}
                  >
                    Category
                  </th>
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                    }}
                  >
                    Current Tier
                  </th>
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                    }}
                  >
                    Monthly Sub (USD $)
                  </th>
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                    }}
                  >
                    Monthly Sub (GHS GH₵)
                  </th>
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                      textAlign: "right",
                    }}
                  >
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredTools.map((t) => {
                  const isPro = (toolTiers[t.id] || "standard") === "pro"
                  const priceVal = isPro
                    ? typeof toolPrices[t.id] === "number" &&
                      toolPrices[t.id] > 0
                      ? toolPrices[t.id]
                      : 4.99
                    : 0
                  const ghsVal = isPro
                    ? typeof ghsPrices[t.id] === "number" && ghsPrices[t.id] > 0
                      ? ghsPrices[t.id]
                      : Math.round(priceVal * exchangeRate * 100) / 100
                    : 0
                  return (
                    <tr
                      key={t.id}
                      style={{
                        borderBottom: "1px solid var(--border)",
                        transition: "background 0.15s",
                      }}
                    >
                      <td style={{ padding: "12px 16px" }}>
                        <div style={{ fontWeight: 600 }}>{t.name}</div>
                        <small style={{ color: "var(--muted)" }}>#{t.id}</small>
                      </td>
                      <td
                        style={{ padding: "12px 16px", color: "var(--muted)" }}
                      >
                        {t.category}
                      </td>
                      <td style={{ padding: "12px 16px" }}>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                            padding: "3px 8px",
                            borderRadius: "4px",
                            fontSize: "11px",
                            fontWeight: 600,
                            background: isPro
                              ? "rgba(0,201,183,0.15)"
                              : "rgba(59,130,246,0.15)",
                            color: isPro ? "#00C9B7" : "#3b82f6",
                          }}
                        >
                          {isPro ? <Lock size={12} /> : <Unlock size={12} />}
                          {isPro ? "PRO" : "STANDARD"}
                        </span>
                      </td>
                      {/* USD Column - Live Backend Conversion */}
                      <td style={{ padding: "12px 16px" }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                          }}
                        >
                          <span
                            style={{
                              color: "var(--muted)",
                              fontSize: "12px",
                              fontWeight: 600,
                            }}
                          >
                            $
                          </span>
                          <input
                            aria-label="Tool price (US dollars)"
                            type="number"
                            step="0.5"
                            min="0"
                            placeholder={isPro ? "4.99" : "0.00"}
                            value={priceVal}
                            onChange={(e) =>
                              handleUsdPriceChange(t.id, e.target.value)
                            }
                            onBlur={() => handlePriceBlur(t.id, t.name)}
                            style={{
                              width: "72px",
                              padding: "4px 8px",
                              fontSize: "12px",
                              borderRadius: "4px",
                              border: "1px solid var(--border)",
                              background: "var(--surface)",
                              color: "var(--text)",
                              fontWeight: 600,
                            }}
                          />
                          <span
                            style={{
                              fontSize: "10px",
                              color: "var(--muted)",
                              fontWeight: 600,
                            }}
                          >
                            /mo{" "}
                            {priceVal > 0 && (
                              <small
                                style={{ display: "block", color: "#00C9B7" }}
                              >
                                (${(priceVal * 10).toFixed(2)}/yr)
                              </small>
                            )}
                          </span>
                        </div>
                      </td>
                      {/* GHS Column - Live Backend Conversion */}
                      <td style={{ padding: "12px 16px" }}>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                          }}
                        >
                          <span
                            style={{
                              color: "var(--muted)",
                              fontSize: "12px",
                              fontWeight: 600,
                            }}
                          >
                            GH₵
                          </span>
                          <input
                            aria-label="Tool price (Ghana cedis)"
                            type="number"
                            step="5"
                            min="0"
                            placeholder={
                              isPro ? (4.99 * exchangeRate).toFixed(2) : "0.00"
                            }
                            value={ghsVal}
                            onChange={(e) =>
                              handleGhsPriceChange(t.id, e.target.value)
                            }
                            onBlur={() => handlePriceBlur(t.id, t.name)}
                            style={{
                              width: "78px",
                              padding: "4px 8px",
                              fontSize: "12px",
                              borderRadius: "4px",
                              border: "1px solid var(--border)",
                              background: "var(--surface)",
                              color: "var(--text)",
                              fontWeight: 600,
                            }}
                          />
                          <span
                            style={{
                              fontSize: "10px",
                              color: "var(--muted)",
                              fontWeight: 600,
                            }}
                          >
                            /mo{" "}
                            {ghsVal > 0 && (
                              <small
                                style={{ display: "block", color: "#00C9B7" }}
                              >
                                (GH₵{(ghsVal * 10).toFixed(2)}/yr)
                              </small>
                            )}
                          </span>
                          {priceVal === 0 ? (
                            <span
                              style={{
                                fontSize: "10px",
                                padding: "2px 6px",
                                borderRadius: "3px",
                                background: "rgba(16,185,129,0.15)",
                                color: "#10b981",
                                fontWeight: 700,
                              }}
                            >
                              FREE
                            </span>
                          ) : (
                            <span
                              style={{
                                fontSize: "10px",
                                padding: "2px 6px",
                                borderRadius: "3px",
                                background: "rgba(0,201,183,0.15)",
                                color: "#00C9B7",
                                fontWeight: 600,
                              }}
                            >
                              PAID
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        <button
                          className="secondary"
                          style={{
                            padding: "5px 12px",
                            fontSize: "11px",
                            borderRadius: "6px",
                            border: "1px solid var(--border)",
                            background: isPro
                              ? "rgba(59,130,246,0.1)"
                              : "rgba(0,201,183,0.1)",
                            color: isPro ? "#3b82f6" : "#00C9B7",
                          }}
                          onClick={() => handleTierToggle(t.id)}
                        >
                          {isPro ? "Demote to Standard" : "Promote to Pro"}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: USER APPROVALS / USER MANAGEMENT */}
      {activeTab === "users" && (
        <div>
          {/* Header & Quick Actions */}
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "16px",
              gap: "12px",
              flexWrap: "wrap",
            }}
          >
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  marginBottom: "4px",
                }}
              >
                <h2
                  style={{
                    fontSize: "16px",
                    fontWeight: 700,
                    margin: 0,
                    color: "var(--text)",
                  }}
                >
                  User Management & Approvals
                </h2>
                <span
                  style={{
                    fontSize: "11px",
                    background: "rgba(0, 201, 183, 0.15)",
                    color: "#00C9B7",
                    padding: "2px 8px",
                    borderRadius: "12px",
                    fontWeight: 600,
                  }}
                >
                  {userList.length} Total
                </span>
                <span
                  style={{
                    fontSize: "11px",
                    background: "rgba(16, 185, 129, 0.12)",
                    color: "#10b981",
                    padding: "2px 8px",
                    borderRadius: "12px",
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "5px",
                  }}
                  title="Bi-directional real-time cloud synchronization active across all devices"
                >
                  <span
                    style={{
                      width: "6px",
                      height: "6px",
                      borderRadius: "50%",
                      background: "#10b981",
                      display: "inline-block",
                    }}
                  />
                  Live Cloud Sync
                </span>
              </div>
              <p
                style={{
                  fontSize: "12px",
                  color: "var(--muted)",
                  margin: 0,
                }}
              >
                Review registered accounts, edit profiles, promote roles, manage
                Pro activations, change passwords, and export directories.
              </p>
              <div
                style={{
                  fontSize: "11px",
                  color: "#eab308",
                  marginTop: "4px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                }}
              >
                <Lock size={12} /> Root Administrator account is permanently
                locked from deletion and demotion.
              </div>
            </div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                type="button"
                className="secondary"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "7px 12px",
                  fontSize: "12px",
                  fontWeight: 600,
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                }}
                onClick={handleRefreshUsers}
                disabled={isRefreshingUsers}
                title="Synchronize user directory with serverless cloud database"
              >
                <RefreshCw
                  size={14}
                  className={isRefreshingUsers ? "spin" : ""}
                />
                {isRefreshingUsers ? "Syncing..." : "Sync Cloud"}
              </button>
              <button
                type="button"
                className="secondary"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "7px 12px",
                  fontSize: "12px",
                  fontWeight: 600,
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                }}
                onClick={() => handleExportUsers("csv")}
                title="Export user directory as CSV"
              >
                <Download size={14} /> Export CSV
              </button>
              <button
                type="button"
                className="secondary"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "7px 12px",
                  fontSize: "12px",
                  fontWeight: 600,
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                }}
                onClick={() => handleExportUsers("json")}
                title="Export user directory as JSON"
              >
                <Download size={14} /> JSON
              </button>
              <button
                type="button"
                className="secondary"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "7px 12px",
                  fontSize: "12px",
                  fontWeight: 600,
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                }}
                onClick={() => {
                  setImportError("")
                  setImportText("")
                  setShowImportModal(true)
                }}
                title="Batch import user accounts directly into cloud database"
              >
                <Upload size={14} /> Import Users
              </button>
              <button
                type="button"
                className="primary"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "7px 14px",
                  fontSize: "12px",
                  fontWeight: 600,
                  borderRadius: "8px",
                }}
                onClick={() => {
                  setNewUserError("")
                  setShowAddUserModal(true)
                }}
              >
                <Plus size={15} /> Add User
              </button>
            </div>
          </div>

          {/* Directory Metrics Summary Cards */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: "12px",
              marginBottom: "16px",
            }}
          >
            <div
              className="panel"
              style={{
                padding: "12px 16px",
                border: "1px solid var(--border)",
                borderRadius: "10px",
                background: "var(--surface)",
              }}
            >
              <div
                style={{
                  fontSize: "11px",
                  color: "var(--muted)",
                  textTransform: "uppercase",
                  letterSpacing: "0.5px",
                  fontWeight: 600,
                }}
              >
                Total Registered
              </div>
              <div
                style={{
                  fontSize: "22px",
                  fontWeight: 700,
                  marginTop: "4px",
                  color: "var(--text)",
                }}
              >
                {userList.length}
              </div>
              <div
                style={{
                  fontSize: "11px",
                  color: "var(--muted)",
                  marginTop: "2px",
                }}
              >
                Active in directory
              </div>
            </div>

            <div
              className="panel"
              style={{
                padding: "12px 16px",
                border: "1px solid rgba(16, 185, 129, 0.3)",
                borderRadius: "10px",
                background: "rgba(16, 185, 129, 0.05)",
              }}
            >
              <div
                style={{
                  fontSize: "11px",
                  color: "#10b981",
                  textTransform: "uppercase",
                  letterSpacing: "0.5px",
                  fontWeight: 600,
                }}
              >
                Active Pro
              </div>
              <div
                style={{
                  fontSize: "22px",
                  fontWeight: 700,
                  marginTop: "4px",
                  color: "#10b981",
                }}
              >
                {
                  userList.filter(
                    (u) =>
                      u.subscriptionTier === "pro" && u.proStatus === "active",
                  ).length
                }
              </div>
              <div
                style={{
                  fontSize: "11px",
                  color: "var(--muted)",
                  marginTop: "2px",
                }}
              >
                Unrestricted tools access
              </div>
            </div>

            <div
              className="panel"
              style={{
                padding: "12px 16px",
                border: "1px solid rgba(234, 179, 8, 0.3)",
                borderRadius: "10px",
                background: "rgba(234, 179, 8, 0.05)",
                cursor:
                  userList.filter((u) => u.proStatus === "pending").length > 0
                    ? "pointer"
                    : "default",
              }}
              onClick={() => {
                const count = userList.filter(
                  (u) => u.proStatus === "pending",
                ).length
                if (count > 0) {
                  setUserStatusFilter(
                    userStatusFilter === "pending" ? "all" : "pending",
                  )
                }
              }}
              title={
                userList.filter((u) => u.proStatus === "pending").length > 0
                  ? "Click to filter pending approvals"
                  : undefined
              }
            >
              <div
                style={{
                  fontSize: "11px",
                  color: "#eab308",
                  textTransform: "uppercase",
                  letterSpacing: "0.5px",
                  fontWeight: 600,
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <span>Pending Approvals</span>
                {userList.filter((u) => u.proStatus === "pending").length >
                  0 && (
                  <span
                    style={{
                      fontSize: "10px",
                      background: "rgba(234, 179, 8, 0.2)",
                      padding: "1px 6px",
                      borderRadius: "8px",
                    }}
                  >
                    Needs action
                  </span>
                )}
              </div>
              <div
                style={{
                  fontSize: "22px",
                  fontWeight: 700,
                  marginTop: "4px",
                  color: "#eab308",
                }}
              >
                {userList.filter((u) => u.proStatus === "pending").length}
              </div>
              <div
                style={{
                  fontSize: "11px",
                  color: "var(--muted)",
                  marginTop: "2px",
                }}
              >
                Awaiting admin review
              </div>
            </div>

            <div
              className="panel"
              style={{
                padding: "12px 16px",
                border: "1px solid rgba(0, 201, 183, 0.3)",
                borderRadius: "10px",
                background: "rgba(0, 201, 183, 0.05)",
              }}
            >
              <div
                style={{
                  fontSize: "11px",
                  color: "#00C9B7",
                  textTransform: "uppercase",
                  letterSpacing: "0.5px",
                  fontWeight: 600,
                }}
              >
                Administrators
              </div>
              <div
                style={{
                  fontSize: "22px",
                  fontWeight: 700,
                  marginTop: "4px",
                  color: "#00C9B7",
                }}
              >
                {
                  userList.filter(
                    (u) => u.role === "admin" || u.role === "sub-admin",
                  ).length
                }
              </div>
              <div
                style={{
                  fontSize: "11px",
                  color: "var(--muted)",
                  marginTop: "2px",
                }}
              >
                Admin & sub-admin roles
              </div>
            </div>
          </div>

          {/* Search & Filter Controls */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "10px",
              marginBottom: "12px",
              flexWrap: "wrap",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                flex: "1 1 240px",
                maxWidth: "380px",
                position: "relative",
              }}
            >
              <Search
                size={14}
                style={{
                  position: "absolute",
                  left: "10px",
                  color: "var(--muted)",
                }}
              />
              <input
                aria-label="Search users"
                type="text"
                placeholder="Search users by name, email, or ID…"
                value={userSearchQuery}
                onChange={(e) => setUserSearchQuery(e.target.value)}
                style={{
                  width: "100%",
                  padding: "7px 12px 7px 30px",
                  fontSize: "12px",
                  borderRadius: "8px",
                  border: "1px solid var(--border)",
                  background: "var(--surface)",
                  color: "var(--text)",
                }}
              />
              {userSearchQuery && (
                <button
                  type="button"
                  onClick={() => setUserSearchQuery("")}
                  style={{
                    position: "absolute",
                    right: "8px",
                    background: "none",
                    border: "none",
                    color: "var(--muted)",
                    fontSize: "12px",
                    cursor: "pointer",
                  }}
                >
                  ✕
                </button>
              )}
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                flexWrap: "wrap",
              }}
            >
              <div
                style={{ display: "flex", alignItems: "center", gap: "6px" }}
              >
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--muted)",
                    fontWeight: 600,
                  }}
                >
                  Role:
                </span>
                <select
                  aria-label="Role"
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value as any)}
                  style={{
                    padding: "6px 10px",
                    fontSize: "11px",
                    borderRadius: "6px",
                    border: "1px solid var(--border)",
                    background: "var(--surface)",
                    color: "var(--text)",
                    cursor: "pointer",
                  }}
                >
                  <option value="all">All Roles</option>
                  <option value="admin">Admin</option>
                  <option value="sub-admin">Sub-Admin</option>
                  <option value="user">User</option>
                </select>
              </div>

              <div
                style={{ display: "flex", alignItems: "center", gap: "6px" }}
              >
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--muted)",
                    fontWeight: 600,
                  }}
                >
                  Status:
                </span>
                <select
                  aria-label="Status"
                  value={userStatusFilter}
                  onChange={(e) => setUserStatusFilter(e.target.value as any)}
                  style={{
                    padding: "6px 10px",
                    fontSize: "11px",
                    borderRadius: "6px",
                    border: "1px solid var(--border)",
                    background: "var(--surface)",
                    color: "var(--text)",
                    cursor: "pointer",
                  }}
                >
                  <option value="all">All Statuses</option>
                  <option value="pro">Active Pro</option>
                  <option value="pending">Pending Approval</option>
                  <option value="standard">Standard</option>
                </select>
              </div>

              {(userSearchQuery ||
                userRoleFilter !== "all" ||
                userStatusFilter !== "all") && (
                <button
                  type="button"
                  className="text-button"
                  style={{
                    fontSize: "11px",
                    color: "var(--accent)",
                    cursor: "pointer",
                    background: "none",
                    border: "none",
                    padding: "4px 6px",
                  }}
                  onClick={() => {
                    setUserSearchQuery("")
                    setUserRoleFilter("all")
                    setUserStatusFilter("all")
                  }}
                >
                  Clear filters
                </button>
              )}

              <span
                style={{
                  fontSize: "11px",
                  color: "var(--muted)",
                  marginLeft: "4px",
                }}
              >
                Showing{" "}
                {
                  userList.filter((u) => {
                    if (userSearchQuery.trim()) {
                      const q = userSearchQuery.trim().toLowerCase()
                      const matchName = (u.name || "").toLowerCase().includes(q)
                      const matchEmail = (u.email || "")
                        .toLowerCase()
                        .includes(q)
                      const matchId = (u.id || "").toLowerCase().includes(q)
                      if (!matchName && !matchEmail && !matchId) return false
                    }
                    if (userRoleFilter !== "all") {
                      if ((u.role || "user") !== userRoleFilter) return false
                    }
                    if (userStatusFilter !== "all") {
                      if (
                        userStatusFilter === "pro" &&
                        !(
                          u.subscriptionTier === "pro" &&
                          u.proStatus === "active"
                        )
                      ) {
                        return false
                      }
                      if (
                        userStatusFilter === "pending" &&
                        u.proStatus !== "pending"
                      ) {
                        return false
                      }
                      if (
                        userStatusFilter === "standard" &&
                        (u.subscriptionTier === "pro" ||
                          u.proStatus === "active" ||
                          u.proStatus === "pending")
                      ) {
                        return false
                      }
                    }
                    return true
                  }).length
                }{" "}
                of {userList.length}
              </span>
            </div>
          </div>
          <div className="panel" style={{ padding: "0", overflow: "hidden" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                fontSize: "12px",
                textAlign: "left",
              }}
            >
              <thead>
                <tr
                  style={{
                    background: "var(--surface)",
                    borderBottom: "1px solid var(--border)",
                  }}
                >
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                    }}
                  >
                    User
                  </th>
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                    }}
                  >
                    Role
                  </th>
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                    }}
                  >
                    Pro Status
                  </th>
                  <th
                    style={{
                      padding: "12px 16px",
                      color: "var(--muted)",
                      fontWeight: 600,
                      textAlign: "right",
                    }}
                  >
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const filtered = userList.filter((u) => {
                    if (userSearchQuery.trim()) {
                      const q = userSearchQuery.trim().toLowerCase()
                      const matchName = (u.name || "").toLowerCase().includes(q)
                      const matchEmail = (u.email || "")
                        .toLowerCase()
                        .includes(q)
                      const matchId = (u.id || "").toLowerCase().includes(q)
                      if (!matchName && !matchEmail && !matchId) return false
                    }
                    if (userRoleFilter !== "all") {
                      if ((u.role || "user") !== userRoleFilter) return false
                    }
                    if (userStatusFilter !== "all") {
                      if (
                        userStatusFilter === "pro" &&
                        !(
                          u.subscriptionTier === "pro" &&
                          u.proStatus === "active"
                        )
                      ) {
                        return false
                      }
                      if (
                        userStatusFilter === "pending" &&
                        u.proStatus !== "pending"
                      ) {
                        return false
                      }
                      if (
                        userStatusFilter === "standard" &&
                        (u.subscriptionTier === "pro" ||
                          u.proStatus === "active" ||
                          u.proStatus === "pending")
                      ) {
                        return false
                      }
                    }
                    return true
                  })

                  if (userList.length === 0) {
                    return (
                      <tr>
                        <td
                          colSpan={4}
                          style={{
                            padding: "36px 20px",
                            textAlign: "center",
                            color: "var(--muted)",
                          }}
                        >
                          <div
                            style={{
                              marginBottom: "6px",
                              fontWeight: 600,
                              color: "var(--text)",
                            }}
                          >
                            No Registered Accounts Found
                          </div>
                          <div
                            style={{ fontSize: "12px", marginBottom: "12px" }}
                          >
                            Accounts created on any browser or device are
                            synchronized with the cloud database.
                          </div>
                          <button
                            type="button"
                            className="secondary"
                            style={{
                              padding: "6px 14px",
                              fontSize: "12px",
                              borderRadius: "6px",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                            }}
                            onClick={handleRefreshUsers}
                            disabled={isRefreshingUsers}
                          >
                            <RefreshCw
                              size={13}
                              className={isRefreshingUsers ? "spin" : ""}
                            />
                            {isRefreshingUsers
                              ? "Syncing..."
                              : "Sync Cloud Now"}
                          </button>
                        </td>
                      </tr>
                    )
                  }

                  if (filtered.length === 0) {
                    return (
                      <tr>
                        <td
                          colSpan={4}
                          style={{
                            padding: "32px 16px",
                            textAlign: "center",
                            color: "var(--muted)",
                          }}
                        >
                          {userStatusFilter === "pending" ? (
                            <div>
                              <div
                                style={{
                                  fontWeight: 600,
                                  color: "var(--text)",
                                  marginBottom: "4px",
                                }}
                              >
                                No Pending Pro Approvals
                              </div>
                              <div style={{ fontSize: "12px" }}>
                                There are currently no registered users
                                requesting free Pro approval.
                              </div>
                              <button
                                type="button"
                                className="text-button"
                                style={{
                                  marginTop: "10px",
                                  color: "var(--accent)",
                                  cursor: "pointer",
                                  fontSize: "12px",
                                  fontWeight: 600,
                                }}
                                onClick={() => setUserStatusFilter("all")}
                              >
                                View all {userList.length} registered accounts →
                              </button>
                            </div>
                          ) : (
                            <div>
                              <div
                                style={{
                                  fontWeight: 600,
                                  color: "var(--text)",
                                  marginBottom: "4px",
                                }}
                              >
                                No Matching Accounts
                              </div>
                              <div style={{ fontSize: "12px" }}>
                                No users match the currently applied search or
                                filter criteria.
                              </div>
                              <button
                                type="button"
                                className="text-button"
                                style={{
                                  marginTop: "10px",
                                  color: "var(--accent)",
                                  cursor: "pointer",
                                  fontSize: "12px",
                                  fontWeight: 600,
                                }}
                                onClick={() => {
                                  setUserSearchQuery("")
                                  setUserRoleFilter("all")
                                  setUserStatusFilter("all")
                                }}
                              >
                                Reset filters to view all ({userList.length}) →
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  }

                  return filtered.map((u) => {
                    const isRoot = isRootAdmin(u)
                    const isProActive =
                      u.subscriptionTier === "pro" && u.proStatus === "active"
                    const isPending = u.proStatus === "pending"
                    const initials = (u.name || "U")
                      .split(" ")
                      .map((p) => p[0])
                      .slice(0, 2)
                      .join("")
                      .toUpperCase()

                    return (
                      <tr
                        key={u.id}
                        style={{ borderBottom: "1px solid var(--border)" }}
                      >
                        <td style={{ padding: "12px 16px" }}>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "10px",
                            }}
                          >
                            <div
                              style={{
                                width: "30px",
                                height: "30px",
                                borderRadius: "50%",
                                background: isRoot
                                  ? "rgba(234, 179, 8, 0.2)"
                                  : "rgba(0, 201, 183, 0.15)",
                                color: isRoot ? "#eab308" : "#00C9B7",
                                display: "grid",
                                placeItems: "center",
                                fontWeight: 700,
                                fontSize: "11px",
                                flexShrink: 0,
                              }}
                            >
                              {initials}
                            </div>
                            <div>
                              <div
                                style={{
                                  fontWeight: 600,
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "6px",
                                }}
                              >
                                {u.name}
                                {isRoot && (
                                  <span
                                    style={{
                                      fontSize: "10px",
                                      padding: "1px 6px",
                                      borderRadius: "10px",
                                      background: "rgba(234, 179, 8, 0.2)",
                                      color: "#eab308",
                                      fontWeight: 700,
                                      border:
                                        "1px solid rgba(234, 179, 8, 0.4)",
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: "3px",
                                    }}
                                  >
                                    <Lock size={10} /> Root
                                  </span>
                                )}
                              </div>
                              <div
                                style={{
                                  fontSize: "11px",
                                  color: "var(--muted)",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "6px",
                                  marginTop: "2px",
                                }}
                              >
                                <span>{u.email}</span>
                                <span>•</span>
                                <span style={{ opacity: 0.7 }}>{u.id}</span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: "12px 16px" }}>
                          {isRoot ? (
                            <span
                              style={{
                                padding: "3px 8px",
                                borderRadius: "4px",
                                fontSize: "11px",
                                fontWeight: 700,
                                background: "rgba(234,179,8,0.2)",
                                color: "#eab308",
                                border: "1px solid rgba(234,179,8,0.4)",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                              }}
                            >
                              <Lock size={11} /> ROOT ADMIN
                            </span>
                          ) : (
                            <select
                              value={u.role || "user"}
                              aria-label={`Change role for ${u.name}`}
                              onChange={(e) =>
                                handleRoleChange(
                                  u.id,
                                  e.target
                                    .value as "admin" | "sub-admin" | "user",
                                )
                              }
                              style={{
                                padding: "4px 8px",
                                fontSize: "11px",
                                borderRadius: "4px",
                                border: "1px solid var(--border)",
                                background:
                                  u.role === "admin"
                                    ? "rgba(234,179,8,0.15)"
                                    : u.role === "sub-admin"
                                      ? "rgba(0,201,183,0.15)"
                                      : "var(--surface)",
                                color:
                                  u.role === "admin"
                                    ? "#eab308"
                                    : u.role === "sub-admin"
                                      ? "#00C9B7"
                                      : "var(--text)",
                                fontWeight: 600,
                                cursor: "pointer",
                              }}
                            >
                              <option value="user">User</option>
                              <option value="sub-admin">Sub-Admin</option>
                              <option value="admin">Admin</option>
                            </select>
                          )}
                        </td>
                        <td style={{ padding: "12px 16px" }}>
                          {isRoot ? (
                            <span
                              style={{
                                padding: "3px 8px",
                                borderRadius: "4px",
                                fontSize: "11px",
                                fontWeight: 700,
                                background: "rgba(16,185,129,0.2)",
                                color: "#10b981",
                                border: "1px solid rgba(16,185,129,0.4)",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                              }}
                            >
                              <Lock size={11} /> PERMANENT PRO
                            </span>
                          ) : (
                            <div
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "6px",
                                flexWrap: "wrap",
                              }}
                            >
                              <span
                                style={{
                                  padding: "3px 8px",
                                  borderRadius: "4px",
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  background: isProActive
                                    ? "rgba(16,185,129,0.15)"
                                    : isPending
                                      ? "rgba(234,179,8,0.15)"
                                      : "var(--surface)",
                                  color: isProActive
                                    ? "#10b981"
                                    : isPending
                                      ? "#eab308"
                                      : "var(--muted)",
                                }}
                              >
                                {isProActive
                                  ? "ACTIVE PRO"
                                  : isPending
                                    ? "PENDING APPROVAL"
                                    : "STANDARD"}
                              </span>
                              {u.requirePasswordReset && (
                                <span
                                  style={{
                                    padding: "2px 6px",
                                    borderRadius: "4px",
                                    fontSize: "10px",
                                    fontWeight: 600,
                                    background: "rgba(245, 158, 11, 0.15)",
                                    color: "#f59e0b",
                                    border:
                                      "1px solid rgba(245, 158, 11, 0.35)",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "3px",
                                  }}
                                  title="User will be prompted to choose a new password upon next sign-in"
                                >
                                  <RotateCcw size={10} /> Reset Req
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td
                          style={{
                            padding: "12px 16px",
                            textAlign: "right",
                          }}
                        >
                          <div
                            style={{
                              display: "inline-flex",
                              gap: "6px",
                              alignItems: "center",
                            }}
                          >
                            {/* Edit User Button */}
                            <button
                              className="secondary"
                              style={{
                                padding: "4px 8px",
                                fontSize: "11px",
                                borderRadius: "4px",
                                border: "1px solid var(--border)",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "3px",
                              }}
                              onClick={() => handleOpenEditUser(u)}
                              title={`Edit profile details for ${u.name}`}
                            >
                              <Edit2 size={12} /> Edit
                            </button>

                            {/* Root Admin: ONLY Change Password */}
                            {isRoot ? (
                              <button
                                className="secondary"
                                style={{
                                  padding: "4px 10px",
                                  fontSize: "11px",
                                  borderRadius: "4px",
                                  border: "1px solid rgba(234,179,8,0.4)",
                                  color: "#eab308",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                }}
                                onClick={() => handleOpenChangePassword(u)}
                                title="Change root administrator password"
                              >
                                <Key size={12} /> Change Password
                              </button>
                            ) : (
                              <>
                                {isProActive ? (
                                  <button
                                    className="secondary"
                                    style={{
                                      padding: "4px 8px",
                                      fontSize: "11px",
                                      borderRadius: "4px",
                                      border: "1px solid var(--border)",
                                    }}
                                    onClick={() => handleRevokePro(u.id)}
                                  >
                                    Revoke Pro
                                  </button>
                                ) : (
                                  <button
                                    className="primary"
                                    style={{
                                      padding: "4px 8px",
                                      fontSize: "11px",
                                      borderRadius: "4px",
                                    }}
                                    onClick={() => handleApprovePro(u.id)}
                                  >
                                    Approve Pro
                                  </button>
                                )}
                                <button
                                  className="secondary"
                                  style={{
                                    padding: "4px 8px",
                                    fontSize: "11px",
                                    borderRadius: "4px",
                                    border: u.requirePasswordReset
                                      ? "1px solid rgba(245, 158, 11, 0.5)"
                                      : "1px solid var(--border)",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "3px",
                                    color: u.requirePasswordReset
                                      ? "#f59e0b"
                                      : "var(--text)",
                                    background: u.requirePasswordReset
                                      ? "rgba(245, 158, 11, 0.12)"
                                      : undefined,
                                  }}
                                  onClick={() =>
                                    handleToggleRequirePasswordReset(u)
                                  }
                                  title={
                                    u.requirePasswordReset
                                      ? "Password reset is enforced on next login (click to cancel)"
                                      : `Require ${u.name} to reset password on next login`
                                  }
                                >
                                  <RotateCcw size={12} />{" "}
                                  {u.requirePasswordReset
                                    ? "Reset Required"
                                    : "Require Reset"}
                                </button>
                                <button
                                  className="secondary"
                                  style={{
                                    padding: "4px 8px",
                                    fontSize: "11px",
                                    borderRadius: "4px",
                                    border: "1px solid rgba(239,68,68,0.3)",
                                    color: "#ef4444",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "3px",
                                  }}
                                  onClick={() => handleDeleteUser(u.id, u.name)}
                                  title={`Delete ${u.name}`}
                                >
                                  <Trash2 size={12} /> Delete
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                })()}
              </tbody>
            </table>
          </div>

          {/* Add User Modal */}
          {showAddUserModal && (
            <div
              style={{
                position: "fixed",
                inset: 0,
                background: "rgba(0,0,0,0.7)",
                backdropFilter: "blur(4px)",
                display: "grid",
                placeItems: "center",
                zIndex: 999999,
                padding: "20px",
              }}
              onClick={() => setShowAddUserModal(false)}
            >
              <div
                style={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: "16px",
                  padding: "24px",
                  maxWidth: "460px",
                  width: "100%",
                  boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "16px",
                  }}
                >
                  <h3
                    style={{
                      fontSize: "16px",
                      margin: 0,
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <Plus size={18} color="#00C9B7" /> Add New User
                  </h3>
                  <button
                    onClick={() => setShowAddUserModal(false)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "var(--muted)",
                      cursor: "pointer",
                      fontSize: "18px",
                    }}
                  >
                    ✕
                  </button>
                </div>

                {newUserError && (
                  <div
                    style={{
                      padding: "8px 12px",
                      background: "rgba(239, 68, 68, 0.15)",
                      border: "1px solid rgba(239, 68, 68, 0.3)",
                      borderRadius: "6px",
                      color: "#ef4444",
                      fontSize: "12px",
                      marginBottom: "14px",
                    }}
                  >
                    {newUserError}
                  </div>
                )}

                <form onSubmit={handleCreateUser}>
                  <div style={{ marginBottom: "12px" }}>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "var(--muted)",
                        marginBottom: "4px",
                      }}
                    >
                      Full Name
                    </label>
                    <input
                      aria-label="Full Name"
                      type="text"
                      required
                      placeholder="e.g. Alex Morgan"
                      value={newUserForm.name}
                      onChange={(e) =>
                        setNewUserForm({ ...newUserForm, name: e.target.value })
                      }
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        background: "var(--bg)",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        color: "var(--text)",
                        fontSize: "13px",
                      }}
                    />
                  </div>

                  <div style={{ marginBottom: "12px" }}>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "var(--muted)",
                        marginBottom: "4px",
                      }}
                    >
                      Email Address
                    </label>
                    <input
                      aria-label="Email Address"
                      type="email"
                      required
                      placeholder="user@masterfilepro.com"
                      value={newUserForm.email}
                      onChange={(e) =>
                        setNewUserForm({
                          ...newUserForm,
                          email: e.target.value,
                        })
                      }
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        background: "var(--bg)",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        color: "var(--text)",
                        fontSize: "13px",
                      }}
                    />
                  </div>

                  <div style={{ marginBottom: "12px" }}>
                    <label
                      style={{
                        display: "block",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "var(--muted)",
                        marginBottom: "4px",
                      }}
                    >
                      Initial Password (min 8 chars)
                    </label>
                    <input
                      aria-label="Password"
                      type="password"
                      required
                      minLength={8}
                      placeholder="••••••••••••"
                      value={newUserForm.password}
                      onChange={(e) =>
                        setNewUserForm({
                          ...newUserForm,
                          password: e.target.value,
                        })
                      }
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        background: "var(--bg)",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        color: "var(--text)",
                        fontSize: "13px",
                      }}
                    />
                  </div>

                  <div
                    className="admin-form-two-col"
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "12px",
                      marginBottom: "18px",
                    }}
                  >
                    <div>
                      <label
                        style={{
                          display: "block",
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "var(--muted)",
                          marginBottom: "4px",
                        }}
                      >
                        Role
                      </label>
                      <select
                        aria-label="Role"
                        value={newUserForm.role}
                        onChange={(e) =>
                          setNewUserForm({
                            ...newUserForm,
                            role: e.target.value as any,
                          })
                        }
                        style={{
                          width: "100%",
                          padding: "8px 12px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          borderRadius: "8px",
                          color: "var(--text)",
                          fontSize: "13px",
                        }}
                      >
                        <option value="user">Standard User</option>
                        <option value="sub-admin">Sub-Admin</option>
                        <option value="admin">Full Admin</option>
                      </select>
                    </div>

                    <div>
                      <label
                        style={{
                          display: "block",
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "var(--muted)",
                          marginBottom: "4px",
                        }}
                      >
                        Subscription Tier
                      </label>
                      <select
                        aria-label="Subscription Tier"
                        value={newUserForm.subscriptionTier}
                        onChange={(e) =>
                          setNewUserForm({
                            ...newUserForm,
                            subscriptionTier: e.target.value as any,
                          })
                        }
                        style={{
                          width: "100%",
                          padding: "8px 12px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          borderRadius: "8px",
                          color: "var(--text)",
                          fontSize: "13px",
                        }}
                      >
                        <option value="standard">Standard Tier</option>
                        <option value="pro">Pro (Active)</option>
                      </select>
                    </div>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      gap: "10px",
                    }}
                  >
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setShowAddUserModal(false)}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="primary">
                      Create User Account
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Batch Import Users Modal */}
          {showImportModal && (
            <div
              style={{
                position: "fixed",
                inset: 0,
                background: "rgba(0,0,0,0.7)",
                backdropFilter: "blur(4px)",
                display: "grid",
                placeItems: "center",
                zIndex: 999999,
                padding: "20px",
              }}
              onClick={() => setShowImportModal(false)}
            >
              <div
                style={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: "16px",
                  padding: "24px",
                  maxWidth: "520px",
                  width: "100%",
                  boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "16px",
                  }}
                >
                  <div>
                    <h3
                      style={{
                        fontSize: "16px",
                        fontWeight: 700,
                        margin: 0,
                        color: "var(--text)",
                      }}
                    >
                      Batch Import Users to Cloud Database
                    </h3>
                    <p
                      style={{
                        fontSize: "12px",
                        color: "var(--muted)",
                        margin: "4px 0 0",
                      }}
                    >
                      Paste email addresses below to immediately register and
                      approve them in the central cloud database.
                    </p>
                  </div>
                  <button
                    onClick={() => setShowImportModal(false)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "var(--muted)",
                      cursor: "pointer",
                      fontSize: "18px",
                    }}
                  >
                    ✕
                  </button>
                </div>

                {importError && (
                  <div
                    style={{
                      background: "rgba(239, 68, 68, 0.15)",
                      color: "#ef4444",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      fontSize: "12px",
                      marginBottom: "14px",
                      border: "1px solid rgba(239, 68, 68, 0.3)",
                    }}
                  >
                    {importError}
                  </div>
                )}

                <div style={{ marginBottom: "12px" }}>
                  <label
                    style={{
                      display: "block",
                      fontSize: "12px",
                      fontWeight: 600,
                      marginBottom: "6px",
                      color: "var(--text)",
                    }}
                  >
                    User List (One per line)
                  </label>
                  <textarea
                    aria-label="User List (One per line)"
                    rows={6}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    placeholder={`user1@gmail.com\nuser2@example.com, Sarah Connor\nuser3@firm.com, John Doe, user, pro`}
                    style={{
                      width: "100%",
                      padding: "10px",
                      fontSize: "12px",
                      fontFamily: "monospace",
                      borderRadius: "8px",
                      border: "1px solid var(--border)",
                      background: "var(--surface)",
                      color: "var(--text)",
                      boxSizing: "border-box",
                      resize: "vertical",
                    }}
                  />
                  <div
                    style={{
                      fontSize: "11px",
                      color: "var(--muted)",
                      marginTop: "4px",
                    }}
                  >
                    Format: <code>email</code> or{" "}
                    <code>email, Full Name, role, tier</code>
                  </div>
                </div>

                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "12px",
                    marginBottom: "18px",
                  }}
                >
                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "11px",
                        fontWeight: 600,
                        marginBottom: "4px",
                        color: "var(--muted)",
                      }}
                    >
                      Default Tier
                    </label>
                    <select
                      aria-label="Default Tier"
                      value={importTier}
                      onChange={(e) => setImportTier(e.target.value as any)}
                      style={{
                        width: "100%",
                        padding: "8px",
                        fontSize: "12px",
                        borderRadius: "6px",
                        border: "1px solid var(--border)",
                        background: "var(--surface)",
                        color: "var(--text)",
                      }}
                    >
                      <option value="standard">Standard Tier</option>
                      <option value="pro">Pro (Instant Active)</option>
                    </select>
                  </div>

                  <div>
                    <label
                      style={{
                        display: "block",
                        fontSize: "11px",
                        fontWeight: 600,
                        marginBottom: "4px",
                        color: "var(--muted)",
                      }}
                    >
                      Default Role
                    </label>
                    <select
                      aria-label="Default Role"
                      value={importRole}
                      onChange={(e) => setImportRole(e.target.value as any)}
                      style={{
                        width: "100%",
                        padding: "8px",
                        fontSize: "12px",
                        borderRadius: "6px",
                        border: "1px solid var(--border)",
                        background: "var(--surface)",
                        color: "var(--text)",
                      }}
                    >
                      <option value="user">Standard User</option>
                      <option value="sub-admin">Sub-Admin</option>
                    </select>
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    justifyContent: "flex-end",
                    gap: "10px",
                  }}
                >
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setShowImportModal(false)}
                    disabled={isImporting}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="primary"
                    onClick={handleBatchImportUsers}
                    disabled={isImporting}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    <Upload size={14} />
                    {isImporting
                      ? "Importing to Cloud..."
                      : "Import to Cloud Database"}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Edit User Modal */}
          {showEditUserModal && editingUser && (
            <div
              style={{
                position: "fixed",
                inset: 0,
                background: "rgba(0,0,0,0.7)",
                backdropFilter: "blur(4px)",
                display: "grid",
                placeItems: "center",
                zIndex: 999999,
                padding: "20px",
              }}
              onClick={() => setShowEditUserModal(false)}
            >
              <div
                style={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderRadius: "16px",
                  padding: "24px",
                  maxWidth: "480px",
                  width: "100%",
                  boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "16px",
                  }}
                >
                  <h3
                    style={{
                      fontSize: "16px",
                      margin: 0,
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    {isRootAdmin(editingUser) ? (
                      <>
                        <Lock size={18} color="#eab308" /> Edit Root
                        Administrator
                      </>
                    ) : (
                      <>
                        <Edit2 size={18} color="#00C9B7" /> Edit User Account
                      </>
                    )}
                  </h3>
                  <button
                    onClick={() => setShowEditUserModal(false)}
                    style={{
                      background: "none",
                      border: "none",
                      color: "var(--muted)",
                      cursor: "pointer",
                      fontSize: "18px",
                    }}
                  >
                    ✕
                  </button>
                </div>

                {isRootAdmin(editingUser) && (
                  <div
                    style={{
                      padding: "10px 14px",
                      background: "rgba(234, 179, 8, 0.12)",
                      border: "1px solid rgba(234, 179, 8, 0.35)",
                      borderRadius: "8px",
                      color: "#eab308",
                      fontSize: "12px",
                      marginBottom: "14px",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "8px",
                      lineHeight: "1.45",
                    }}
                  >
                    <Lock
                      size={15}
                      style={{ flexShrink: 0, marginTop: "2px" }}
                    />
                    <div>
                      <strong>Root Administrator Account:</strong> Status, role,
                      tier, and display name are permanently locked. The only
                      attributes that can be changed are <strong>email</strong>{" "}
                      and <strong>password</strong>.
                    </div>
                  </div>
                )}

                {editUserError && (
                  <div
                    style={{
                      padding: "8px 12px",
                      background: "rgba(239, 68, 68, 0.15)",
                      border: "1px solid rgba(239, 68, 68, 0.3)",
                      borderRadius: "6px",
                      color: "#ef4444",
                      fontSize: "12px",
                      marginBottom: "14px",
                    }}
                  >
                    {editUserError}
                  </div>
                )}

                <form onSubmit={handleSaveEditUser}>
                  <div style={{ marginBottom: "12px" }}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "var(--muted)",
                        marginBottom: "4px",
                      }}
                    >
                      <span>Full Name</span>
                      {isRootAdmin(editingUser) && (
                        <span
                          style={{
                            color: "#eab308",
                            fontSize: "11px",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "3px",
                          }}
                        >
                          <Lock size={10} /> Locked
                        </span>
                      )}
                    </label>
                    <input
                      aria-label="Name"
                      type="text"
                      required
                      value={editUserForm.name}
                      disabled={isRootAdmin(editingUser)}
                      onChange={(e) =>
                        setEditUserForm({
                          ...editUserForm,
                          name: e.target.value,
                        })
                      }
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        background: isRootAdmin(editingUser)
                          ? "rgba(255,255,255,0.03)"
                          : "var(--bg)",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        color: "var(--text)",
                        fontSize: "13px",
                        cursor: isRootAdmin(editingUser)
                          ? "not-allowed"
                          : "text",
                        opacity: isRootAdmin(editingUser) ? 0.75 : 1,
                      }}
                    />
                  </div>

                  <div style={{ marginBottom: "12px" }}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "var(--muted)",
                        marginBottom: "4px",
                      }}
                    >
                      <span>Email Address</span>
                      {isRootAdmin(editingUser) && (
                        <span
                          style={{
                            color: "#00C9B7",
                            fontSize: "11px",
                            fontWeight: 600,
                          }}
                        >
                          Editable
                        </span>
                      )}
                    </label>
                    <input
                      aria-label="Email"
                      type="email"
                      required
                      value={editUserForm.email}
                      disabled={false}
                      onChange={(e) =>
                        setEditUserForm({
                          ...editUserForm,
                          email: e.target.value,
                        })
                      }
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        background: "var(--bg)",
                        border: isRootAdmin(editingUser)
                          ? "1px solid rgba(0, 201, 183, 0.45)"
                          : "1px solid var(--border)",
                        borderRadius: "8px",
                        color: "var(--text)",
                        fontSize: "13px",
                        cursor: "text",
                      }}
                    />
                  </div>

                  <div
                    className="admin-form-two-col"
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr 1fr",
                      gap: "12px",
                      marginBottom: "14px",
                    }}
                  >
                    <div>
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "var(--muted)",
                          marginBottom: "4px",
                        }}
                      >
                        <span>Role</span>
                        {isRootAdmin(editingUser) && (
                          <span
                            style={{
                              color: "#eab308",
                              fontSize: "11px",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "3px",
                            }}
                          >
                            <Lock size={10} /> Locked
                          </span>
                        )}
                      </label>
                      <select
                        aria-label="Role"
                        value={
                          isRootAdmin(editingUser) ? "admin" : editUserForm.role
                        }
                        disabled={isRootAdmin(editingUser)}
                        onChange={(e) =>
                          setEditUserForm({
                            ...editUserForm,
                            role: e.target.value as any,
                          })
                        }
                        style={{
                          width: "100%",
                          padding: "8px 12px",
                          background: isRootAdmin(editingUser)
                            ? "rgba(255,255,255,0.03)"
                            : "var(--bg)",
                          border: "1px solid var(--border)",
                          borderRadius: "8px",
                          color: isRootAdmin(editingUser)
                            ? "#eab308"
                            : "var(--text)",
                          fontSize: "13px",
                          cursor: isRootAdmin(editingUser)
                            ? "not-allowed"
                            : "pointer",
                          opacity: isRootAdmin(editingUser) ? 0.75 : 1,
                        }}
                      >
                        <option value="user">Standard User</option>
                        <option value="sub-admin">Sub-Admin</option>
                        <option value="admin">
                          Full Admin (Locked for Root)
                        </option>
                      </select>
                    </div>

                    <div>
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "var(--muted)",
                          marginBottom: "4px",
                        }}
                      >
                        <span>Subscription Tier</span>
                        {isRootAdmin(editingUser) && (
                          <span
                            style={{
                              color: "#eab308",
                              fontSize: "11px",
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "3px",
                            }}
                          >
                            <Lock size={10} /> Locked
                          </span>
                        )}
                      </label>
                      <select
                        aria-label="Subscription Tier"
                        value={
                          isRootAdmin(editingUser)
                            ? "pro"
                            : editUserForm.subscriptionTier
                        }
                        disabled={isRootAdmin(editingUser)}
                        onChange={(e) =>
                          setEditUserForm({
                            ...editUserForm,
                            subscriptionTier: e.target.value as any,
                            proStatus:
                              e.target.value === "pro" ? "active" : "none",
                          })
                        }
                        style={{
                          width: "100%",
                          padding: "8px 12px",
                          background: isRootAdmin(editingUser)
                            ? "rgba(255,255,255,0.03)"
                            : "var(--bg)",
                          border: "1px solid var(--border)",
                          borderRadius: "8px",
                          color: isRootAdmin(editingUser)
                            ? "#10b981"
                            : "var(--text)",
                          fontSize: "13px",
                          cursor: isRootAdmin(editingUser)
                            ? "not-allowed"
                            : "pointer",
                          opacity: isRootAdmin(editingUser) ? 0.75 : 1,
                        }}
                      >
                        <option value="standard">Standard Tier</option>
                        <option value="pro">
                          Pro Tier (Permanent for Root)
                        </option>
                      </select>
                    </div>
                  </div>

                  <div style={{ marginBottom: "18px" }}>
                    <label
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        fontSize: "12px",
                        fontWeight: 600,
                        color: "var(--muted)",
                        marginBottom: "4px",
                      }}
                    >
                      <span>Pro Activation Status</span>
                      {isRootAdmin(editingUser) && (
                        <span
                          style={{
                            color: "#eab308",
                            fontSize: "11px",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "3px",
                          }}
                        >
                          <Lock size={10} /> Locked
                        </span>
                      )}
                    </label>
                    <select
                      aria-label="Pro Activation Status"
                      value={
                        isRootAdmin(editingUser)
                          ? "active"
                          : editUserForm.proStatus
                      }
                      disabled={isRootAdmin(editingUser)}
                      onChange={(e) =>
                        setEditUserForm({
                          ...editUserForm,
                          proStatus: e.target.value as any,
                        })
                      }
                      style={{
                        width: "100%",
                        padding: "8px 12px",
                        background: isRootAdmin(editingUser)
                          ? "rgba(255,255,255,0.03)"
                          : "var(--bg)",
                        border: "1px solid var(--border)",
                        borderRadius: "8px",
                        color: isRootAdmin(editingUser)
                          ? "#10b981"
                          : "var(--text)",
                        fontSize: "13px",
                        cursor: isRootAdmin(editingUser)
                          ? "not-allowed"
                          : "pointer",
                        opacity: isRootAdmin(editingUser) ? 0.75 : 1,
                      }}
                    >
                      <option value="none">None / Inactive</option>
                      <option value="pending">Pending Approval</option>
                      <option value="active">
                        Active Pro (Permanent for Root)
                      </option>
                    </select>
                  </div>

                  {/* Security & Password Policy section */}
                  {!isRootAdmin(editingUser) ? (
                    <div
                      style={{
                        marginTop: "16px",
                        padding: "14px",
                        background: "rgba(255,255,255,0.02)",
                        borderRadius: "8px",
                        border: "1px solid var(--border)",
                        marginBottom: "16px",
                      }}
                    >
                      <div
                        style={{
                          fontSize: "12.5px",
                          fontWeight: 600,
                          color: "var(--text)",
                          marginBottom: "6px",
                          display: "flex",
                          alignItems: "center",
                          gap: "6px",
                        }}
                      >
                        <RotateCcw size={14} color="#f59e0b" />
                        Password & Security Policy
                      </div>
                      <label
                        style={{
                          display: "flex",
                          alignItems: "flex-start",
                          gap: "10px",
                          cursor: "pointer",
                          fontSize: "12.5px",
                          color: "var(--text)",
                          marginTop: "6px",
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={editUserRequireReset}
                          onChange={(e) =>
                            setEditUserRequireReset(e.target.checked)
                          }
                          style={{ marginTop: "3px" }}
                        />
                        <div>
                          <strong>
                            Require password reset upon next sign-in
                          </strong>
                          <p
                            style={{
                              margin: "3px 0 0 0",
                              fontSize: "11.5px",
                              color: "var(--muted)",
                              lineHeight: 1.4,
                            }}
                          >
                            When enabled, the user will be prompted to choose a
                            new password upon their next login. For privacy and
                            security, administrators cannot view or set users'
                            plaintext passwords.
                          </p>
                        </div>
                      </label>
                    </div>
                  ) : (
                    <div
                      style={{
                        marginTop: "16px",
                        padding: "12px",
                        background: "rgba(234,179,8,0.06)",
                        borderRadius: "8px",
                        border: "1px solid rgba(234,179,8,0.25)",
                        marginBottom: "16px",
                        fontSize: "12px",
                        color: "var(--muted)",
                      }}
                    >
                      <strong style={{ color: "#eab308" }}>
                        Root Administrator Account
                      </strong>
                      <p style={{ margin: "4px 0 0 0" }}>
                        Root administrator credentials and password can be
                        updated under the <strong>Admin Settings</strong> tab.
                      </p>
                    </div>
                  )}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "flex-end",
                      gap: "10px",
                    }}
                  >
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setShowEditUserModal(false)}
                      style={{
                        padding: "8px 16px",
                        fontSize: "13px",
                        borderRadius: "8px",
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="primary"
                      style={{
                        padding: "8px 16px",
                        fontSize: "13px",
                        fontWeight: 600,
                        borderRadius: "8px",
                      }}
                    >
                      Save Changes
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* Change Root Admin Password Modal */}
          {showPasswordModal &&
            passwordTargetUser &&
            isRootAdmin(passwordTargetUser) && (
              <div
                style={{
                  position: "fixed",
                  inset: 0,
                  background: "rgba(0,0,0,0.7)",
                  backdropFilter: "blur(4px)",
                  display: "grid",
                  placeItems: "center",
                  zIndex: 999999,
                  padding: "20px",
                }}
                onClick={() => setShowPasswordModal(false)}
              >
                <div
                  style={{
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "16px",
                    padding: "24px",
                    maxWidth: "440px",
                    width: "100%",
                    boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: "14px",
                    }}
                  >
                    <h3
                      style={{
                        fontSize: "16px",
                        margin: 0,
                        display: "flex",
                        alignItems: "center",
                        gap: "8px",
                      }}
                    >
                      <Key size={18} color="#eab308" /> Change Root Admin
                      Password
                    </h3>
                    <button
                      onClick={() => setShowPasswordModal(false)}
                      style={{
                        background: "none",
                        border: "none",
                        color: "var(--muted)",
                        cursor: "pointer",
                        fontSize: "18px",
                      }}
                    >
                      ✕
                    </button>
                  </div>

                  <div
                    style={{
                      background: "rgba(255,255,255,0.03)",
                      padding: "8px 12px",
                      borderRadius: "8px",
                      marginBottom: "14px",
                      fontSize: "12px",
                    }}
                  >
                    <div>
                      <strong>User:</strong> {passwordTargetUser.name}
                    </div>
                    <small style={{ color: "var(--muted)" }}>
                      {passwordTargetUser.email}
                    </small>
                  </div>

                  {passwordError && (
                    <div
                      style={{
                        padding: "8px 12px",
                        background: "rgba(239, 68, 68, 0.15)",
                        border: "1px solid rgba(239, 68, 68, 0.3)",
                        borderRadius: "6px",
                        color: "#ef4444",
                        fontSize: "12px",
                        marginBottom: "14px",
                      }}
                    >
                      {passwordError}
                    </div>
                  )}

                  <form onSubmit={handleSavePassword}>
                    <div style={{ marginBottom: "12px" }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          marginBottom: "4px",
                        }}
                      >
                        <label
                          style={{
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "var(--muted)",
                          }}
                        >
                          New Password (min 8 chars)
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowPasswordText(!showPasswordText)}
                          style={{
                            background: "none",
                            border: "none",
                            color: "var(--muted)",
                            cursor: "pointer",
                            fontSize: "11px",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                          }}
                        >
                          {showPasswordText ? (
                            <EyeOff size={13} />
                          ) : (
                            <Eye size={13} />
                          )}
                          {showPasswordText ? "Hide" : "Show"}
                        </button>
                      </div>
                      <input
                        aria-label="New password"
                        type={showPasswordText ? "text" : "password"}
                        required
                        minLength={8}
                        placeholder="Enter new password"
                        value={newPasswordValue}
                        onChange={(e) => setNewPasswordValue(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "8px 12px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          borderRadius: "8px",
                          color: "var(--text)",
                          fontSize: "13px",
                        }}
                      />
                    </div>

                    <div style={{ marginBottom: "18px" }}>
                      <label
                        style={{
                          display: "block",
                          fontSize: "12px",
                          fontWeight: 600,
                          color: "var(--muted)",
                          marginBottom: "4px",
                        }}
                      >
                        Confirm New Password
                      </label>
                      <input
                        aria-label="Confirm New Password"
                        type={showPasswordText ? "text" : "password"}
                        required
                        minLength={8}
                        placeholder="Repeat new password"
                        value={confirmPasswordValue}
                        onChange={(e) =>
                          setConfirmPasswordValue(e.target.value)
                        }
                        style={{
                          width: "100%",
                          padding: "8px 12px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          borderRadius: "8px",
                          color: "var(--text)",
                          fontSize: "13px",
                        }}
                      />
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        gap: "10px",
                      }}
                    >
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setShowPasswordModal(false)}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="primary">
                        Update Password
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
        </div>
      )}

      {/* TAB 3: PAGE MANAGER */}
      {activeTab === "pages" && (
        <div
          className="admin-two-col-grid"
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "24px",
          }}
        >
          {/* List of Custom Pages */}
          <div>
            <h3 style={{ fontSize: "16px", marginBottom: "12px" }}>
              Custom Pages
            </h3>
            <div className="panel" style={{ padding: "0", overflow: "hidden" }}>
              <div
                style={{
                  padding: "12px 16px",
                  borderBottom: "1px solid var(--border)",
                  background: "var(--surface)",
                  fontWeight: 600,
                  fontSize: "12px",
                  color: "var(--muted)",
                }}
              >
                Published &amp; Draft Pages
              </div>
              {customPages.length === 0 ? (
                <div
                  style={{
                    padding: "32px 16px",
                    textAlign: "center",
                    color: "var(--muted)",
                    fontSize: "12px",
                  }}
                >
                  No custom pages created yet. Use the editor to add your first
                  page.
                </div>
              ) : (
                customPages.map((p) => (
                  <div
                    key={p.id}
                    style={{
                      padding: "14px 16px",
                      borderBottom: "1px solid var(--border)",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: "13px" }}>
                        {p.title}
                      </div>
                      <div
                        style={{
                          fontSize: "11px",
                          color: "var(--muted)",
                          display: "flex",
                          gap: "8px",
                          marginTop: "2px",
                        }}
                      >
                        <span>/{p.slug}</span>
                        {p.showInNav && (
                          <span style={{ color: "#00C9B7" }}>• In Sidebar</span>
                        )}
                        <span>• {p.status}</span>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        className="icon-button"
                        title="View page"
                        onClick={() => navigate(p.slug)}
                        style={{ padding: "6px" }}
                      >
                        <ExternalLink size={14} />
                      </button>
                      <button
                        className="icon-button"
                        title="Edit page"
                        onClick={() => handleStartEdit(p)}
                        style={{ padding: "6px" }}
                      >
                        <Edit2 size={14} />
                      </button>
                      <button
                        className="icon-button"
                        title="Delete page"
                        onClick={() => handleDeletePage(p.id, p.slug)}
                        style={{ padding: "6px", color: "#ef4444" }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Create / Edit Form */}
          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "12px",
              }}
            >
              <h3 style={{ fontSize: "16px", margin: 0 }}>
                {editingPageId ? "Edit Custom Page" : "Create New Custom Page"}
              </h3>
              {!editingPageId && (
                <button
                  type="button"
                  className="secondary"
                  style={{
                    fontSize: "11px",
                    padding: "5px 10px",
                    borderRadius: "6px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                  }}
                  onClick={handleLoadPricingPageTemplate}
                >
                  <FileCode2 size={13} /> Load Pricing Page Template
                </button>
              )}
            </div>
            <form
              className="panel"
              onSubmit={handleSavePage}
              style={{ padding: "20px" }}
            >
              {pageError && (
                <div
                  style={{
                    padding: "8px 12px",
                    background: "rgba(239,68,68,0.15)",
                    border: "1px solid rgba(239,68,68,0.3)",
                    borderRadius: "6px",
                    color: "#ef4444",
                    fontSize: "12px",
                    marginBottom: "12px",
                  }}
                >
                  {pageError}
                </div>
              )}

              <div style={{ marginBottom: "14px" }}>
                <label
                  style={{
                    display: "block",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "var(--muted)",
                    marginBottom: "4px",
                  }}
                >
                  URL Route Slug (e.g. "developer-guide", "terms")
                </label>
                <div style={{ display: "flex", alignItems: "center" }}>
                  <span
                    style={{
                      padding: "8px 10px",
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                      borderRight: "none",
                      borderRadius: "6px 0 0 6px",
                      color: "var(--muted)",
                      fontSize: "12px",
                    }}
                  >
                    #
                  </span>
                  <input
                    aria-label="Slug"
                    type="text"
                    required
                    placeholder="my-new-page"
                    value={pageForm.slug}
                    onChange={(e) =>
                      setPageForm({ ...pageForm, slug: e.target.value })
                    }
                    style={{
                      flex: 1,
                      padding: "8px 10px",
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                      borderRadius: "0 6px 6px 0",
                      color: "var(--text)",
                      fontSize: "12px",
                    }}
                  />
                </div>
              </div>

              <div style={{ marginBottom: "14px" }}>
                <label
                  style={{
                    display: "block",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "var(--muted)",
                    marginBottom: "4px",
                  }}
                >
                  Page Title
                </label>
                <input
                  aria-label="Page Title"
                  type="text"
                  required
                  placeholder="Platform Documentation"
                  value={pageForm.title}
                  onChange={(e) =>
                    setPageForm({ ...pageForm, title: e.target.value })
                  }
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "6px",
                    color: "var(--text)",
                    fontSize: "12px",
                  }}
                />
              </div>

              <div style={{ marginBottom: "14px" }}>
                <label
                  style={{
                    display: "block",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "var(--muted)",
                    marginBottom: "4px",
                  }}
                >
                  Navigation Label (Sidebar)
                </label>
                <input
                  aria-label="Navigation Label (Sidebar)"
                  type="text"
                  placeholder="Docs"
                  value={pageForm.navTitle}
                  onChange={(e) =>
                    setPageForm({ ...pageForm, navTitle: e.target.value })
                  }
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "6px",
                    color: "var(--text)",
                    fontSize: "12px",
                  }}
                />
              </div>

              <div style={{ marginBottom: "14px" }}>
                <label
                  style={{
                    display: "block",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "var(--muted)",
                    marginBottom: "4px",
                  }}
                >
                  Page Content (Markdown / Text)
                </label>
                <textarea
                  aria-label="Page Content (Markdown / Text)"
                  required
                  rows={6}
                  placeholder="# Welcome to our platform documentation..."
                  value={pageForm.content}
                  onChange={(e) =>
                    setPageForm({ ...pageForm, content: e.target.value })
                  }
                  style={{
                    width: "100%",
                    padding: "8px 10px",
                    background: "var(--surface)",
                    border: "1px solid var(--border)",
                    borderRadius: "6px",
                    color: "var(--text)",
                    fontSize: "12px",
                    fontFamily: "monospace",
                  }}
                />
              </div>

              <div
                style={{ display: "flex", gap: "16px", marginBottom: "18px" }}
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
                    checked={pageForm.showInNav}
                    onChange={(e) =>
                      setPageForm({ ...pageForm, showInNav: e.target.checked })
                    }
                  />
                  Show in Sidebar Navigation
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
                  <select
                    aria-label="Status"
                    value={pageForm.status}
                    onChange={(e) =>
                      setPageForm({
                        ...pageForm,
                        status: e.target.value as "published" | "draft",
                      })
                    }
                    style={{
                      background: "var(--surface)",
                      border: "1px solid var(--border)",
                      color: "var(--text)",
                      fontSize: "11px",
                      padding: "3px 6px",
                      borderRadius: "4px",
                    }}
                  >
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </select>
                </label>
              </div>

              <div style={{ display: "flex", gap: "8px" }}>
                <button
                  type="submit"
                  className="primary"
                  style={{ flex: 1, justifyContent: "center" }}
                >
                  {editingPageId ? "Update Page" : "Create Page"}
                </button>
                {editingPageId && (
                  <button
                    type="button"
                    className="secondary text-button"
                    onClick={() => {
                      setEditingPageId(null)
                      setPageForm({
                        slug: "",
                        title: "",
                        navTitle: "",
                        description: "",
                        content: "",
                        showInNav: true,
                        status: "published",
                      })
                    }}
                    style={{
                      border: "1px solid var(--border)",
                      padding: "8px 12px",
                      borderRadius: "6px",
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {activeTab === "transactions" && <AdminTransactions />}

      {/* TAB 4: PAYMENT & API INTEGRATIONS */}
      {activeTab === "integrations" && (
        <div className="page-enter">
          {/* Quick-switch Banner to PDF & Cloud APIs */}
          <div
            style={{
              padding: "14px 18px",
              background:
                "linear-gradient(90deg, rgba(0,201,183,0.12) 0%, rgba(59,130,246,0.12) 100%)",
              border: "1px solid rgba(0,201,183,0.35)",
              borderRadius: "10px",
              marginBottom: "20px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <Cpu size={22} color="#00C9B7" />
              <div>
                <strong style={{ fontSize: "14px", display: "block" }}>
                  Looking for PDF Cloud APIs & Priority Failover?
                </strong>
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                  Configure Adobe Acrobat, iLovePDF, OCR.space, and local engine
                  priority rankings, quotas, and automatic failover.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("apis")}
              style={{
                fontSize: "12px",
                padding: "8px 14px",
                borderRadius: "6px",
                background: "#00C9B7",
                color: "#fff",
                border: "none",
                cursor: "pointer",
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <Cpu size={14} /> Open PDF API Priorities & Failover →
            </button>
          </div>

          {/* Header Overview Banner */}
          <div
            style={{
              padding: "20px 24px",
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: "12px",
              marginBottom: "24px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "16px",
            }}
          >
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "16px",
                  fontWeight: 600,
                  marginBottom: "4px",
                }}
              >
                <CreditCard size={20} color="#00C9B7" />
                <span>Payment Gateways & API Integration</span>
              </div>
              <p
                style={{
                  fontSize: "13px",
                  color: "var(--muted)",
                  margin: 0,
                  maxWidth: "580px",
                }}
              >
                Integrate Paystack, Stripe, Flutterwave, or custom payment
                gateways. Paystack charges are settled automatically even if the
                buyer closes the tab, because the signed charge notification
                arrives independently of the browser.
              </p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <span
                className="primary-gateway-indicator"
                style={{
                  fontSize: "12px",
                  padding: "6px 12px",
                  borderRadius: "20px",
                  background: "rgba(16,185,129,0.15)",
                  color: "#10b981",
                  fontWeight: 600,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <CheckCircle2 size={14} />
                Primary:{" "}
                {gateways.find((g) => g.id === activeGatewayId)?.name ||
                  "Paystack"}
              </span>
            </div>
          </div>

          {/* Gateway Cards Grid */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "repeat(auto-fill, minmax(min(100%, 380px), 1fr))",
              gap: "20px",
            }}
          >
            {gateways.map((gw) => {
              const isPrimary = activeGatewayId === gw.id
              const isTesting = testingGatewayId === gw.id
              const replacingSecret = !!replacingGatewaySecret[gw.id]
              const replacingWebhook = !!replacingGatewaySecret[`${gw.id}:webhook`]
              const storedSecretMask = gw.secretKey.includes("•")
                ? gw.secretKey
                : ""
              const storedWebhookMask = (gw.webhookSecret || "").includes("•")
                ? gw.webhookSecret || ""
                : ""

              return (
                <div
                  key={gw.id}
                  style={{
                    background: "var(--surface)",
                    border: isPrimary
                      ? "2px solid #00C9B7"
                      : "1px solid var(--border)",
                    borderRadius: "12px",
                    padding: "24px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    position: "relative",
                  }}
                >
                  <div>
                    {/* Top Row: Provider Title & Status */}
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "flex-start",
                        marginBottom: "12px",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "10px",
                        }}
                      >
                        <div
                          style={{
                            width: "38px",
                            height: "38px",
                            borderRadius: "8px",
                            background:
                              gw.id === "paystack"
                                ? "rgba(14,165,233,0.15)"
                                : gw.id === "stripe"
                                  ? "rgba(99,102,241,0.15)"
                                  : gw.id === "flutterwave"
                                    ? "rgba(245,158,11,0.15)"
                                    : "rgba(0,201,183,0.15)",
                            color:
                              gw.id === "paystack"
                                ? "#0ea5e9"
                                : gw.id === "stripe"
                                  ? "#00C9B7"
                                  : gw.id === "flutterwave"
                                    ? "#f59e0b"
                                    : "#00C9B7",
                            display: "grid",
                            placeItems: "center",
                          }}
                        >
                          <CreditCard size={20} />
                        </div>
                        <div>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                            }}
                          >
                            <h3
                              style={{
                                fontSize: "16px",
                                margin: 0,
                                fontWeight: 600,
                              }}
                            >
                              {gw.name}
                            </h3>
                            {isPrimary && (
                              <span
                                style={{
                                  fontSize: "10px",
                                  padding: "2px 6px",
                                  borderRadius: "4px",
                                  background: "rgba(0,201,183,0.2)",
                                  color: "#00C9B7",
                                  fontWeight: 700,
                                }}
                              >
                                PRIMARY
                              </span>
                            )}
                          </div>
                          <span
                            style={{
                              fontSize: "12px",
                              color: "var(--muted)",
                            }}
                          >
                            {gw.currency} Settlement
                          </span>
                        </div>
                      </div>

                      {/* Enable / Disable switch */}
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleGatewayMode(gw.id)}
                          style={{
                            fontSize: "11px",
                            padding: "3px 8px",
                            borderRadius: "12px",
                            border: "1px solid var(--border)",
                            background:
                              gw.mode === "live"
                                ? "rgba(16,185,129,0.15)"
                                : "rgba(245,158,11,0.15)",
                            color: gw.mode === "live" ? "#10b981" : "#f59e0b",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                          title="Click to toggle Test/Live mode"
                        >
                          {gw.mode.toUpperCase()}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleGatewayEnabled(gw.id)}
                          style={{
                            fontSize: "11px",
                            padding: "4px 10px",
                            borderRadius: "6px",
                            border: "none",
                            background: gw.enabled
                              ? "#10b981"
                              : "rgba(239,68,68,0.15)",
                            color: gw.enabled ? "#ffffff" : "#ef4444",
                            fontWeight: 600,
                            cursor: "pointer",
                          }}
                        >
                          {gw.enabled ? "ACTIVE" : "OFF"}
                        </button>
                      </div>
                    </div>

                    <p
                      style={{
                        fontSize: "12px",
                        color: "var(--muted)",
                        marginBottom: "16px",
                        lineHeight: "1.4",
                      }}
                    >
                      {gw.description}
                    </p>

                    {/* Inputs */}
                    <div
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                        marginBottom: "16px",
                      }}
                    >
                      {gw.id === "custom" && (
                        <div>
                          <label
                            style={{
                              fontSize: "11px",
                              fontWeight: 600,
                              color: "var(--muted)",
                              display: "block",
                              marginBottom: "4px",
                            }}
                          >
                            Webhook / API Endpoint URL
                          </label>
                          <input
                            aria-label="Endpoint Url"
                            type="text"
                            value={gw.endpointUrl || ""}
                            onChange={(e) =>
                              handleUpdateGatewayField(
                                gw.id,
                                "endpointUrl",
                                e.target.value,
                              )
                            }
                            onBlur={() => handleCommitGatewayField(gw.id)}
                            placeholder="https://api.yourdomain.com/v1/payments"
                            style={{
                              width: "100%",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--border)",
                              fontSize: "12px",
                              fontFamily: "monospace",
                              background: "var(--bg)",
                              color: "var(--text)",
                            }}
                          />
                        </div>
                      )}

                      <div>
                        <label
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            color: "var(--muted)",
                            display: "block",
                            marginBottom: "4px",
                          }}
                        >
                          {gw.id === "stripe"
                            ? "Publishable Key"
                            : gw.id === "flutterwave"
                              ? "Public Key (FLWPUBK)"
                              : "Public Key / API Key"}
                        </label>
                        <input
                          aria-label="Public Key"
                          type="text"
                          value={gw.publicKey}
                          onChange={(e) =>
                            handleUpdateGatewayField(
                              gw.id,
                              "publicKey",
                              e.target.value,
                            )
                          }
                          onBlur={() => handleCommitGatewayField(gw.id)}
                          placeholder={
                            gw.id === "paystack"
                              ? "pk_test_... or pk_live_..."
                              : "pk_..."
                          }
                          style={{
                            width: "100%",
                            padding: "8px 10px",
                            borderRadius: "6px",
                            border: "1px solid var(--border)",
                            fontSize: "12px",
                            fontFamily: "monospace",
                            background: "var(--bg)",
                            color: "var(--text)",
                          }}
                        />
                      </div>

                      <div>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginBottom: "4px",
                          }}
                        >
                          <label
                            style={{
                              fontSize: "11px",
                              fontWeight: 600,
                              color: "var(--muted)",
                            }}
                          >
                            Secret Key / Private Token
                          </label>
                          {(gw.hasSecretKey || replacingSecret) && (
                            <button
                              type="button"
                              onClick={() =>
                                replacingSecret
                                  ? cancelGatewaySecretDraft(gw.id, "secretKey")
                                  : startGatewaySecretDraft(gw.id, "secretKey")
                              }
                              style={{
                                fontSize: "11px",
                                background: "transparent",
                                border: "none",
                                color: "var(--muted)",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                              }}
                            >
                              {replacingSecret ? "Cancel" : "Replace key"}
                            </button>
                          )}
                        </div>
                        {gw.hasSecretKey && !replacingSecret ? (
                          <div
                            style={{
                              width: "100%",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--border)",
                              background: "var(--bg)",
                              fontSize: "12px",
                              fontFamily: "monospace",
                              color: "var(--muted)",
                            }}
                          >
                            {storedSecretMask || "••••••••"}
                          </div>
                        ) : (
                          <input
                            aria-label="Secret Key"
                            type={
                              revealGatewayDraft[`${gw.id}:secretKey`]
                                ? "text"
                                : "password"
                            }
                            autoComplete="off"
                            spellCheck={false}
                            data-1p-ignore="true"
                            data-lpignore="true"
                            value={
                              replacingSecret
                                ? gatewaySecretDrafts[`${gw.id}:secretKey`] ?? ""
                                : gw.secretKey
                            }
                            onChange={(e) => {
                              if (replacingSecret) {
                                const key = `${gw.id}:secretKey`
                                setGatewaySecretDrafts((prev) => ({
                                  ...prev,
                                  [key]: e.target.value,
                                }))
                              } else {
                                handleUpdateGatewayField(
                                  gw.id,
                                  "secretKey",
                                  e.target.value,
                                )
                              }
                            }}
                            onBlur={() => {
                              // A replacement is committed only by its Save button:
                              // blurring to reach Cancel must not save the draft.
                              if (!replacingSecret) handleCommitGatewayField(gw.id)
                            }}
                            placeholder={
                              gw.id === "paystack"
                                ? "sk_test_... or sk_live_..."
                                : "sk_..."
                            }
                            style={{
                              width: "100%",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--border)",
                              fontSize: "12px",
                              fontFamily: "monospace",
                              background: "var(--bg)",
                              color: "var(--text)",
                            }}
                          />
                        )}
                        {(replacingSecret ||
                          (!gw.hasSecretKey && !!gw.secretKey)) && (
                          <div
                            style={{
                              marginTop: "6px",
                              display: "flex",
                              alignItems: "center",
                              gap: "8px",
                              flexWrap: "wrap",
                            }}
                          >
                            {replacingSecret && (
                              <button
                                type="button"
                                className="primary"
                                disabled={!gatewaySecretDrafts[`${gw.id}:secretKey`]?.trim()}
                                onClick={() => commitGatewaySecretDraft(gw.id, "secretKey")}
                                style={{
                                  fontSize: "11px",
                                  padding: "5px 12px",
                                  borderRadius: "4px",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  opacity: gatewaySecretDrafts[`${gw.id}:secretKey`]?.trim()
                                    ? 1
                                    : 0.5,
                                  cursor: gatewaySecretDrafts[`${gw.id}:secretKey`]?.trim()
                                    ? "pointer"
                                    : "not-allowed",
                                }}
                              >
                                <Save size={11} /> Save key
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const key = `${gw.id}:secretKey`
                                setRevealGatewayDraft((prev) => ({
                                  ...prev,
                                  [key]: !prev[key],
                                }))
                              }}
                              style={{
                                fontSize: "11px",
                                background: "transparent",
                                border: "none",
                                color: "var(--muted)",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                              }}
                            >
                              {revealGatewayDraft[`${gw.id}:secretKey`] ? (
                                <EyeOff size={12} />
                              ) : (
                                <Eye size={12} />
                              )}
                              {revealGatewayDraft[`${gw.id}:secretKey`]
                                ? "Hide what I typed"
                                : "Show what I typed"}
                            </button>
                          </div>
                        )}
                      </div>

                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "1fr 1fr",
                          gap: "10px",
                        }}
                      >
                        <div>
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "center",
                              marginBottom: "4px",
                            }}
                          >
                            <label
                              style={{
                                fontSize: "11px",
                                fontWeight: 600,
                                color: "var(--muted)",
                              }}
                            >
                              Webhook Secret
                            </label>
                            {(gw.hasWebhookSecret || replacingWebhook) && (
                              <button
                                type="button"
                                onClick={() =>
                                  replacingWebhook
                                    ? cancelGatewaySecretDraft(gw.id, "webhookSecret")
                                    : startGatewaySecretDraft(gw.id, "webhookSecret")
                                }
                                style={{
                                  fontSize: "11px",
                                  background: "transparent",
                                  border: "none",
                                  color: "var(--muted)",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                }}
                              >
                                {replacingWebhook ? "Cancel" : "Replace secret"}
                              </button>
                            )}
                          </div>
                          {gw.hasWebhookSecret && !replacingWebhook ? (
                            <div
                              style={{
                                width: "100%",
                                padding: "8px 10px",
                                borderRadius: "6px",
                                border: "1px solid var(--border)",
                                background: "var(--bg)",
                                fontSize: "12px",
                                fontFamily: "monospace",
                                color: "var(--muted)",
                              }}
                            >
                              {storedWebhookMask || "••••••••"}
                            </div>
                          ) : (
                            <input
                              aria-label="Webhook Secret"
                              type={
                                revealGatewayDraft[`${gw.id}:webhookSecret`]
                                  ? "text"
                                  : "password"
                              }
                              autoComplete="off"
                              spellCheck={false}
                              data-1p-ignore="true"
                              data-lpignore="true"
                              value={
                                replacingWebhook
                                  ? gatewaySecretDrafts[
                                      `${gw.id}:webhookSecret`
                                    ] ?? ""
                                  : gw.webhookSecret || ""
                              }
                              onChange={(e) => {
                                if (replacingWebhook) {
                                  const key = `${gw.id}:webhookSecret`
                                  setGatewaySecretDrafts((prev) => ({
                                    ...prev,
                                    [key]: e.target.value,
                                  }))
                                } else {
                                  handleUpdateGatewayField(
                                    gw.id,
                                    "webhookSecret",
                                    e.target.value,
                                  )
                                }
                              }}
                              onBlur={() => {
                                if (!replacingWebhook)
                                  handleCommitGatewayField(gw.id)
                              }}
                              placeholder="whsec_..."
                              style={{
                                width: "100%",
                                padding: "8px 10px",
                                borderRadius: "6px",
                                border: "1px solid var(--border)",
                                fontSize: "12px",
                                fontFamily: "monospace",
                                background: "var(--bg)",
                                color: "var(--text)",
                              }}
                            />
                          )}
                          {(replacingWebhook ||
                            (!gw.hasWebhookSecret && !!gw.webhookSecret)) && (
                            <div
                              style={{
                                marginTop: "6px",
                                display: "flex",
                                alignItems: "center",
                                gap: "8px",
                                flexWrap: "wrap",
                              }}
                            >
                              {replacingWebhook && (
                                <button
                                  type="button"
                                  className="primary"
                                  disabled={
                                    !gatewaySecretDrafts[
                                      `${gw.id}:webhookSecret`
                                    ]?.trim()
                                  }
                                  onClick={() =>
                                    commitGatewaySecretDraft(
                                      gw.id,
                                      "webhookSecret",
                                    )
                                  }
                                  style={{
                                    fontSize: "11px",
                                    padding: "5px 12px",
                                    borderRadius: "4px",
                                    display: "inline-flex",
                                    alignItems: "center",
                                    gap: "4px",
                                    opacity: gatewaySecretDrafts[
                                      `${gw.id}:webhookSecret`
                                    ]?.trim()
                                      ? 1
                                      : 0.5,
                                    cursor: gatewaySecretDrafts[
                                      `${gw.id}:webhookSecret`
                                    ]?.trim()
                                      ? "pointer"
                                      : "not-allowed",
                                  }}
                                >
                                  <Save size={11} /> Save secret
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const key = `${gw.id}:webhookSecret`
                                  setRevealGatewayDraft((prev) => ({
                                    ...prev,
                                    [key]: !prev[key],
                                  }))
                                }}
                                style={{
                                  fontSize: "11px",
                                  background: "transparent",
                                  border: "none",
                                  color: "var(--muted)",
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                }}
                              >
                                {revealGatewayDraft[`${gw.id}:webhookSecret`] ? (
                                  <EyeOff size={12} />
                                ) : (
                                  <Eye size={12} />
                                )}
                                {revealGatewayDraft[`${gw.id}:webhookSecret`]
                                  ? "Hide what I typed"
                                  : "Show what I typed"}
                              </button>
                            </div>
                          )}
                        </div>
                        <div>
                          <label
                            style={{
                              fontSize: "11px",
                              fontWeight: 600,
                              color: "var(--muted)",
                              display: "block",
                              marginBottom: "4px",
                            }}
                          >
                            Settlement Currency
                          </label>
                          <select
                            aria-label="Currency"
                            value={gw.currency}
                            onChange={(e) =>
                              handleUpdateGatewayField(
                                gw.id,
                                "currency",
                                e.target.value,
                              )
                            }
                            style={{
                              width: "100%",
                              padding: "8px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--border)",
                              fontSize: "12px",
                              background: "var(--bg)",
                              color: "var(--text)",
                            }}
                          >
                            <option value="GHS">GHS (Ghana Cedis ₵)</option>
                            <option value="NGN">NGN (Nigerian Naira ₦)</option>
                            <option value="USD">USD (US Dollars $)</option>
                            <option value="EUR">EUR (Euros €)</option>
                            <option value="GBP">GBP (British Pounds £)</option>
                            <option value="KES">KES (Kenyan Shillings)</option>
                            <option value="ZAR">
                              ZAR (South African Rand)
                            </option>
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* Test Status Banner */}
                    {gw.testStatus && gw.testStatus !== "untested" && (
                      <div
                        style={{
                          padding: "8px 12px",
                          borderRadius: "6px",
                          fontSize: "11px",
                          marginBottom: "16px",
                          display: "flex",
                          alignItems: "center",
                          gap: "8px",
                          background:
                            gw.testStatus === "success"
                              ? "rgba(16,185,129,0.12)"
                              : "rgba(239,68,68,0.12)",
                          color:
                            gw.testStatus === "success" ? "#10b981" : "#ef4444",
                          border: `1px solid ${
                            gw.testStatus === "success"
                              ? "rgba(16,185,129,0.25)"
                              : "rgba(239,68,68,0.25)"
                          }`,
                        }}
                      >
                        {gw.testStatus === "success" ? (
                          <CheckCircle size={14} />
                        ) : (
                          <AlertCircle size={14} />
                        )}
                        <span>
                          {gw.testMessage ||
                            (gw.testStatus === "success"
                              ? "Valid credentials."
                              : "Connection failed.")}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Bottom Action Bar */}
                  <div
                    style={{
                      borderTop: "1px solid var(--border)",
                      paddingTop: "14px",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    {!isPrimary ? (
                      <button
                        type="button"
                        onClick={() => handleSetPrimaryGateway(gw.id)}
                        disabled={!gw.enabled}
                        style={{
                          fontSize: "11px",
                          padding: "6px 12px",
                          borderRadius: "6px",
                          background: "transparent",
                          border: "1px solid var(--border)",
                          color: gw.enabled ? "var(--text)" : "var(--muted)",
                          cursor: gw.enabled ? "pointer" : "not-allowed",
                        }}
                      >
                        Make Primary
                      </button>
                    ) : (
                      <span
                        style={{
                          fontSize: "11px",
                          color: "#00C9B7",
                          fontWeight: 600,
                        }}
                      >
                        Primary Gateway
                      </span>
                    )}

                    <div style={{ display: "flex", gap: "8px" }}>
                      <button
                        type="button"
                        onClick={() => handleTestGateway(gw.id)}
                        disabled={isTesting}
                        style={{
                          fontSize: "11px",
                          padding: "6px 12px",
                          borderRadius: "6px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          color: "var(--text)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                          cursor: "pointer",
                        }}
                      >
                        <RefreshCw
                          size={12}
                          className={isTesting ? "spin" : ""}
                        />
                        {isTesting ? "Testing..." : "Test API"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          saveGateway(gw)
                          setJustSavedGatewayId(gw.id)
                          showToast(
                            `${gw.name} configuration saved successfully.`,
                          )
                          setTimeout(() => setJustSavedGatewayId(null), 2500)
                        }}
                        className="primary"
                        style={{
                          fontSize: "11px",
                          padding: "6px 14px",
                          borderRadius: "6px",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "6px",
                          background:
                            justSavedGatewayId === gw.id
                              ? "#10b981"
                              : undefined,
                          borderColor:
                            justSavedGatewayId === gw.id
                              ? "#10b981"
                              : undefined,
                          transition: "all 0.2s ease",
                        }}
                      >
                        <Check size={12} />{" "}
                        {justSavedGatewayId === gw.id ? "Saved! ✓" : "Save"}
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB: PDF & CLOUD APIS & FAILOVER PRIORITY POOL
          ========================================================================= */}
      {activeTab === "apis" && (
        <div
          className="page-enter"
          style={{ display: "flex", flexDirection: "column", gap: "24px" }}
        >
          {/* Quick-switch Banner to Payment Gateways */}
          <div
            style={{
              padding: "14px 18px",
              background:
                "linear-gradient(90deg, rgba(0,201,183,0.12) 0%, rgba(59,130,246,0.12) 100%)",
              border: "1px solid rgba(0,201,183,0.35)",
              borderRadius: "10px",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <CreditCard size={22} color="#00C9B7" />
              <div>
                <strong style={{ fontSize: "14px", display: "block" }}>
                  Looking for Payment Gateways (Paystack, Stripe)?
                </strong>
                <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                  Configure Paystack, Stripe, and customer checkout credentials.
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("integrations")}
              style={{
                fontSize: "12px",
                padding: "8px 14px",
                borderRadius: "6px",
                background: "#00C9B7",
                color: "#fff",
                border: "none",
                cursor: "pointer",
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <CreditCard size={14} /> Open Payment Gateways (Paystack) →
            </button>
          </div>

          {/* Header Overview Banner */}
          <div
            style={{
              padding: "20px 24px",
              borderRadius: "12px",
              background:
                "linear-gradient(135deg, rgba(0, 201, 183, 0.12) 0%, rgba(59, 130, 246, 0.08) 100%)",
              border: "1px solid rgba(0, 201, 183, 0.25)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "16px",
            }}
          >
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  fontSize: "17px",
                  fontWeight: 600,
                  marginBottom: "4px",
                }}
              >
                <Cpu size={22} color="#00C9B7" />
                <span>PDF Cloud Engines & Failover Priority Pool</span>
                <span
                  style={{
                    fontSize: "11px",
                    padding: "3px 8px",
                    borderRadius: "12px",
                    background: "rgba(16, 185, 129, 0.15)",
                    color: "#10b981",
                    fontWeight: 600,
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                  }}
                >
                  <Activity size={12} /> Auto-Failover Active
                </span>
              </div>
              <p
                style={{
                  fontSize: "13px",
                  color: "var(--muted)",
                  margin: 0,
                  maxWidth: "680px",
                  lineHeight: 1.5,
                }}
              >
                Configure cloud APIs (Adobe Acrobat, iLovePDF, OCR.space) and
                rank their execution priorities. The system uses Priority #1
                first. When monthly credits finish or rate limits occur, it
                seamlessly transitions down the pipeline to Priority #2 and
                in-browser WebAssembly with zero downtime.
              </p>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "10px",
                flexWrap: "wrap",
              }}
            >
              <a
                href="https://free-apis.github.io/#/browse"
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  fontSize: "12px",
                  padding: "8px 14px",
                  borderRadius: "8px",
                  background: "rgba(255,255,255,0.06)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  textDecoration: "none",
                  fontWeight: 500,
                }}
              >
                <ExternalLink size={13} /> Free APIs Directory
              </a>

              <input
                aria-label="API configuration file to import"
                type="file"
                ref={apiImportFileRef}
                accept=".json,application/json"
                style={{ display: "none" }}
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  try {
                    const text = await file.text()
                    const parsed = JSON.parse(text)
                    const list = Array.isArray(parsed) ? parsed : parsed.apis
                    if (!Array.isArray(list) || list.length === 0) {
                      showToast("Invalid API backup file.")
                      return
                    }
                    setCloudApis(list)
                    const res = await saveCloudApis(list)
                    if (res.syncedToServer) {
                      showToast(
                        `Imported ${list.length} APIs and synced with server database.`,
                      )
                    } else {
                      showToast(
                        `Imported ${list.length} APIs locally to this device.`,
                      )
                    }
                  } catch {
                    showToast("Failed to parse API backup file.")
                  }
                  if (e.target) e.target.value = ""
                }}
              />

              <button
                type="button"
                onClick={() => {
                  try {
                    const dataStr =
                      "data:text/json;charset=utf-8," +
                      encodeURIComponent(JSON.stringify(cloudApis, null, 2))
                    const downloadAnchor = document.createElement("a")
                    downloadAnchor.setAttribute("href", dataStr)
                    downloadAnchor.setAttribute(
                      "download",
                      `masterfilepro-apis-config-${new Date().toISOString().slice(0, 10)}.json`,
                    )
                    document.body.appendChild(downloadAnchor)
                    downloadAnchor.click()
                    downloadAnchor.remove()
                    showToast("API keys exported successfully as JSON.")
                  } catch {
                    showToast("Failed to export API keys.")
                  }
                }}
                style={{
                  fontSize: "12px",
                  padding: "8px 14px",
                  borderRadius: "8px",
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
                title="Download JSON backup of your configured API keys to easily transfer them to another device"
              >
                <Download size={13} /> Export Keys (JSON)
              </button>

              <button
                type="button"
                onClick={() => apiImportFileRef.current?.click()}
                style={{
                  fontSize: "12px",
                  padding: "8px 14px",
                  borderRadius: "8px",
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
                title="Upload or paste API keys JSON backup on this device"
              >
                <Upload size={13} /> Import Keys
              </button>

              <button
                type="button"
                onClick={async () => {
                  const updated = cloudApis.map((a) => ({
                    ...a,
                    usedThisMonth: 0,
                    status: "active" as const,
                    lastError: undefined,
                  }))
                  setCloudApis(updated)
                  await saveCloudApis(updated)
                  showToast("All API credit counters reset to 0.")
                }}
                style={{
                  fontSize: "12px",
                  padding: "8px 14px",
                  borderRadius: "8px",
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
              >
                <RefreshCw size={13} /> Reset All Credits
              </button>

              <button
                type="button"
                onClick={() => {
                  setAddAccountTarget(null)
                  setIsAddingCustomApi(!isAddingCustomApi)
                }}
                className="primary"
                style={{
                  fontSize: "12px",
                  padding: "8px 14px",
                  borderRadius: "8px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
              >
                <Plus size={14} /> Add Free / Custom API
              </button>
            </div>
          </div>

          {/* Add Custom API Pop-up Modal */}
          {isAddingCustomApi &&
            createPortal(
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="custom-api-modal-title"
                className="api-modal-overlay"
                onPointerDown={(e) => {
                  apiModalBackdropPressRef.current = e.target === e.currentTarget
                }}
                onClick={(e) => {
                  if (
                    e.target === e.currentTarget &&
                    apiModalBackdropPressRef.current
                  ) {
                    setIsAddingCustomApi(false)
                    setAddAccountTarget(null)
                  }
                  apiModalBackdropPressRef.current = false
                }}
              >
              <div className="api-modal-card">
                <div className="api-modal-head">
                  <div className="api-modal-title">
                    <span className="api-modal-icon" aria-hidden="true">
                      <Plus size={17} />
                    </span>
                    <div>
                      <h3 id="custom-api-modal-title">
                        {addAccountTarget
                          ? `Add another account to ${addAccountTarget.name}`
                          : "Connect a free API"}
                      </h3>
                      <span className="api-modal-sub">
                        {addAccountTarget
                          ? "Paste another key for this provider. It joins the same quota pool and failover order."
                          : "Start from an existing provider template or wire up your own endpoint."}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="api-modal-close"
                    onClick={() => {
                      setIsAddingCustomApi(false)
                      setAddAccountTarget(null)
                    }}
                    aria-label="Close"
                  >
                    <XCircle size={16} aria-hidden="true" />
                  </button>
                </div>

                <form
                  autoComplete="off"
                  onKeyDown={(e) => {
                    // Enter inside a field must not submit (and close) the dialog;
                    // the password manager's autofill otherwise closes it mid-edit.
                    if (
                      e.key === "Enter" &&
                      (e.target as HTMLElement).tagName === "INPUT"
                    ) {
                      e.preventDefault()
                    }
                  }}
                  onSubmit={async (e) => {
                    e.preventDefault()
                    if (!addAccountTarget && !newApiName.trim()) {
                      showToast("Please enter an API provider name.")
                      return
                    }
                    const target = addAccountTarget
                    // Selecting a real provider template keeps that provider so
                    // the new row joins its quota rotation instead of becoming a
                    // custom row that no tool reads.
                    const resolvedProvider =
                      target?.provider ??
                      selectedApiTemplate?.provider ??
                      "custom"
                    const normalizeEndpoint = (value?: string) =>
                      (value || "").trim().toLowerCase().replace(/\/+$/, "")
                    const sharedAccounts = target
                      ? cloudApis.filter((a) =>
                          target.provider !== "custom"
                            ? a.provider === target.provider
                            : normalizeEndpoint(a.endpoint) ===
                              normalizeEndpoint(target.endpoint),
                        ).length
                      : cloudApis.filter((a) => a.provider === resolvedProvider)
                          .length
                    const resolvedName = target
                      ? `${target.name} · ${sharedAccounts + 1}`
                      : resolvedProvider !== "custom" && sharedAccounts > 0
                        ? `${newApiName.trim()} · ${sharedAccounts + 1}`
                        : newApiName.trim()
                    const resolvedCategory = (target?.category ??
                      newApiCategory) as CloudApiConfig["category"]
                    const resolvedEndpoint = target
                      ? target.endpoint
                      : newApiEndpoint.trim() || undefined
                    const newId = `${
                      resolvedProvider === "custom"
                        ? "custom"
                        : resolvedProvider
                    }-${Date.now()}`

                    const existingCat = [...cloudApis]
                      .filter((a) => a.category === resolvedCategory)
                      .sort((a, b) => a.priority - b.priority)
                    // A paid provider is only useful when it runs before the local
                    // engine, which has no quota and would otherwise absorb every
                    // job; the local row keeps its place right after it.
                    const localRow = existingCat.find(
                      (a) => a.provider === "local",
                    )
                    const newPriority = localRow
                      ? localRow.priority
                      : existingCat.length + 1
                    const shifted = cloudApis.map((a) =>
                      a.category === resolvedCategory &&
                      a.priority >= newPriority
                        ? { ...a, priority: a.priority + 1 }
                        : a,
                    )

                    const newApi: CloudApiConfig = {
                      id: newId,
                      name: resolvedName,
                      provider: resolvedProvider as CloudApiConfig["provider"],
                      category: resolvedCategory,
                      priority: newPriority,
                      enabled: true,
                      description:
                        "User-configured cloud API connected to Masterfilepro priority pool.",
                      endpoint: resolvedEndpoint,
                      apiKey: newApiKey.trim() || undefined,
                      clientSecret: newApiSecret.trim() || undefined,
                      monthlyQuota: Number(newApiQuota) || target?.quota || 1000,
                      usedThisMonth: 0,
                      status: "active",
                      isFreeTier: true,
                    }

                    const updated = [...shifted, newApi]
                    setCloudApis(updated)
                    await saveCloudApis(updated)
                    setIsAddingCustomApi(false)
                    setAddAccountTarget(null)
                    setNewApiName("")
                    setNewApiEndpoint("")
                    setNewApiKey("")
                    setNewApiSecret("")
                    if (target) {
                      showToast(
                        `${newApi.name} added — ${sharedAccounts + 1} accounts now share ${target.name}'s quota pool.`,
                      )
                    } else if (resolvedProvider !== "custom") {
                      showToast(
                        `Connected "${newApi.name}" at Priority #${newPriority}. It joins the ${resolvedProvider} quota pool, so calls fail over between accounts.`,
                      )
                    } else {
                      showToast(
                        isDispatchableEndpoint(newApi.endpoint)
                          ? `Connected "${newApi.name}" at Priority #${newPriority} — PDF compression can dispatch to it now. Move it up the rail to use it before Adobe or iLovePDF.`
                          : `Connected "${newApi.name}" at Priority #${newPriority}. No request adapter for this endpoint yet, so tools keep using the built-in engines.`,
                      )
                    }
                  }}
                  className="api-modal-body"
                >
                  <div className="api-modal-section">
                    <div className="api-modal-section-head">
                      <span>Start from an existing API</span>
                      <span className="api-modal-count">
                        Tap to auto-fill the form
                      </span>
                    </div>
                    <div className="api-template-grid">
                      {apiTemplateOptions.map((template) => {
                        const selected = newApiName === template.name
                        return (
                          <button
                            key={template.name}
                            type="button"
                            className={`api-template${
                              selected ? " is-selected" : ""
                            }`}
                            onClick={() => {
                              setAddAccountTarget(null)
                              setNewApiName(template.name)
                              setNewApiCategory(template.category as any)
                              setNewApiQuota(template.quota)
                              setNewApiEndpoint(template.endpoint)
                            }}
                          >
                            <span className="api-template-row">
                              <span className="api-template-name">
                                {template.name}
                              </span>
                              {selected && (
                                <Check size={12} aria-hidden="true" />
                              )}
                            </span>
                            <span className="api-template-meta">
                              {API_CATEGORY_LABELS[template.category] ||
                                "Custom"}{" "}
                              · {template.quota.toLocaleString()} calls/mo
                              {template.provider === "custom"
                                ? isDispatchableEndpoint(template.endpoint)
                                  ? " · live dispatch"
                                  : " · not wired"
                                : null}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                    {selectedApiTemplate?.dashboardUrl && (
                      <a
                        className="api-template-keylink"
                        href={selectedApiTemplate.dashboardUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Get a free {selectedApiTemplate.name} key{" "}
                        <ExternalLink size={11} aria-hidden="true" />
                      </a>
                    )}
                    {selectedApiTemplate &&
                      selectedApiTemplate.provider === "custom" && (
                        <span className="api-template-dispatch">
                          {isDispatchableEndpoint(selectedApiTemplate.endpoint)
                            ? `${selectedApiTemplate.name} has a server-side adapter: once a key is saved, PDF compression can dispatch to it. It enters the rail above the local engine — move it higher to use it before Adobe or iLovePDF.`
                            : `${selectedApiTemplate.name} has no request adapter yet. Saving it keeps the key in the vault, but tools keep using the built-in engines.`}
                        </span>
                      )}
                  </div>

                  <div className="api-modal-section">
                    <div className="api-modal-section-head">
                      <span>API details</span>
                      <span className="api-modal-count">
                        Key is optional for open endpoints
                      </span>
                    </div>
                    <div className="api-field-grid">
                    <div>
                      <label
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          display: "block",
                          marginBottom: "4px",
                        }}
                      >
                        API Provider Name *
                      </label>
                      <input
                        aria-label="API Provider Name"
                        type="text"
                        required
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="e.g. CloudConvert, PDF.co"
                        value={newApiName}
                        onChange={(e) => setNewApiName(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "7px 10px",
                          borderRadius: "6px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          color: "var(--text)",
                          fontSize: "12px",
                        }}
                      />
                    </div>

                    <div>
                      <label
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          display: "block",
                          marginBottom: "4px",
                        }}
                      >
                        Service Category
                      </label>
                      <select
                        aria-label="Service Category"
                        value={newApiCategory}
                        onChange={(e) =>
                          setNewApiCategory(e.target.value as any)
                        }
                        style={{
                          width: "100%",
                          padding: "7px 10px",
                          borderRadius: "6px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          color: "var(--text)",
                          fontSize: "12px",
                        }}
                      >
                        <option value="pdf-compression">
                          PDF Compression & Optimization
                        </option>
                        <option value="ocr-text">
                          OCR & Document Text Extraction
                        </option>
                        <option value="image-tools">
                          Image Optimization & Compression
                        </option>
                        <option value="audio-speech">
                          Audio Transcription & Speech
                        </option>
                        <option value="ai-text">
                          AI Summarization & Translation
                        </option>
                        <option value="finance">
                          Currency & Exchange Rates
                        </option>
                      </select>
                    </div>

                    <div>
                      <label
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          display: "block",
                          marginBottom: "4px",
                        }}
                      >
                        Endpoint URL / Base URL
                      </label>
                      <input
                        aria-label="Endpoint URL / Base URL"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="https://api.service.com/v1"
                        value={newApiEndpoint}
                        onChange={(e) => setNewApiEndpoint(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "7px 10px",
                          borderRadius: "6px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          color: "var(--text)",
                          fontSize: "12px",
                        }}
                      />
                    </div>

                    <div>
                      <label
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          display: "block",
                          marginBottom: "4px",
                        }}
                      >
                        Monthly Free Quota (Calls)
                      </label>
                      <input
                        aria-label="Monthly Free Quota (Calls)"
                        type="number"
                        min="1"
                        value={newApiQuota}
                        onChange={(e) => setNewApiQuota(Number(e.target.value))}
                        style={{
                          width: "100%",
                          padding: "7px 10px",
                          borderRadius: "6px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          color: "var(--text)",
                          fontSize: "12px",
                        }}
                      />
                    </div>

                    <div>
                      <label
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          display: "block",
                          marginBottom: "4px",
                        }}
                      >
                        API Key / Client ID / Public Key
                      </label>
                      <input
                        aria-label="API Key / Client ID / Public Key"
                        type="text"
                        name="mfp-provider-api-key"
                        autoComplete="off"
                        spellCheck={false}
                        autoCapitalize="off"
                        data-1p-ignore="true"
                        data-lpignore="true"
                        placeholder="Paste your free API key here"
                        value={newApiKey}
                        onChange={(e) => setNewApiKey(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "7px 10px",
                          borderRadius: "6px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          color: "var(--text)",
                          fontSize: "12px",
                        }}
                      />
                    </div>

                    <div>
                      <label
                        style={{
                          fontSize: "11px",
                          fontWeight: 600,
                          display: "block",
                          marginBottom: "4px",
                        }}
                      >
                        Secret Key / Client Secret (Optional)
                      </label>
                      <input
                        aria-label="Secret Key / Client Secret (Optional)"
                        type="password"
                        name="mfp-provider-api-secret"
                        autoComplete="new-password"
                        spellCheck={false}
                        autoCapitalize="off"
                        data-1p-ignore="true"
                        data-lpignore="true"
                        placeholder="Optional secret or token"
                        value={newApiSecret}
                        onChange={(e) => setNewApiSecret(e.target.value)}
                        style={{
                          width: "100%",
                          padding: "7px 10px",
                          borderRadius: "6px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          color: "var(--text)",
                          fontSize: "12px",
                        }}
                      />
                    </div>
                  </div>

                  </div>

                  <div className="api-modal-footer">
                    <button
                      type="button"
                      className="api-modal-btn"
                      onClick={() => {
                        setIsAddingCustomApi(false)
                        setAddAccountTarget(null)
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="primary api-modal-btn"
                    >
                      <Check size={14} aria-hidden="true" />{" "}
                      {addAccountTarget ? "Add account" : "Add to priority pool"}
                    </button>
                  </div>
                </form>
              </div>
              </div>,
              document.body,
            )}

          {/* Failover execution rail */}
          <div className="failover-card">
            <div className="failover-head">
              <div className="failover-title">
                <span className="failover-title-icon">
                  <Layers size={15} aria-hidden="true" />
                </span>
                <div>
                  <strong>Failover Execution Order</strong>
                  <span className="failover-hint">
                    Requests try each provider top-down, switching automatically
                    when one runs out.
                  </span>
                </div>
              </div>
              <span className="failover-live">
                <span className="failover-live-dot" aria-hidden="true" />
                Auto-failover active
              </span>
            </div>

            <div
              className="failover-rail"
              role="list"
              aria-label="Failover execution order"
            >
              {cloudApis
                .filter((a) => a.category === "pdf-compression" && a.enabled)
                .sort((a, b) => a.priority - b.priority)
                .map((api, idx, arr) => {
                  const isPrimary = api.priority === 1
                  const isExhausted =
                    api.status === "exhausted" ||
                    (api.monthlyQuota && api.usedThisMonth >= api.monthlyQuota)
                  const isLocal = api.provider === "local"
                  const quota = api.monthlyQuota || 0
                  const used = Math.min(api.usedThisMonth, quota)
                  const remaining = Math.max(0, quota - used)
                  const usedPercent =
                    quota > 0 ? Math.min(100, Math.round((used / quota) * 100)) : 0

                  return (
                    <Fragment key={api.id}>
                      <div
                        role="listitem"
                        className={`api-pipeline-node failover-step ${
                          isPrimary ? "is-primary" : ""
                        }`}
                        style={{ animationDelay: `${idx * 70}ms` }}
                      >
                        <div className="failover-step-top">
                          <select
                            className="api-priority-select failover-priority"
                            value={api.priority}
                            onChange={(e) =>
                              handleSetExactPriority(
                                api.id,
                                Number(e.target.value),
                                "pdf-compression",
                                "enabled",
                              )
                            }
                            aria-label={`Priority position for ${api.name}`}
                            title="Set priority position"
                          >
                            {arr.map((_, i) => (
                              <option key={i + 1} value={i + 1}>
                                Priority #{i + 1}
                              </option>
                            ))}
                          </select>

                          {isPrimary && (
                            <span className="failover-primary-tag">
                              <Zap size={11} aria-hidden="true" /> Primary
                            </span>
                          )}

                          {api.provider === "custom" &&
                            getCustomAdapterId(api) && (
                              <span
                                className="failover-live-tag"
                                title="Files are dispatched to this provider by the server"
                              >
                                Live
                              </span>
                            )}

                          <div className="failover-reorder">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={async () => {
                                const result = await moveApiPriority(
                                  api.id,
                                  "up",
                                  "pdf-compression",
                                  "enabled",
                                )
                                setCloudApis(result.apis)
                                if (!result.syncedToServer) {
                                  showToast(
                                    "Priority moved on this device only; server sync failed.",
                                  )
                                }
                              }}
                              aria-label={`Move ${api.name} earlier`}
                              title="Move earlier (higher priority)"
                            >
                              <ChevronLeft size={13} aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === arr.length - 1}
                              onClick={async () => {
                                const result = await moveApiPriority(
                                  api.id,
                                  "down",
                                  "pdf-compression",
                                  "enabled",
                                )
                                setCloudApis(result.apis)
                                if (!result.syncedToServer) {
                                  showToast(
                                    "Priority moved on this device only; server sync failed.",
                                  )
                                }
                              }}
                              aria-label={`Move ${api.name} later`}
                              title="Move later (lower priority)"
                            >
                              <ChevronRight size={13} aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <div className="failover-step-name">
                          <span>{api.name}</span>
                          {isExhausted && (
                            <span className="failover-exhausted">
                              <AlertCircle size={11} aria-hidden="true" /> Used
                              up
                            </span>
                          )}
                        </div>

                        <div className="failover-step-meta">
                          {isLocal
                            ? "Unlimited · runs in browser"
                            : `${remaining.toLocaleString()} of ${quota.toLocaleString()} calls left`}
                        </div>

                        {!isLocal && quota > 0 && (
                          <div
                            className={`failover-meter ${
                              usedPercent >= 100
                                ? "is-empty"
                                : usedPercent >= 80
                                  ? "is-low"
                                  : ""
                            }`}
                            aria-hidden="true"
                          >
                            <span
                              className="failover-meter-fill"
                              style={{ width: `${Math.max(4, usedPercent)}%` }}
                            />
                          </div>
                        )}
                      </div>

                      {idx < arr.length - 1 && (
                        <span
                          className="failover-connector"
                          aria-hidden="true"
                        />
                      )}
                    </Fragment>
                  )
                })}

              {cloudApis.filter(
                (a) => a.category === "pdf-compression" && a.enabled,
              ).length === 0 && (
                <span className="failover-empty">
                  No providers are enabled in this pool yet.
                </span>
              )}
            </div>
          </div>

          {/* Quick Reference: Verified Free API Accounts & Dashboard URLs Vault */}
          <div
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: "12px",
              padding: "18px 22px",
            }}
          >
            <div className="api-vault-head">
              <div className="api-vault-title">
                <span className="api-vault-title-icon">
                  <Key size={15} aria-hidden="true" />
                </span>
                <div>
                  <strong>API key vault</strong>
                  <span className="api-vault-hint">
                    Grab a free key from any provider's dashboard —{" "}
                    {cloudApis.length} providers linked.
                  </span>
                </div>
              </div>
              <div className="api-vault-search">
                <Search size={14} aria-hidden="true" />
                <input
                  type="search"
                  value={apiVaultQuery}
                  onChange={(e) => setApiVaultQuery(e.target.value)}
                  placeholder="Find a provider…"
                  aria-label="Search API providers"
                />
              </div>
            </div>

            <div className="api-vault-list">
              {cloudApis
                .filter((api) => {
                  const query = apiVaultQuery.trim().toLowerCase()
                  return (
                    !query ||
                    `${api.name} ${api.provider} ${api.category}`
                      .toLowerCase()
                      .includes(query)
                  )
                })
                .map((api, idx) => {
                  const isLocal = api.provider === "local"
                  const hasKey = isLocal || !!api.apiKey
                  const statusClass = isLocal
                    ? "is-local"
                    : hasKey
                      ? "is-active"
                      : "is-missing"
                  const categoryLabel =
                    api.category === "pdf-compression"
                      ? "PDF optimization"
                      : api.category === "pdf-tools"
                        ? "PDF tools"
                        : api.category === "ocr-text"
                          ? "OCR"
                          : api.category === "image-tools"
                            ? "Image compression"
                            : api.category === "audio-speech"
                              ? "Audio transcription"
                              : api.category === "finance"
                                ? "Finance & rates"
                                : "AI & translation"

                  return (
                    <div
                      key={api.id}
                      className="api-vault-row"
                      style={{ animationDelay: `${idx * 40}ms` }}
                    >
                      <span className="api-vault-avatar" aria-hidden="true">
                        {isLocal ? (
                          <Cpu size={14} />
                        ) : (
                          api.name.trim().charAt(0).toUpperCase()
                        )}
                      </span>

                      <div className="api-vault-info">
                        <span className="api-vault-name" title={api.name}>
                          {api.name}
                        </span>
                        <span className="api-vault-meta">
                          <span
                            className={`api-vault-status ${statusClass}`}
                          >
                            <span className="api-vault-dot" />
                            {isLocal
                              ? "No key needed"
                              : hasKey
                                ? "Key active"
                                : "Free key available"}
                          </span>
                          <span className="api-vault-cat">
                            {categoryLabel}
                          </span>
                        </span>
                      </div>

                      {api.dashboardUrl ? (
                        <a
                          href={api.dashboardUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="api-vault-open"
                          aria-label={`Open ${api.name} dashboard`}
                        >
                          Open <ExternalLink size={11} aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="api-vault-internal">Built-in</span>
                      )}
                    </div>
                  )
                })}

              {cloudApis.filter((api) => {
                const query = apiVaultQuery.trim().toLowerCase()
                return (
                  !query ||
                  `${api.name} ${api.provider} ${api.category}`
                    .toLowerCase()
                    .includes(query)
                )
              }).length === 0 && (
                <span className="api-vault-empty">
                  No providers match "{apiVaultQuery.trim()}".
                </span>
              )}
            </div>
          </div>

          {/* Category Filter Pills */}
          <div
            style={{
              display: "flex",
              gap: "8px",
              flexWrap: "wrap",
              borderBottom: "1px solid var(--border)",
              paddingBottom: "12px",
            }}
          >
            {[
              { id: "all", label: `All Free APIs (${cloudApis.length})` },
              {
                id: "pdf-compression",
                label: `PDF Optimization (${cloudApis.filter((a) => a.category === "pdf-compression").length})`,
              },
              {
                id: "ocr-text",
                label: `OCR & Extraction (${cloudApis.filter((a) => a.category === "ocr-text").length})`,
              },
              {
                id: "image-tools",
                label: `Image Compression (${cloudApis.filter((a) => a.category === "image-tools").length})`,
              },
              {
                id: "audio-speech",
                label: `Audio Transcription (${cloudApis.filter((a) => a.category === "audio-speech").length})`,
              },
              {
                id: "ai-text",
                label: `AI & Translation (${cloudApis.filter((a) => a.category === "ai-text").length})`,
              },
              {
                id: "finance",
                label: `Finance & Rates (${cloudApis.filter((a) => a.category === "finance").length})`,
              },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setApiCategoryFilter(cat.id)}
                className={`api-category-pill ${
                  apiCategoryFilter === cat.id ? "is-active" : ""
                }`}
                style={{
                  fontSize: "12px",
                  padding: "6px 14px",
                  borderRadius: "20px",
                  border:
                    apiCategoryFilter === cat.id
                      ? "1px solid #00C9B7"
                      : "1px solid var(--border)",
                  background:
                    apiCategoryFilter === cat.id
                      ? "rgba(0,201,183,0.15)"
                      : "var(--surface)",
                  color:
                    apiCategoryFilter === cat.id ? "#00C9B7" : "var(--muted)",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Section: API List based on Category Filter */}
          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "16px",
              }}
            >
              <div>
                <h3 style={{ fontSize: "16px", fontWeight: 600, margin: 0 }}>
                  {apiCategoryFilter === "all"
                    ? "All Configured Processing APIs & Failover Pool"
                    : apiCategoryFilter === "pdf-compression"
                      ? "PDF Compression & Optimization APIs (Priority Pipeline)"
                      : apiCategoryFilter === "ocr-text"
                        ? "OCR & Document Text Extraction APIs"
                        : apiCategoryFilter === "image-tools"
                          ? "Image Compression & Optimization APIs"
                          : apiCategoryFilter === "audio-speech"
                            ? "Audio Transcription & Speech APIs"
                            : apiCategoryFilter === "finance"
                              ? "Currency & Exchange Rate APIs"
                              : "AI Summarization & Translation APIs"}
                </h3>
                <p
                  style={{
                    fontSize: "12px",
                    color: "var(--muted)",
                    margin: "4px 0 0 0",
                  }}
                >
                  Use <strong>Move Up (▲)</strong> and{" "}
                  <strong>Move Down (▼)</strong> to change which provider
                  processes requests first.
                </p>
              </div>
            </div>

            {/* 2-Column Responsive Card Grid: Equal Stable Columns */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns:
                  "repeat(auto-fit, minmax(min(100%, 420px), 1fr))",
                gap: "16px",
                alignItems: "start",
              }}
            >
              {(() => {
                const filtered = cloudApis
                  .filter(
                    (a) =>
                      apiCategoryFilter === "all" ||
                      a.category === apiCategoryFilter,
                  )
                  .sort((a, b) => a.priority - b.priority)

                // Every saved key for one provider is one card; extra accounts
                // widen the quota pool without adding another card to the page.
                return groupApiAccounts(filtered).map((group) => {
                  const groupCollapsed =
                    collapsedApiGroups[group.key] === true
                  const cloudAccounts = group.accounts.filter(
                    (a) => a.provider !== "local" && a.enabled,
                  )
                  const pooledQuota = cloudAccounts.reduce(
                    (sum, a) => sum + (a.monthlyQuota || 0),
                    0,
                  )
                  const pooledUsed = cloudAccounts.reduce(
                    (sum, a) => sum + (a.usedThisMonth || 0),
                    0,
                  )
                  const pooledRemaining = Math.max(0, pooledQuota - pooledUsed)
                  const canDeleteAccount = (account: CloudApiConfig) =>
                    account.provider === "custom" ||
                    group.accounts.length > 1

                  return (
                    <div
                      key={group.key}
                      style={{
                        background: "var(--surface)",
                        border: "1px solid var(--border)",
                        borderRadius: "12px",
                        padding: "14px 16px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "12px",
                        minWidth: 0,
                        alignSelf: "start",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: "8px",
                          flexWrap: "wrap",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: "8px",
                            flexWrap: "wrap",
                            minWidth: 0,
                          }}
                        >
                          <strong style={{ fontSize: "14px" }}>
                            {group.name}
                          </strong>
                          {group.accounts.length > 1 && (
                            <span
                              style={{
                                fontSize: "10px",
                                fontWeight: 700,
                                padding: "2px 7px",
                                borderRadius: "999px",
                                background: "rgba(0,201,183,0.12)",
                                border: "1px solid rgba(0,201,183,0.3)",
                                color: "#00C9B7",
                              }}
                            >
                              {group.accounts.length} accounts
                            </span>
                          )}
                          {cloudAccounts.length > 0 && (
                            <span
                              style={{ fontSize: "11px", color: "var(--muted)" }}
                            >
                              {pooledQuota > 0
                                ? `${pooledRemaining.toLocaleString()} of ${pooledQuota.toLocaleString()} pooled calls left`
                                : "Unlimited pooled calls"}
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "6px",
                            flexWrap: "wrap",
                          }}
                        >
                          {group.accounts.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setCollapsedApiGroups((prev) => ({
                                  ...prev,
                                  [group.key]: !groupCollapsed,
                                }))
                              }
                              style={{
                                fontSize: "11px",
                                padding: "4px 9px",
                                borderRadius: "6px",
                                background: "var(--bg)",
                                border: "1px solid var(--border)",
                                color: "var(--muted)",
                                cursor: "pointer",
                              }}
                            >
                              {groupCollapsed
                                ? "Show accounts"
                                : "Hide accounts"}
                            </button>
                          )}
                          {group.provider !== "local" && (
                            <button
                              type="button"
                              title={`Add another key for ${group.name}`}
                              onClick={() => {
                                const first = group.accounts[0]
                                setAddAccountTarget({
                                  name: group.name,
                                  provider: group.provider,
                                  category: group.category,
                                  endpoint: first.endpoint,
                                  quota: first.monthlyQuota || 1000,
                                })
                                setNewApiName(group.name)
                                setNewApiCategory(group.category as any)
                                setNewApiQuota(first.monthlyQuota || 1000)
                                setNewApiEndpoint(first.endpoint || "")
                                setNewApiKey("")
                                setNewApiSecret("")
                                setIsAddingCustomApi(true)
                              }}
                              style={{
                                fontSize: "11px",
                                padding: "4px 9px",
                                borderRadius: "6px",
                                background: "rgba(0,201,183,0.12)",
                                border: "1px solid rgba(0,201,183,0.35)",
                                color: "#00C9B7",
                                cursor: "pointer",
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                fontWeight: 600,
                              }}
                            >
                              <Plus size={11} /> Add account
                            </button>
                          )}
                        </div>
                      </div>

                      {!groupCollapsed && (
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: "10px",
                          }}
                        >
                          {group.accounts.map((api) => {
                            const index = filtered.findIndex(
                              (a) => a.id === api.id,
                            )
                            const filteredList = filtered
                  const isFirst = index === 0
                  const isLast = index === filteredList.length - 1
                  // Priority is per category, so the dropdown must offer the
                  // provider's own category slots even in the combined view.
                  const categoryApis = cloudApis
                    .filter((a) => a.category === api.category)
                    .sort((a, b) => a.priority - b.priority)
                  const isTesting = testingApiId === api.id
                  const isSaving = savingApiId === api.id
                  const health = apiHealthResults[api.id]
                  const isEditing = editingApiId === api.id
                  const isExhausted =
                    api.monthlyQuota && api.usedThisMonth >= api.monthlyQuota
                  const quotaPercent = api.monthlyQuota
                    ? Math.min(
                        100,
                        Math.round(
                          (api.usedThisMonth / api.monthlyQuota) * 100,
                        ),
                      )
                    : 0

                  return (
                    <div
                      key={api.id}
                      style={{
                        background: "var(--bg)",
                        border:
                          api.priority === 1
                            ? "1.5px solid #00C9B7"
                            : "1px solid var(--border)",
                        borderRadius: "10px",
                        padding: "12px 14px",
                        display: "flex",
                        flexDirection: "column",
                        gap: "10px",
                        minWidth: 0,
                      }}
                    >
                      {/* Top Bar: Priority Rank + Reorder + Name + Dashboard Link + Enable Switch */}
                      <div>
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "8px",
                            marginBottom: "8px",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: "6px",
                              flexWrap: "wrap",
                            }}
                          >
                            {/* Priority Dropdown & Badge */}
                            <div
                              className={`api-priority-badge ${
                                api.priority === 1 ? "is-primary" : ""
                              }`}
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: "4px",
                                padding: "3px 6px",
                                borderRadius: "6px",
                                background:
                                  api.priority === 1
                                    ? "linear-gradient(135deg, rgba(0,201,183,0.25) 0%, rgba(124,58,237,0.2) 100%)"
                                    : "rgba(255,255,255,0.06)",
                                border:
                                  api.priority === 1
                                    ? "1px solid #00C9B7"
                                    : "1px solid var(--border)",
                              }}
                            >
                              <Zap
                                size={12}
                                className="api-priority-icon"
                                color="#00C9B7"
                              />
                              <select
                                className="api-priority-select"
                                value={api.priority}
                                onChange={(e) =>
                                  handleSetExactPriority(
                                    api.id,
                                    Number(e.target.value),
                                    api.category,
                                  )
                                }
                                title="Set priority order"
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 700,
                                  background: "transparent",
                                  color:
                                    api.priority === 1
                                      ? "#00E5D2"
                                      : "var(--text)",
                                  border: "none",
                                  cursor: "pointer",
                                  outline: "none",
                                  padding: 0,
                                }}
                              >
                                {categoryApis.map((_, i) => (
                                  <option
                                    key={i + 1}
                                    value={i + 1}
                                    style={{
                                      background: "var(--surface)",
                                      color: "var(--text)",
                                    }}
                                  >
                                    #{i + 1}{" "}
                                    {i === 0
                                      ? "• Primary"
                                      : i === 1
                                        ? "• 2nd Failover"
                                        : "• Backup"}
                                  </option>
                                ))}
                              </select>
                            </div>

                            {/* Reorder Up/Down Buttons */}
                            <div style={{ display: "inline-flex", gap: "2px" }}>
                              <button
                                type="button"
                                title="Move priority up"
                                disabled={isFirst}
                                onClick={async () => {
                                  const result = await moveApiPriority(
                                    api.id,
                                    "up",
                                    api.category,
                                  )
                                  setCloudApis(result.apis)
                                  if (!result.syncedToServer) {
                                    showToast(
                                      "Priority moved on this device only; server sync failed.",
                                    )
                                  }
                                }}
                                style={{
                                  padding: "3px 6px",
                                  borderRadius: "4px",
                                  background: "var(--bg)",
                                  border: "1px solid var(--border)",
                                  color: isFirst
                                    ? "var(--muted)"
                                    : "var(--text)",
                                  cursor: isFirst ? "not-allowed" : "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  fontSize: "10px",
                                }}
                              >
                                <ArrowUp size={11} />
                              </button>
                              <button
                                type="button"
                                title="Move priority down"
                                disabled={isLast}
                                onClick={async () => {
                                  const result = await moveApiPriority(
                                    api.id,
                                    "down",
                                    api.category,
                                  )
                                  setCloudApis(result.apis)
                                  if (!result.syncedToServer) {
                                    showToast(
                                      "Priority moved on this device only; server sync failed.",
                                    )
                                  }
                                }}
                                style={{
                                  padding: "3px 6px",
                                  borderRadius: "4px",
                                  background: "var(--bg)",
                                  border: "1px solid var(--border)",
                                  color: isLast
                                    ? "var(--muted)"
                                    : "var(--text)",
                                  cursor: isLast ? "not-allowed" : "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  fontSize: "10px",
                                }}
                              >
                                <ArrowDown size={11} />
                              </button>
                            </div>

                            <strong
                              style={{ fontSize: "14px", marginLeft: "2px" }}
                            >
                              {api.name}
                            </strong>

                            {/* Dashboard Link Badge */}
                            {api.dashboardUrl && (
                              <a
                                href={api.dashboardUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="api-dashboard-badge"
                                style={{
                                  fontSize: "10px",
                                  padding: "2px 6px",
                                  borderRadius: "4px",
                                  background: "rgba(0,201,183,0.12)",
                                  color: "#00C9B7",
                                  border: "1px solid rgba(0,201,183,0.25)",
                                  textDecoration: "none",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "3px",
                                  fontWeight: 600,
                                }}
                              >
                                Dashboard ↗
                              </a>
                            )}
                          </div>

                          {/* Power = enable/disable switch; Trash = delete (custom rows only) */}
                          <div
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "6px",
                              flexShrink: 0,
                            }}
                          >
                            <button
                              type="button"
                              title={
                                api.enabled
                                  ? `Disable ${api.name} (stops receiving traffic)`
                                  : `Enable ${api.name}`
                              }
                              aria-label={
                                api.enabled ? `Disable ${api.name}` : `Enable ${api.name}`
                              }
                              aria-pressed={api.enabled}
                              onClick={async () => {
                                const updated = cloudApis.map((a) =>
                                  a.id === api.id
                                    ? { ...a, enabled: !a.enabled }
                                    : a,
                                )
                                setCloudApis(updated)
                                await saveCloudApis(updated)
                                showToast(
                                  `${api.name} is now ${
                                    !api.enabled ? "Enabled" : "Disabled"
                                  }.`,
                                )
                              }}
                              style={{
                                width: "28px",
                                height: "28px",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                borderRadius: "6px",
                                border: `1px solid ${
                                  api.enabled
                                    ? "rgba(16,185,129,0.45)"
                                    : "var(--border)"
                                }`,
                                background: api.enabled
                                  ? "rgba(16,185,129,0.12)"
                                  : "var(--bg)",
                                color: api.enabled ? "#10b981" : "var(--muted)",
                                cursor: "pointer",
                              }}
                            >
                              <Power size={14} />
                            </button>
                            {canDeleteAccount(api) && (
                              <button
                                type="button"
                                title={`Delete ${api.name}`}
                                aria-label={`Delete ${api.name}`}
                                onClick={async () => {
                                  if (
                                    !window.confirm(
                                      `Delete "${api.name}" permanently?\n\nIts saved key is removed and it disappears from the pool. This cannot be undone.`,
                                    )
                                  ) {
                                    return
                                  }
                                  const result = await deleteCloudApi(api.id)
                                  showToast(
                                    result.ok
                                      ? result.message
                                      : `Delete failed: ${result.message}`,
                                  )
                                }}
                                style={{
                                  width: "28px",
                                  height: "28px",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  borderRadius: "6px",
                                  border: "1px solid rgba(239,68,68,0.35)",
                                  background: "rgba(239,68,68,0.08)",
                                  color: "#ef4444",
                                  cursor: "pointer",
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Description */}
                        <p
                          style={{
                            fontSize: "12px",
                            color: "var(--muted)",
                            margin: 0,
                            lineHeight: 1.4,
                          }}
                        >
                          {api.description}
                        </p>
                      </div>

                      {/* Middle: Quota Progress Bar (for cloud APIs) */}
                      {api.provider !== "local" ? (
                        <div
                          style={{
                            background: "var(--bg)",
                            padding: "8px 12px",
                            borderRadius: "6px",
                            border: "1px solid var(--border)",
                            display: "flex",
                            flexDirection: "column",
                            gap: "6px",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              fontSize: "11px",
                            }}
                          >
                            <span>
                              <strong>Usage:</strong> {api.usedThisMonth} of{" "}
                              {api.monthlyQuota} free calls used
                            </span>
                            <span
                              style={{
                                fontWeight: 600,
                                color: isExhausted ? "#f59e0b" : "#10b981",
                              }}
                            >
                              {isExhausted
                                ? "Exhausted (Failing over)"
                                : `${100 - quotaPercent}% remaining`}
                            </span>
                          </div>
                          <div
                            style={{
                              height: "4px",
                              width: "100%",
                              background: "rgba(255,255,255,0.08)",
                              borderRadius: "4px",
                              overflow: "hidden",
                            }}
                          >
                            <div
                              style={{
                                height: "100%",
                                width: `${quotaPercent}%`,
                                background: isExhausted
                                  ? "#f59e0b"
                                  : "linear-gradient(90deg, #10b981 0%, #3b82f6 100%)",
                                borderRadius: "4px",
                                transition: "width 0.3s ease",
                              }}
                            />
                          </div>
                        </div>
                      ) : (
                        <div
                          style={{
                            background: "rgba(16,185,129,0.08)",
                            border: "1px solid rgba(16,185,129,0.2)",
                            padding: "8px 12px",
                            borderRadius: "6px",
                            fontSize: "11px",
                            color: "#10b981",
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                          }}
                        >
                          <CheckCircle2 size={13} />
                          <span>
                            Unlimited In-Browser Processing (Private &
                            Zero-Cost)
                          </span>
                        </div>
                      )}

                      {/* Credentials Box */}
                      {api.provider !== "local" && (
                        <div
                          style={{
                            padding: "8px 12px",
                            background: "rgba(0,0,0,0.15)",
                            borderRadius: "6px",
                            border: "1px solid var(--border)",
                            fontSize: "11px",
                          }}
                        >
                          {isEditing ? (
                            <div
                              style={{
                                display: "grid",
                                gridTemplateColumns: "1fr 1fr",
                                gap: "8px",
                              }}
                            >
                              <div>
                                <label
                                  style={{
                                    fontSize: "10px",
                                    display: "block",
                                    marginBottom: "3px",
                                    color: "var(--muted)",
                                  }}
                                >
                                  {api.provider === "adobe"
                                    ? "Client ID"
                                    : "API Key"}
                                </label>
                                <input
                                  aria-label={api.provider === "adobe" ? "Client ID" : "API Key"}
                                  type="text"
                                  autoComplete="off"
                                  spellCheck={false}
                                  data-1p-ignore="true"
                                  data-lpignore="true"
                                  value={editApiKeyInput}
                                  onChange={(e) =>
                                    setEditApiKeyInput(e.target.value)
                                  }
                                  style={{
                                    width: "100%",
                                    padding: "5px 8px",
                                    borderRadius: "4px",
                                    background: "var(--bg)",
                                    border: "1px solid var(--border)",
                                    color: "var(--text)",
                                    fontSize: "11px",
                                  }}
                                />
                              </div>
                              {api.clientSecret !== undefined && (
                                <div>
                                  <label
                                    style={{
                                      fontSize: "10px",
                                      display: "block",
                                      marginBottom: "3px",
                                      color: "var(--muted)",
                                    }}
                                  >
                                    Client Secret
                                  </label>
                                  <input
                                    aria-label="Client Secret"
                                    type="text"
                                    autoComplete="off"
                                    spellCheck={false}
                                    data-1p-ignore="true"
                                    data-lpignore="true"
                                    value={editApiSecretInput}
                                    onChange={(e) =>
                                      setEditApiSecretInput(e.target.value)
                                    }
                                    style={{
                                      width: "100%",
                                      padding: "5px 8px",
                                      borderRadius: "4px",
                                      background: "var(--bg)",
                                      border: "1px solid var(--border)",
                                      color: "var(--text)",
                                      fontSize: "11px",
                                    }}
                                  />
                                </div>
                              )}
                              <div style={{ gridColumn: "1 / -1" }}>
                                <label
                                  style={{
                                    fontSize: "10px",
                                    display: "block",
                                    marginBottom: "3px",
                                    color: "var(--muted)",
                                  }}
                                >
                                  Monthly Quota (Calls)
                                </label>
                                <input
                                  aria-label="Monthly Quota (Calls)"
                                  type="number"
                                  value={editApiQuotaInput}
                                  onChange={(e) =>
                                    setEditApiQuotaInput(Number(e.target.value))
                                  }
                                  style={{
                                    width: "100%",
                                    padding: "5px 8px",
                                    borderRadius: "4px",
                                    background: "var(--bg)",
                                    border: "1px solid var(--border)",
                                    color: "var(--text)",
                                    fontSize: "11px",
                                  }}
                                />
                              </div>
                              <p
                                style={{
                                  gridColumn: "1 / -1",
                                  margin: 0,
                                  fontSize: "10px",
                                  color: "var(--muted)",
                                }}
                              >
                                Leave a field blank to keep the saved credential; type
                                a new value to replace it.
                              </p>
                            </div>
                          ) : (
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                flexWrap: "wrap",
                                gap: "6px",
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  gap: "12px",
                                  flexWrap: "wrap",
                                }}
                              >
                                <div>
                                  <span style={{ color: "var(--muted)" }}>
                                    {api.provider === "adobe"
                                      ? "ID: "
                                      : "Key: "}
                                  </span>
                                  <code
                                    className="api-key-code"
                                    style={{
                                      fontSize: "11px",
                                      color: "#00C9B7",
                                    }}
                                  >
                                    {api.apiKey ? "••••••••" : "Not set"}
                                  </code>
                                </div>
                                {api.clientSecret && (
                                  <div>
                                    <span style={{ color: "var(--muted)" }}>
                                      Secret:{" "}
                                    </span>
                                    <code
                                      style={{
                                        fontSize: "11px",
                                        color: "#3b82f6",
                                      }}
                                    >
                                      ••••••••
                                    </code>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Live Health Status (if tested) */}
                      {health && (
                        <div
                          style={{
                            padding: "6px 10px",
                            borderRadius: "4px",
                            fontSize: "11px",
                            display: "flex",
                            alignItems: "center",
                            gap: "6px",
                            background: health.ok
                              ? "rgba(16,185,129,0.12)"
                              : "rgba(239,68,68,0.12)",
                            color: health.ok ? "#10b981" : "#ef4444",
                            border: `1px solid ${
                              health.ok
                                ? "rgba(16,185,129,0.25)"
                                : "rgba(239,68,68,0.25)"
                            }`,
                          }}
                        >
                          {health.ok ? (
                            <CheckCircle2 size={12} />
                          ) : (
                            <AlertCircle size={12} />
                          )}
                          <span>{health.message}</span>
                        </div>
                      )}

                      {/* Bottom Footer Actions */}
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          borderTop: "1px solid var(--border)",
                          paddingTop: "10px",
                          gap: "6px",
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ display: "flex", gap: "6px" }}>
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                className="primary"
                                disabled={isSaving}
                                onClick={async () => {
                                  const nextKey = editApiKeyInput.trim()
                                  const nextSecret = editApiSecretInput.trim()
                                  const updated = cloudApis.map((a) => {
                                    if (a.id === api.id) {
                                      return {
                                        ...a,
                                        // Blank means "unchanged"; the mask that
                                        // came from the server is what keeps the
                                        // stored credential from being cleared.
                                        apiKey: nextKey || a.apiKey,
                                        clientSecret: nextSecret || a.clientSecret,
                                        monthlyQuota: editApiQuotaInput,
                                      }
                                    }
                                    return a
                                  })
                                  setCloudApis(updated)
                                  setSavingApiId(api.id)
                                  try {
                                    const saveRes = await saveCloudApis(updated)
                                    setEditingApiId(null)
                                    if (saveRes.syncedToServer) {
                                      showToast(
                                        `${api.name} configuration saved to server database & this device.`,
                                      )
                                    } else {
                                      showToast(
                                        `${api.name} configuration saved on this device.`,
                                      )
                                    }
                                  } finally {
                                    setSavingApiId(null)
                                  }
                                }}
                                style={{
                                  fontSize: "11px",
                                  padding: "5px 10px",
                                  borderRadius: "4px",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "4px",
                                  opacity: isSaving ? 0.7 : 1,
                                  cursor: isSaving ? "wait" : "pointer",
                                }}
                              >
                                <Save size={11} /> {isSaving ? "Saving..." : "Save"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingApiId(null)}
                                style={{
                                  fontSize: "11px",
                                  padding: "5px 10px",
                                  borderRadius: "4px",
                                  background: "transparent",
                                  border: "1px solid var(--border)",
                                  color: "var(--text)",
                                  cursor: "pointer",
                                }}
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            api.provider !== "local" && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingApiId(api.id)
                                  // The stored value is only ever a mask, so the
                                  // box starts empty: anything typed is a
                                  // replacement, and leaving it blank keeps the key.
                                  setEditApiKeyInput("")
                                  setEditApiSecretInput("")
                                  setEditApiQuotaInput(api.monthlyQuota || 500)
                                }}
                                style={{
                                  fontSize: "11px",
                                  padding: "5px 10px",
                                  borderRadius: "4px",
                                  background: "var(--bg)",
                                  border: "1px solid var(--border)",
                                  color: "var(--text)",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  gap: "3px",
                                  cursor: "pointer",
                                }}
                              >
                                <Edit2 size={11} /> Edit
                              </button>
                            )
                          )}

                          {api.provider !== "local" && (
                            <button
                              type="button"
                              onClick={async () => {
                                const updated = cloudApis.map((a) =>
                                  a.id === api.id
                                    ? {
                                        ...a,
                                        usedThisMonth: 0,
                                        status: "active" as const,
                                      }
                                    : a,
                                )
                                setCloudApis(updated)
                                await saveCloudApis(updated)
                                showToast(`Reset usage for ${api.name}.`)
                              }}
                              style={{
                                fontSize: "10px",
                                padding: "5px 8px",
                                borderRadius: "4px",
                                background: "transparent",
                                border: "1px solid var(--border)",
                                color: "var(--muted)",
                                cursor: "pointer",
                              }}
                            >
                              Reset
                            </button>
                          )}
                        </div>

                        {/* Test Connection Button */}
                        <button
                          type="button"
                          disabled={isTesting}
                          onClick={async () => {
                            setTestingApiId(api.id)
                            try {
                              const res = await testApiHealth(api)
                              setApiHealthResults((prev) => ({
                                ...prev,
                                [api.id]: res,
                              }))
                              showToast(
                                res.ok
                                  ? `${api.name}: ${res.message}`
                                  : `Test failed: ${res.message}`,
                              )
                            } catch (err: any) {
                              showToast(`Error: ${err.message}`)
                            } finally {
                              setTestingApiId(null)
                            }
                          }}
                          style={{
                            fontSize: "11px",
                            padding: "5px 10px",
                            borderRadius: "4px",
                            background: "var(--bg)",
                            border: "1px solid var(--border)",
                            color: "var(--text)",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "5px",
                            cursor: isTesting ? "wait" : "pointer",
                          }}
                        >
                          <RefreshCw
                            size={11}
                            className={isTesting ? "spin" : ""}
                          />
                          {isTesting ? "Pinging..." : "Test Ping"}
                        </button>
                      </div>
                    </div>
                  )
                })}
                        </div>
                      )}
                    </div>
                  )
                })
              })()}
            </div>
          </div>
        </div>
      )}

      {activeTab === "spend" && (
        <div
          className="page-enter"
          style={{ display: "flex", flexDirection: "column", gap: "24px" }}
        >
          <div
            className="admin-card"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  fontSize: "17px",
                  fontWeight: 600,
                  marginBottom: "4px",
                }}
              >
                <BarChart3 size={22} color="#00C9B7" />
                <span>Monthly Provider Spend</span>
              </div>
              <p
                style={{
                  fontSize: "13px",
                  color: "var(--muted)",
                  margin: 0,
                  maxWidth: "720px",
                  lineHeight: 1.5,
                }}
              >
                Calls recorded in the api_usage ledger this calendar month,
                measured against the quota that pauses a provider once it is
                spent. Anonymous calls are conversions made before signing in.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadSpend()}
              disabled={spendLoading}
              style={{
                fontSize: "12px",
                padding: "8px 14px",
                borderRadius: "8px",
                background: "rgba(255,255,255,0.06)",
                border: "1px solid var(--border)",
                color: "var(--text)",
                cursor: spendLoading ? "wait" : "pointer",
                fontWeight: 500,
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
              }}
            >
              <RefreshCw size={14} className={spendLoading ? "spin" : ""} />
              {spendLoading ? "Refreshing..." : "Refresh"}
            </button>
          </div>

          {spendError && (
            <div
              className="admin-card"
              role="alert"
              style={{
                borderColor: "rgba(239, 68, 68, 0.45)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              <span style={{ fontSize: "13px", color: "#ef4444" }}>
                {spendError}
              </span>
              <button
                type="button"
                onClick={() => void loadSpend()}
                style={{
                  fontSize: "12px",
                  padding: "6px 12px",
                  borderRadius: "6px",
                  background: "var(--accent)",
                  color: "var(--accent-ink)",
                  border: "none",
                  cursor: "pointer",
                  fontWeight: 600,
                }}
              >
                Try again
              </button>
            </div>
          )}

          {!spendData && spendLoading && (
            <div
              className="admin-card"
              aria-live="polite"
              style={{ fontSize: "13px", color: "var(--muted)" }}
            >
              Loading provider usage…
            </div>
          )}

          {!spendData && !spendLoading && !spendError && (
            <div
              className="admin-card"
              style={{ fontSize: "13px", color: "var(--muted)" }}
            >
              No usage recorded yet. This month's ledger is empty, or the
              database is not connected.
            </div>
          )}

          {spendData &&
            (() => {
              const { totals } = spendData
              const nf = (n: number) => n.toLocaleString()
              const statCard = (
                label: string,
                value: string,
                hint: string,
                tone?: string,
              ) => (
                <div
                  key={label}
                  style={{
                    background: "var(--bg)",
                    border: "1px solid var(--border)",
                    borderRadius: "10px",
                    padding: "16px",
                    display: "flex",
                    flexDirection: "column",
                    gap: "4px",
                  }}
                >
                  <span
                    style={{
                      fontSize: "11px",
                      fontWeight: 600,
                      letterSpacing: "0.04em",
                      textTransform: "uppercase",
                      color: "var(--muted)",
                    }}
                  >
                    {label}
                  </span>
                  <strong
                    style={{
                      fontSize: "22px",
                      fontWeight: 700,
                      color: tone || "var(--text)",
                    }}
                  >
                    {value}
                  </strong>
                  <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                    {hint}
                  </span>
                </div>
              )

              return (
                <>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                      gap: "16px",
                    }}
                  >
                    {statCard(
                      "Calls this month",
                      nf(totals.calls),
                      `Since ${spendData.monthStart} · day ${spendData.daysElapsed} of ${spendData.daysInMonth}`,
                    )}
                    {statCard(
                      "Signed-out calls",
                      nf(totals.anonymous),
                      "Conversions before sign-in",
                      totals.anonymous > 0 ? "#f59e0b" : undefined,
                    )}
                    {statCard(
                      "Near quota",
                      nf(totals.nearQuota),
                      totals.exhausted > 0
                        ? `${totals.exhausted} provider${totals.exhausted === 1 ? "" : "s"} exhausted`
                        : "Providers at 70% or more",
                      totals.nearQuota > 0 ? "#f59e0b" : undefined,
                    )}
                    {statCard(
                      "Calls left",
                      nf(totals.remaining),
                      "Across providers with a quota",
                    )}
                  </div>

                  {spendData.providers.length === 0 ? (
                    <div
                      className="admin-card"
                      style={{ fontSize: "13px", color: "var(--muted)" }}
                    >
                      No providers are registered in api_keys yet.
                    </div>
                  ) : (
                    <div
                      style={{
                        display: "grid",
                        gridTemplateColumns:
                          "repeat(auto-fit, minmax(340px, 1fr))",
                        gap: "16px",
                        alignItems: "start",
                      }}
                    >
                      {spendData.providers.map((p) => {
                        const atRisk =
                          p.enabled &&
                          p.percentUsed !== null &&
                          p.percentUsed >= 70
                        const pill = !p.enabled
                          ? { label: "Paused", color: "#94a3b8", bg: "rgba(148,163,184,0.14)" }
                          : p.exhausted
                            ? { label: "Quota spent", color: "#ef4444", bg: "rgba(239,68,68,0.12)" }
                            : atRisk
                              ? { label: "Watch", color: "#f59e0b", bg: "rgba(245,158,11,0.14)" }
                              : p.quota === null
                                ? { label: "No quota", color: "#94a3b8", bg: "rgba(148,163,184,0.14)" }
                                : { label: "Healthy", color: "#10b981", bg: "rgba(16,185,129,0.14)" }
                        const barColor = p.exhausted
                          ? "#ef4444"
                          : atRisk
                            ? "#f59e0b"
                            : "#00C9B7"
                        const maxHistory = Math.max(
                          1,
                          ...p.history.map((h) => h.calls),
                        )
                        const toolMax = Math.max(
                          1,
                          ...p.byTool.map((t) => t.calls),
                        )

                        return (
                          <div
                            key={p.provider}
                            className="admin-card"
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: "14px",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "flex-start",
                                gap: "10px",
                              }}
                            >
                              <div>
                                <strong style={{ fontSize: "14px" }}>
                                  {p.name}
                                </strong>
                                <div
                                  style={{
                                    fontSize: "11px",
                                    color: "var(--muted)",
                                    fontFamily: "monospace",
                                  }}
                                >
                                  {p.provider}
                                </div>
                              </div>
                              <span
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  padding: "3px 9px",
                                  borderRadius: "999px",
                                  color: pill.color,
                                  background: pill.bg,
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {pill.label}
                              </span>
                            </div>

                            <div>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "baseline",
                                  gap: "6px",
                                }}
                              >
                                <span
                                  style={{ fontSize: "26px", fontWeight: 700 }}
                                >
                                  {nf(p.usedThisMonth)}
                                </span>
                                <span
                                  style={{
                                    fontSize: "13px",
                                    color: "var(--muted)",
                                  }}
                                >
                                  {p.quota === null
                                    ? "calls this month"
                                    : `of ${nf(p.quota)} calls`}
                                </span>
                              </div>
                              {p.quota !== null && (
                                <div
                                  role="progressbar"
                                  aria-label={`${p.name} quota used`}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-valuenow={Math.min(
                                    100,
                                    p.percentUsed ?? 0,
                                  )}
                                  style={{
                                    marginTop: "8px",
                                    height: "7px",
                                    borderRadius: "999px",
                                    background: "var(--border)",
                                    overflow: "hidden",
                                  }}
                                >
                                  <div
                                    style={{
                                      width: `${Math.min(100, p.percentUsed ?? 0)}%`,
                                      height: "100%",
                                      background: barColor,
                                      borderRadius: "999px",
                                    }}
                                  />
                                </div>
                              )}
                              <div
                                style={{
                                  marginTop: "8px",
                                  fontSize: "12px",
                                  color: "var(--muted)",
                                  display: "flex",
                                  flexWrap: "wrap",
                                  gap: "4px 12px",
                                }}
                              >
                                <span>
                                  {p.percentUsed === null
                                    ? "Quota gate open"
                                    : `${p.percentUsed}% used`}
                                </span>
                                {p.remaining !== null && (
                                  <span>{nf(p.remaining)} left</span>
                                )}
                                <span>
                                  on pace for ~{nf(p.projectedCalls)}
                                </span>
                                {p.anonymousThisMonth > 0 && (
                                  <span style={{ color: "#f59e0b" }}>
                                    {nf(p.anonymousThisMonth)} signed-out
                                  </span>
                                )}
                              </div>
                            </div>

                            <div>
                              <div
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  letterSpacing: "0.04em",
                                  textTransform: "uppercase",
                                  color: "var(--muted)",
                                  marginBottom: "6px",
                                }}
                              >
                                Tools this month
                              </div>
                              {p.byTool.length === 0 ? (
                                <span
                                  style={{
                                    fontSize: "12px",
                                    color: "var(--muted)",
                                  }}
                                >
                                  No calls recorded.
                                </span>
                              ) : (
                                <div
                                  style={{
                                    display: "flex",
                                    flexDirection: "column",
                                    gap: "6px",
                                  }}
                                >
                                  {p.byTool.map((tool) => (
                                    <div
                                      key={`${p.provider}-${tool.tool}`}
                                      style={{
                                        display: "grid",
                                        gridTemplateColumns:
                                          "1fr minmax(60px, 120px) auto",
                                        alignItems: "center",
                                        gap: "8px",
                                        fontSize: "12px",
                                      }}
                                    >
                                      <span
                                        style={{
                                          fontFamily: "monospace",
                                          overflow: "hidden",
                                          textOverflow: "ellipsis",
                                          whiteSpace: "nowrap",
                                        }}
                                        title={tool.tool}
                                      >
                                        {tool.tool}
                                      </span>
                                      <div
                                        aria-hidden="true"
                                        style={{
                                          height: "5px",
                                          borderRadius: "999px",
                                          background: "var(--border)",
                                          overflow: "hidden",
                                        }}
                                      >
                                        <div
                                          style={{
                                            width: `${Math.round((tool.calls / toolMax) * 100)}%`,
                                            height: "100%",
                                            background: "#3b82f6",
                                          }}
                                        />
                                      </div>
                                      <span
                                        style={{
                                          textAlign: "right",
                                          whiteSpace: "nowrap",
                                        }}
                                      >
                                        {nf(tool.calls)}
                                        {tool.anonymous > 0 && (
                                          <span
                                            style={{ color: "var(--muted)" }}
                                          >
                                            {" "}
                                            ({nf(tool.anonymous)} anon)
                                          </span>
                                        )}
                                        {tool.failed > 0 && (
                                          <span
                                            style={{ color: "#ef4444" }}
                                          >
                                            {" "}
                                            · {nf(tool.failed)} failed
                                          </span>
                                        )}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div>
                              <div
                                style={{
                                  fontSize: "11px",
                                  fontWeight: 600,
                                  letterSpacing: "0.04em",
                                  textTransform: "uppercase",
                                  color: "var(--muted)",
                                  marginBottom: "6px",
                                }}
                              >
                                Last 6 months
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "flex-end",
                                  gap: "6px",
                                  height: "42px",
                                }}
                              >
                                {p.history.map((month, index) => (
                                  <div
                                    key={month.month}
                                    title={`${month.month}: ${nf(month.calls)} calls`}
                                    aria-label={`${month.month}: ${month.calls} calls`}
                                    style={{
                                      flex: 1,
                                      height: `${Math.max(3, Math.round((month.calls / maxHistory) * 42))}px`,
                                      borderRadius: "3px 3px 0 0",
                                      background:
                                        index === p.history.length - 1
                                          ? "#00C9B7"
                                          : "rgba(148, 163, 184, 0.35)",
                                    }}
                                  />
                                ))}
                              </div>
                              <div
                                style={{
                                  display: "flex",
                                  gap: "6px",
                                  marginTop: "4px",
                                  fontSize: "10px",
                                  color: "var(--muted)",
                                }}
                              >
                                {p.history.map((month) => (
                                  <span
                                    key={month.month}
                                    style={{
                                      flex: 1,
                                      textAlign: "center",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    {month.month.slice(5)}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </>
              )
            })()}
        </div>
      )}

      {activeTab === "insights" && (
        <div
          className="page-enter"
          style={{ display: "flex", flexDirection: "column", gap: "24px" }}
        >
          <div className="admin-card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px",
                marginBottom: "18px",
              }}
            >
              <div>
                <h2 style={{ fontSize: "18px", margin: 0 }}>
                  Customer Feedback & Tool Insights (Last 30 Days)
                </h2>
                <p
                  style={{
                    fontSize: "13px",
                    color: "var(--muted)",
                    margin: "4px 0 0 0",
                  }}
                >
                  Track one-click customer reactions per tool, spot funnel
                  drop-offs, and record triage notes as issues are addressed.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadInsights()}
                disabled={insightsLoading}
                style={{
                  fontSize: "12px",
                  padding: "7px 14px",
                  borderRadius: "6px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  cursor: insightsLoading ? "wait" : "pointer",
                }}
              >
                <RefreshCw
                  size={13}
                  className={insightsLoading ? "spin" : ""}
                />
                {insightsLoading ? "Refreshing..." : "Refresh"}
              </button>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                gap: "12px",
              }}
            >
              <div
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
                <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                  Tool Opens
                </div>
                <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px" }}>
                  {insightsData?.totals?.opened ?? 0}
                </div>
              </div>
              <div
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
                <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                  Completion Rate
                </div>
                <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px" }}>
                  {insightsData?.totals?.resultRate ?? 0}%
                </div>
              </div>
              <div
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
                <div style={{ fontSize: "11px", color: "var(--muted)" }}>
                  Download Rate
                </div>
                <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px" }}>
                  {insightsData?.totals?.downloadRate ?? 0}%
                </div>
              </div>
              <div
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  background: "rgba(16, 185, 129, 0.08)",
                  border: "1px solid rgba(16, 185, 129, 0.28)",
                }}
              >
                <div style={{ fontSize: "11px", color: "#059669" }}>
                  Works well
                </div>
                <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px", color: "#059669" }}>
                  {insightsData?.feedback?.["works-well"] ?? 0}
                </div>
              </div>
              <div
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  background: "rgba(245, 158, 11, 0.08)",
                  border: "1px solid rgba(245, 158, 11, 0.28)",
                }}
              >
                <div style={{ fontSize: "11px", color: "#d97706" }}>
                  Could be easier
                </div>
                <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px", color: "#d97706" }}>
                  {insightsData?.feedback?.["could-be-easier"] ?? 0}
                </div>
              </div>
              <div
                style={{
                  padding: "14px",
                  borderRadius: "8px",
                  background: "rgba(239, 68, 68, 0.08)",
                  border: "1px solid rgba(239, 68, 68, 0.28)",
                }}
              >
                <div style={{ fontSize: "11px", color: "#dc2626" }}>
                  Found a problem
                </div>
                <div style={{ fontSize: "22px", fontWeight: 700, marginTop: "4px", color: "#dc2626" }}>
                  {insightsData?.feedback?.["found-a-problem"] ?? 0}
                </div>
              </div>
            </div>
          </div>

          {/* Visitor Traffic */}
          <div className="admin-card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "8px",
                marginBottom: "14px",
              }}
            >
              <div>
                <h3 style={{ fontSize: "16px", margin: 0 }}>
                  Visitor Traffic (Last 30 Days)
                </h3>
                <p
                  style={{
                    fontSize: "13px",
                    color: "var(--muted)",
                    margin: "4px 0 0 0",
                  }}
                >
                  Anonymous app loads, one count per visit. No names, accounts
                  or IP addresses are stored.
                </p>
              </div>
              <span
                style={{
                  fontSize: "12.5px",
                  fontWeight: 600,
                  padding: "4px 10px",
                  borderRadius: "999px",
                  background: "rgba(0, 201, 183, 0.12)",
                  color: "#0f766e",
                  border: "1px solid rgba(0, 201, 183, 0.35)",
                }}
              >
                {insightsData?.totals?.visits ?? 0} visits ·{" "}
                {insightsData?.totals?.avgVisitsPerDay ?? 0}/day
              </span>
            </div>
            {(() => {
              const days = insightsData?.visitsByDay || []
              const total = insightsData?.totals?.visits ?? 0
              if (!days.length || total === 0) {
                return (
                  <p style={{ fontSize: "13px", color: "var(--muted)", margin: 0 }}>
                    No visits recorded in the last 30 days yet. Traffic will
                    appear here as people open the app.
                  </p>
                )
              }
              const max = Math.max(1, ...days.map((entry) => entry.count))
              const busiest = days.reduce(
                (best, entry) => (entry.count > best.count ? entry : best),
                days[0],
              )
              return (
                <div>
                  <div
                    role="img"
                    aria-label={`Visits per day for the last 30 days, ${total} visits total, busiest day ${busiest.day} with ${busiest.count}`}
                    style={{
                      display: "flex",
                      alignItems: "flex-end",
                      gap: "3px",
                      height: "140px",
                      padding: "0 2px",
                    }}
                  >
                    {days.map((entry) => (
                      <div
                        key={entry.day}
                        title={`${entry.day}: ${entry.count} visit${entry.count === 1 ? "" : "s"}`}
                        style={{
                          flex: 1,
                          height: "100%",
                          display: "flex",
                          flexDirection: "column",
                          justifyContent: "flex-end",
                        }}
                      >
                        <div
                          style={{
                            height: entry.count
                              ? `${Math.max(4, (entry.count / max) * 100)}%`
                              : "3px",
                            borderRadius: "3px 3px 0 0",
                            background: entry.count
                              ? "linear-gradient(180deg, #00C9B7, #0e7490)"
                              : "var(--border)",
                          }}
                        />
                      </div>
                    ))}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "12px",
                      flexWrap: "wrap",
                      fontSize: "12.5px",
                      color: "var(--muted)",
                      marginTop: "8px",
                    }}
                  >
                    <span>{days[0]?.day}</span>
                    <span>
                      Busiest: <strong style={{ color: "var(--text)" }}>{busiest.day}</strong>{" "}
                      ({busiest.count})
                    </span>
                    <span>{days[days.length - 1]?.day}</span>
                  </div>
                </div>
              )
            })()}
          </div>

          {/* Tool Usage Funnel & Top Tools */}
          <div className="admin-card">
            <h3 style={{ fontSize: "16px", margin: "0 0 6px 0" }}>
              Tool Usage Funnel &amp; Top Tools
            </h3>
            <p
              style={{
                fontSize: "13px",
                color: "var(--muted)",
                margin: "0 0 16px 0",
              }}
            >
              How far people get from opening a tool to downloading the result.
            </p>
            {(() => {
              const totals = insightsData?.totals
              const opened = totals?.opened ?? 0
              const rows = [
                { label: "Tools opened", value: totals?.opened ?? 0, color: "#00C9B7" },
                { label: "File added", value: totals?.filesAdded ?? 0, color: "#0891b2" },
                { label: "Result ready", value: totals?.results ?? 0, color: "#2563eb" },
                { label: "Downloaded", value: totals?.downloads ?? 0, color: "#06204D" },
              ]
              if (opened === 0) {
                return (
                  <p style={{ fontSize: "13px", color: "var(--muted)", margin: 0 }}>
                    No tool usage recorded in the last 30 days yet.
                  </p>
                )
              }
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  {rows.map((row) => (
                    <div
                      key={row.label}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "130px 1fr 120px",
                        alignItems: "center",
                        gap: "10px",
                        fontSize: "13px",
                      }}
                    >
                      <span style={{ color: "var(--muted)" }}>{row.label}</span>
                      <div
                        style={{
                          height: "14px",
                          borderRadius: "7px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${(row.value / opened) * 100}%`,
                            height: "100%",
                            background: row.color,
                            transition: "width 0.3s ease",
                          }}
                        />
                      </div>
                      <span style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <strong>{row.value}</strong>{" "}
                        <span style={{ color: "var(--muted)" }}>
                          ({Math.round((row.value / opened) * 100)}%)
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              )
            })()}

            {(() => {
              const topTools = [...(insightsData?.tools || [])]
                .filter((row) => row.opened > 0)
                .sort((a, b) => b.opened - a.opened)
                .slice(0, 8)
              if (!topTools.length) return null
              const maxOpened = Math.max(1, ...topTools.map((row) => row.opened))
              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "18px" }}>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: "var(--muted)" }}>
                    Most used tools
                  </div>
                  {topTools.map((row) => (
                    <div
                      key={row.toolId}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "170px 1fr 150px",
                        alignItems: "center",
                        gap: "10px",
                        fontSize: "13px",
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 600,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={row.toolId}
                      >
                        {row.toolId}
                      </span>
                      <div
                        style={{
                          height: "14px",
                          borderRadius: "7px",
                          background: "var(--bg)",
                          border: "1px solid var(--border)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${(row.opened / maxOpened) * 100}%`,
                            height: "100%",
                            background: "linear-gradient(90deg, #00C9B7, #0891b2)",
                            transition: "width 0.3s ease",
                          }}
                        />
                      </div>
                      <span style={{ textAlign: "right", whiteSpace: "nowrap", color: "var(--muted)" }}>
                        {row.opened} opens · {row.resultRate}% done
                      </span>
                    </div>
                  ))}
                </div>
              )
            })()}
          </div>

          {/* Visual Reactions Chart & Per-Tool Breakdown Graph */}
          <div className="admin-card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "8px",
                marginBottom: "14px",
              }}
            >
              <h3 style={{ fontSize: "16px", margin: 0 }}>
                Reactions Graph &amp; Tool Satisfaction
              </h3>
              {(() => {
                const w = insightsData?.feedback?.["works-well"] ?? 0
                const e = insightsData?.feedback?.["could-be-easier"] ?? 0
                const p = insightsData?.feedback?.["found-a-problem"] ?? 0
                const total = w + e + p
                const satPct = total ? Math.round((w / total) * 100) : 0
                return (
                  <span
                    style={{
                      fontSize: "12px",
                      fontWeight: 600,
                      padding: "4px 10px",
                      borderRadius: "999px",
                      background: total ? "rgba(16, 185, 129, 0.12)" : "var(--bg)",
                      color: total ? "#059669" : "var(--muted)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    {total ? `${satPct}% Positive (${total} total reactions)` : "No reactions yet"}
                  </span>
                )
              })()}
            </div>

            {(() => {
              const w = insightsData?.feedback?.["works-well"] ?? 0
              const e = insightsData?.feedback?.["could-be-easier"] ?? 0
              const p = insightsData?.feedback?.["found-a-problem"] ?? 0
              const total = w + e + p
              const wPct = total ? (w / total) * 100 : 0
              const ePct = total ? (e / total) * 100 : 0
              const pPct = total ? (p / total) * 100 : 0
              const toolBars = [...(insightsData?.feedbackByTool || [])]
                .map((row) => ({
                  ...row,
                  sum: row.worksWell + row.couldBeEasier + row.foundAProblem,
                }))
                .filter((row) => row.sum > 0)
                .sort((a, b) => b.sum - a.sum)
                .slice(0, 12)
              const maxToolSum = Math.max(1, ...toolBars.map((r) => r.sum))

              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  <div>
                    <div
                      style={{
                        height: "18px",
                        width: "100%",
                        borderRadius: "999px",
                        overflow: "hidden",
                        display: "flex",
                        background: "var(--bg)",
                        border: "1px solid var(--border)",
                      }}
                      role="img"
                      aria-label={`Reactions distribution: ${w} works well, ${e} could be easier, ${p} found a problem`}
                    >
                      {wPct > 0 && (
                        <div
                          style={{ width: `${wPct}%`, background: "#059669", transition: "width 0.3s ease" }}
                          title={`Works well: ${w} (${Math.round(wPct)}%)`}
                        />
                      )}
                      {ePct > 0 && (
                        <div
                          style={{ width: `${ePct}%`, background: "#d97706", transition: "width 0.3s ease" }}
                          title={`Could be easier: ${e} (${Math.round(ePct)}%)`}
                        />
                      )}
                      {pPct > 0 && (
                        <div
                          style={{ width: `${pPct}%`, background: "#dc2626", transition: "width 0.3s ease" }}
                          title={`Found a problem: ${p} (${Math.round(pPct)}%)`}
                        />
                      )}
                    </div>
                    <div
                      style={{
                        display: "flex",
                        gap: "16px",
                        flexWrap: "wrap",
                        marginTop: "8px",
                        fontSize: "12px",
                        color: "var(--muted)",
                      }}
                    >
                      <span>
                        <strong style={{ color: "#059669" }}>● Works well:</strong> {w} ({Math.round(wPct)}%)
                      </span>
                      <span>
                        <strong style={{ color: "#d97706" }}>● Could be easier:</strong> {e} ({Math.round(ePct)}%)
                      </span>
                      <span>
                        <strong style={{ color: "#dc2626" }}>● Found a problem:</strong> {p} ({Math.round(pPct)}%)
                      </span>
                    </div>
                  </div>

                  {toolBars.length > 0 && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={{ fontSize: "12px", fontWeight: 600, color: "var(--muted)" }}>
                        By Tool (Top {toolBars.length})
                      </div>
                      {toolBars.map((row) => {
                        const rowWidthPct = (row.sum / maxToolSum) * 100
                        const rw = (row.worksWell / row.sum) * 100
                        const re = (row.couldBeEasier / row.sum) * 100
                        const rp = (row.foundAProblem / row.sum) * 100
                        return (
                          <div
                            key={row.toolId}
                            style={{
                              display: "grid",
                              gridTemplateColumns: "150px 1fr 90px",
                              alignItems: "center",
                              gap: "10px",
                              fontSize: "12px",
                            }}
                          >
                            <span
                              style={{
                                fontWeight: 600,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                              title={row.toolId}
                            >
                              {row.toolId}
                            </span>
                            <div
                              style={{
                                height: "12px",
                                borderRadius: "6px",
                                background: "var(--bg)",
                                border: "1px solid var(--border)",
                                overflow: "hidden",
                              }}
                            >
                              <div
                                style={{
                                  width: `${rowWidthPct}%`,
                                  height: "100%",
                                  display: "flex",
                                }}
                              >
                                {rw > 0 && <div style={{ width: `${rw}%`, background: "#059669" }} />}
                                {re > 0 && <div style={{ width: `${re}%`, background: "#d97706" }} />}
                                {rp > 0 && <div style={{ width: `${rp}%`, background: "#dc2626" }} />}
                              </div>
                            </div>
                            <span style={{ textAlign: "right", color: "var(--muted)", fontSize: "11px" }}>
                              +{row.worksWell} / ?{row.couldBeEasier} / !{row.foundAProblem}
                            </span>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </div>
              )
            })()}
          </div>

          <div className="admin-card">
            <h3 style={{ fontSize: "16px", margin: "0 0 12px 0" }}>
              Per-Tool Reactions & Issue Triage
            </h3>
            {(() => {
              const toolMap = new Map<
                string,
                {
                  toolId: string
                  opened: number
                  resultRate: number
                  downloadRate: number
                  worksWell: number
                  couldBeEasier: number
                  foundAProblem: number
                }
              >()
              for (const t of insightsData?.tools || []) {
                toolMap.set(t.toolId, {
                  toolId: t.toolId,
                  opened: t.opened,
                  resultRate: t.resultRate,
                  downloadRate: t.downloadRate,
                  worksWell: 0,
                  couldBeEasier: 0,
                  foundAProblem: 0,
                })
              }
              for (const f of insightsData?.feedbackByTool || []) {
                const existing = toolMap.get(f.toolId) || {
                  toolId: f.toolId,
                  opened: 0,
                  resultRate: 0,
                  downloadRate: 0,
                  worksWell: 0,
                  couldBeEasier: 0,
                  foundAProblem: 0,
                }
                existing.worksWell = f.worksWell
                existing.couldBeEasier = f.couldBeEasier
                existing.foundAProblem = f.foundAProblem
                toolMap.set(f.toolId, existing)
              }
              const rows = Array.from(toolMap.values()).sort(
                (a, b) =>
                  b.foundAProblem - a.foundAProblem ||
                  b.couldBeEasier - a.couldBeEasier ||
                  b.opened - a.opened,
              )

              if (rows.length === 0) {
                return (
                  <p style={{ fontSize: "13px", color: "var(--muted)", margin: 0 }}>
                    No tool reactions or funnel events recorded in the last 30 days yet.
                  </p>
                )
              }

              return (
                <div style={{ overflowX: "auto" }}>
                  <table
                    style={{
                      width: "100%",
                      borderCollapse: "collapse",
                      fontSize: "12.5px",
                    }}
                  >
                    <thead>
                      <tr
                        style={{
                          textAlign: "left",
                          borderBottom: "1px solid var(--border)",
                          color: "var(--muted)",
                        }}
                      >
                        <th style={{ padding: "8px 10px" }}>Tool</th>
                        <th style={{ padding: "8px 10px" }}>Opens</th>
                        <th style={{ padding: "8px 10px" }}>Result / DL</th>
                        <th style={{ padding: "8px 10px" }}>Reactions</th>
                        <th style={{ padding: "8px 10px" }}>Status</th>
                        <th style={{ padding: "8px 10px" }}>Admin Note</th>
                        <th style={{ padding: "8px 10px" }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const draft = triageDrafts[row.toolId] || {
                          status: "open" as const,
                          note: "",
                        }
                        const isSavingTriage = savingTriageToolId === row.toolId
                        return (
                          <tr
                            key={row.toolId}
                            style={{ borderBottom: "1px solid var(--border)" }}
                          >
                            <td style={{ padding: "10px", fontWeight: 600 }}>
                              {row.toolId}
                            </td>
                            <td style={{ padding: "10px" }}>{row.opened}</td>
                            <td style={{ padding: "10px" }}>
                              {row.resultRate}% / {row.downloadRate}%
                            </td>
                            <td style={{ padding: "10px", whiteSpace: "nowrap" }}>
                              <span style={{ color: "#059669", marginRight: "8px" }}>
                                +{row.worksWell}
                              </span>
                              <span style={{ color: "#d97706", marginRight: "8px" }}>
                                ?{row.couldBeEasier}
                              </span>
                              <span style={{ color: "#dc2626", fontWeight: 600 }}>
                                !{row.foundAProblem}
                              </span>
                            </td>
                            <td style={{ padding: "10px" }}>
                              <select
                                value={draft.status}
                                onChange={(e) =>
                                  setTriageDrafts((prev) => ({
                                    ...prev,
                                    [row.toolId]: {
                                      ...draft,
                                      status: e.target.value as
                                        | "open"
                                        | "investigating"
                                        | "resolved",
                                    },
                                  }))
                                }
                                style={{
                                  padding: "5px 8px",
                                  borderRadius: "5px",
                                  border: "1px solid var(--border)",
                                  background: "var(--bg)",
                                  color: "var(--text)",
                                  fontSize: "12px",
                                }}
                              >
                                <option value="open">Open</option>
                                <option value="investigating">Investigating</option>
                                <option value="resolved">Resolved</option>
                              </select>
                            </td>
                            <td style={{ padding: "10px", minWidth: "220px" }}>
                              <input
                                type="text"
                                value={draft.note}
                                onChange={(e) =>
                                  setTriageDrafts((prev) => ({
                                    ...prev,
                                    [row.toolId]: {
                                      ...draft,
                                      note: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="Add triage note..."
                                style={{
                                  width: "100%",
                                  padding: "5px 8px",
                                  borderRadius: "5px",
                                  border: "1px solid var(--border)",
                                  background: "var(--bg)",
                                  color: "var(--text)",
                                  fontSize: "12px",
                                }}
                              />
                            </td>
                            <td style={{ padding: "10px" }}>
                              <button
                                type="button"
                                className="primary"
                                disabled={isSavingTriage}
                                onClick={async () => {
                                  setSavingTriageToolId(row.toolId)
                                  try {
                                    const res = await fetch("/api/db/insights", {
                                      method: "PATCH",
                                      headers: authHeaders({
                                        "Content-Type": "application/json",
                                      }),
                                      body: JSON.stringify({
                                        toolId: row.toolId,
                                        status: draft.status,
                                        note: draft.note,
                                      }),
                                    })
                                    const data = await res.json().catch(() => null)
                                    if (res.ok && data?.ok) {
                                      setInsightsData((prev) =>
                                        prev
                                          ? { ...prev, triage: data.triage || prev.triage }
                                          : prev,
                                      )
                                      showToast(`Saved triage note for ${row.toolId}.`)
                                    } else {
                                      showToast(
                                        data?.error || "Failed to save triage note.",
                                        "error",
                                      )
                                    }
                                  } finally {
                                    setSavingTriageToolId(null)
                                  }
                                }}
                                style={{
                                  fontSize: "11px",
                                  padding: "5px 10px",
                                  borderRadius: "5px",
                                }}
                              >
                                {isSavingTriage ? "Saving..." : "Save"}
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )
            })()}
          </div>

          <div className="admin-card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "8px",
                marginBottom: "12px",
              }}
            >
              <h3 style={{ fontSize: "16px", margin: 0 }}>
                User Reactions &amp; Problem Comments
              </h3>
              <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
                {(
                  [
                    { id: "all", label: "All" },
                    { id: "problems", label: "Problems & Comments" },
                    { id: "works-well", label: "Works well" },
                    { id: "could-be-easier", label: "Could be easier" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setReactionFilter(tab.id)}
                    style={{
                      fontSize: "11.5px",
                      padding: "4px 10px",
                      borderRadius: "999px",
                      border: "1px solid var(--border)",
                      background:
                        reactionFilter === tab.id ? "var(--accent)" : "var(--bg)",
                      color:
                        reactionFilter === tab.id ? "var(--accent-ink)" : "var(--text)",
                      fontWeight: reactionFilter === tab.id ? 600 : 500,
                      cursor: "pointer",
                    }}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
            {(() => {
              const filteredReactions = (insightsData?.recentFeedback || []).filter(
                (item) => {
                  if (reactionFilter === "problems") {
                    return (
                      item.sentiment === "found-a-problem" || Boolean(item.comment)
                    )
                  }
                  if (reactionFilter === "works-well") {
                    return item.sentiment === "works-well"
                  }
                  if (reactionFilter === "could-be-easier") {
                    return item.sentiment === "could-be-easier"
                  }
                  return true
                },
              )

              if (filteredReactions.length === 0) {
                return (
                  <p style={{ fontSize: "13px", color: "var(--muted)", margin: 0 }}>
                    {reactionFilter === "problems"
                      ? "No problem reports or user comments recorded yet."
                      : "No individual reactions recorded yet."}
                  </p>
                )
              }

              return (
                <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                  {filteredReactions.map((item) => {
                    const badgeColor =
                      item.sentiment === "works-well"
                        ? "#059669"
                        : item.sentiment === "could-be-easier"
                          ? "#d97706"
                          : "#dc2626"
                    return (
                      <div
                        key={`${item.id}-${item.createdAt}`}
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: "6px",
                          padding: "10px 12px",
                          borderRadius: "8px",
                          background: "var(--bg)",
                          border:
                            item.sentiment === "found-a-problem"
                              ? "1px solid rgba(239, 68, 68, 0.35)"
                              : "1px solid var(--border)",
                          fontSize: "12.5px",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: "10px",
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                            <span
                              style={{
                                fontWeight: 600,
                                color: badgeColor,
                                textTransform: "capitalize",
                              }}
                            >
                              {item.sentiment.replace(/-/g, " ")}
                            </span>
                            <span style={{ color: "var(--text)", fontWeight: 600 }}>
                              {item.toolId}
                            </span>
                          </div>
                          <span style={{ color: "var(--muted)", fontSize: "11.5px" }}>
                            {new Date(item.createdAt).toLocaleString()}
                          </span>
                        </div>
                        {item.comment && (
                          <div
                            style={{
                              padding: "8px 10px",
                              borderRadius: "6px",
                              background: "var(--surface)",
                              borderLeft: `3px solid ${badgeColor}`,
                              color: "var(--text)",
                              fontSize: "12.5px",
                              lineHeight: 1.45,
                            }}
                          >
                            {item.comment}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {/* =========================================================================
          TAB 5: ADMIN SETTINGS & DATABASE ENGINE
          ========================================================================= */}
      {activeTab === "settings" && (
        <div
          className="page-enter"
          style={{ display: "flex", flexDirection: "column", gap: "24px" }}
        >
          {/* Header Overview Banner */}
          <div
            style={{
              padding: "20px 24px",
              borderRadius: "12px",
              background:
                "linear-gradient(135deg, rgba(0, 201, 183, 0.12) 0%, rgba(59, 130, 246, 0.08) 100%)",
              border: "1px solid rgba(0, 201, 183, 0.25)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "16px",
            }}
          >
            <div>
              <div
                className="admin-banner-tag"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  fontSize: "11px",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  color: "#00E5D2",
                  marginBottom: "4px",
                }}
              >
                <Database size={13} /> Database-Backed Administration
              </div>
              <h2
                style={{
                  margin: "2px 0 6px 0",
                  fontSize: "20px",
                  color: "var(--text)",
                }}
              >
                Administrator Security & Database Settings
              </h2>
              <p
                style={{
                  margin: 0,
                  fontSize: "13px",
                  color: "var(--muted)",
                  maxWidth: "680px",
                }}
              >
                Update your administrator email, name, or password at any time.
                All configuration changes are backed by the secure server disk
                database and mirrored to browser IndexedDB for offline
                resilience.
              </p>
            </div>

            <div
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "8px 16px",
                borderRadius: "20px",
                background: "rgba(16, 185, 129, 0.12)",
                border: "1px solid rgba(16, 185, 129, 0.3)",
                color: "#10b981",
                fontSize: "12px",
                fontWeight: 600,
              }}
            >
              <span
                style={{
                  width: "8px",
                  height: "8px",
                  borderRadius: "50%",
                  background: "#10b981",
                  boxShadow: "0 0 8px #10b981",
                }}
              />
              Database Status: Healthy & Synced
            </div>
          </div>

          {/* Database Diagnostics & Storage Card */}
          <div
            style={{
              padding: "20px 24px",
              borderRadius: "12px",
              background: "var(--surface)",
              border: "1px solid var(--border)",
            }}
          >
            <h3
              style={{
                fontSize: "15px",
                margin: "0 0 14px 0",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <Server size={16} color="#3b82f6" /> Database Engine & Persistence
              Layer
            </h3>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
                gap: "16px",
                marginBottom: "16px",
              }}
            >
              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: "8px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--muted)",
                    display: "block",
                  }}
                >
                  Primary Database Engine
                </span>
                <strong
                  style={{
                    fontSize: "13px",
                    color: "var(--text)",
                    marginTop: "4px",
                    display: "block",
                  }}
                >
                  {dbStatus?.engine || "Supabase Postgres (via /api/db)"}
                </strong>
              </div>

              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: "8px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--muted)",
                    display: "block",
                  }}
                >
                  Server Data Endpoint
                </span>
                <strong
                  style={{
                    fontSize: "12px",
                    color: "#00C9B7",
                    fontFamily: "monospace",
                    marginTop: "4px",
                    display: "block",
                  }}
                >
                  {dbStatus?.serverDbPath || "/api/db/admin"}
                </strong>
              </div>

              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: "8px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--muted)",
                    display: "block",
                  }}
                >
                  Total Persisted Users
                </span>
                <strong
                  style={{
                    fontSize: "13px",
                    color: "var(--text)",
                    marginTop: "4px",
                    display: "block",
                  }}
                >
                  {userList.length} Registered Accounts
                </strong>
              </div>

              <div
                style={{
                  padding: "12px 14px",
                  borderRadius: "8px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                }}
              >
                <span
                  style={{
                    fontSize: "11px",
                    color: "var(--muted)",
                    display: "block",
                  }}
                >
                  Client IndexedDB Engine
                </span>
                <strong
                  style={{
                    fontSize: "13px",
                    color: "#10b981",
                    marginTop: "4px",
                    display: "block",
                  }}
                >
                  IndexedDB Active (masterfile_admin_db)
                </strong>
              </div>
            </div>

            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const status = await initializeDatabaseSync()
                    setDbStatus(status)
                    showToast("Database synchronization verified successfully.")
                  } catch (err: any) {
                    showToast("Failed to verify database: " + err.message)
                  }
                }}
                style={{
                  fontSize: "12px",
                  padding: "7px 14px",
                  borderRadius: "6px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
              >
                <RefreshCw size={13} /> Test Database Connection
              </button>

              <button
                type="button"
                title="Full database dump (SQL). Contains account data and API keys — store it privately."
                onClick={async () => {
                  try {
                    const backupRes = await fetch("/api/db/backup", {
                      headers: authHeaders(),
                    })
                    if (!backupRes.ok) {
                      const problem = await backupRes.json().catch(() => null)
                      throw new Error(
                        problem?.error || `Backup failed (${backupRes.status})`,
                      )
                    }
                    const blob = await backupRes.blob()
                    const disposition =
                      backupRes.headers.get("Content-Disposition") || ""
                    const filename =
                      /filename="([^"]+)"/.exec(disposition)?.[1] ||
                      `masterfilepro-${new Date().toISOString().slice(0, 10)}.sql`
                    const url = URL.createObjectURL(blob)
                    const link = document.createElement("a")
                    link.href = url
                    link.download = filename
                    document.body.appendChild(link)
                    link.click()
                    document.body.removeChild(link)
                    URL.revokeObjectURL(url)
                    showToast("Full SQL backup downloaded. Store it privately.")
                  } catch (err: any) {
                    showToast("Backup failed: " + err.message)
                  }
                }}
                style={{
                  fontSize: "12px",
                  padding: "7px 14px",
                  borderRadius: "6px",
                  background: "var(--bg)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  cursor: "pointer",
                }}
              >
                <Download size={13} /> Download SQL Backup
              </button>
            </div>
          </div>

          {/* Edit Admin Credentials Form */}
          <div
            style={{
              padding: "24px",
              borderRadius: "12px",
              background: "var(--surface)",
              border: "1px solid rgba(0, 201, 183, 0.35)",
            }}
          >
            <h3
              style={{
                fontSize: "16px",
                margin: "0 0 4px 0",
                display: "flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <Lock size={16} color="#00C9B7" /> Change Administrator
              Credentials (At Any Time)
            </h3>
            <p
              style={{
                fontSize: "12.5px",
                color: "var(--muted)",
                margin: "0 0 20px 0",
              }}
            >
              Enter your updated details below. Once saved, you can immediately
              sign in with the new email and password.
            </p>

            <form
              onSubmit={async (e) => {
                e.preventDefault()
                setAdminSaving(true)
                setAdminSaveStatus(null)

                try {
                  if (
                    adminPassInput &&
                    adminPassInput !== adminConfirmPassInput
                  ) {
                    throw new Error(
                      "New password and confirmation do not match.",
                    )
                  }
                  if (adminPassInput && !adminCurrentPassInput) {
                    throw new Error(
                      "Please enter your current password to set a new password.",
                    )
                  }
                  if (adminPassInput && adminPassInput.length < 12) {
                    throw new Error(
                      "New password must be at least 12 characters long.",
                    )
                  }

                  const res = await updateAdminSettings({
                    newName: adminNameInput,
                    newEmail: adminEmailInput,
                    currentPassword: adminCurrentPassInput || undefined,
                    newPassword: adminPassInput || undefined,
                  })

                  setAdminConfig(getAdminConfig())
                  setAdminSaveStatus({ type: "success", msg: res.message })
                  showToast(res.message)
                  setAdminCurrentPassInput("")
                  setAdminPassInput("")
                  setAdminConfirmPassInput("")
                } catch (err: any) {
                  setAdminSaveStatus({
                    type: "error",
                    msg:
                      err.message || "Failed to update administrator settings.",
                  })
                  showToast(
                    err.message || "Failed to update administrator settings.",
                  )
                } finally {
                  setAdminSaving(false)
                }
              }}
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "16px",
                maxWidth: "700px",
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: "16px",
                }}
              >
                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      color: "var(--muted)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: "6px",
                    }}
                  >
                    <span>Administrator Display Name</span>
                    <span
                      style={{
                        color: "#eab308",
                        fontSize: "11px",
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "3px",
                      }}
                    >
                      <Lock size={10} /> (Locked)
                    </span>
                  </label>
                  <input
                    aria-label="Administrator Display Name (Locked)"
                    disabled
                    type="text"
                    value={adminNameInput}
                    placeholder="e.g. Masterfilepro Administrator"
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      fontSize: "13px",
                      borderRadius: "6px",
                      background: "rgba(255,255,255,0.03)",
                      border: "1px solid var(--border)",
                      color: "var(--text)",
                      cursor: "not-allowed",
                      opacity: 0.75,
                    }}
                  />
                  <div
                    style={{
                      fontSize: "11px",
                      color: "var(--muted)",
                      marginTop: "4px",
                      display: "flex",
                      alignItems: "center",
                      gap: "4px",
                    }}
                  >
                    <Lock size={10} color="#eab308" /> Root administrator name
                    and status are locked. Only email and password can be
                    updated.
                  </div>
                </div>

                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      color: "var(--muted)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginBottom: "6px",
                    }}
                  >
                    <span>Administrator Email Address</span>
                    <span
                      style={{
                        color: "#00C9B7",
                        fontSize: "11px",
                        fontWeight: 600,
                      }}
                    >
                      (Editable)
                    </span>
                  </label>
                  <input
                    aria-label="Administrator Email Address (Editable)"
                    required
                    type="email"
                    value={adminEmailInput}
                    onChange={(e) => setAdminEmailInput(e.target.value)}
                    placeholder="e.g. admin@masterfilepro.com"
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      fontSize: "13px",
                      borderRadius: "6px",
                      background: "var(--bg)",
                      border: "1px solid rgba(0, 201, 183, 0.4)",
                      color: "var(--text)",
                    }}
                  />
                </div>
              </div>

              <div>
                <label
                  style={{
                    fontSize: "12px",
                    color: "var(--muted)",
                    display: "block",
                    marginBottom: "6px",
                  }}
                >
                  Current Password (required when changing password)
                </label>
                <input
                  aria-label="Current Password"
                  autoComplete="off"
                  type={adminShowPassText ? "text" : "password"}
                  value={adminCurrentPassInput}
                  onChange={(e) => setAdminCurrentPassInput(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "9px 12px",
                    fontSize: "13px",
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
                  gap: "16px",
                }}
              >
                <div>
                  <label
                    style={{
                      fontSize: "12px",
                      color: "var(--muted)",
                      display: "block",
                      marginBottom: "6px",
                    }}
                  >
                    New Password (optional)
                  </label>
                  <input
                    aria-label="New Password (optional)"
                    type={adminShowPassText ? "text" : "password"}
                    value={adminPassInput}
                    onChange={(e) => setAdminPassInput(e.target.value)}
                    placeholder="Leave blank to keep current password"
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      fontSize: "13px",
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
                      fontSize: "12px",
                      color: "var(--muted)",
                      display: "block",
                      marginBottom: "6px",
                    }}
                  >
                    Confirm New Password
                  </label>
                  <input
                    aria-label="Confirm New Password"
                    type={adminShowPassText ? "text" : "password"}
                    value={adminConfirmPassInput}
                    onChange={(e) => setAdminConfirmPassInput(e.target.value)}
                    placeholder="Re-type new password"
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      fontSize: "13px",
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
                }}
              >
                <button
                  type="button"
                  onClick={() => setAdminShowPassText(!adminShowPassText)}
                  style={{
                    background: "none",
                    border: "none",
                    color: "var(--muted)",
                    cursor: "pointer",
                    fontSize: "12px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: 0,
                  }}
                >
                  {adminShowPassText ? <EyeOff size={14} /> : <Eye size={14} />}
                  {adminShowPassText ? "Hide Passwords" : "Show Passwords"}
                </button>

                <button
                  type="submit"
                  disabled={adminSaving}
                  className="primary"
                  style={{
                    padding: "9px 20px",
                    fontSize: "13px",
                    borderRadius: "6px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px",
                  }}
                >
                  <Save size={14} />
                  {adminSaving
                    ? "Saving to Database..."
                    : "Save Changes to Database"}
                </button>
              </div>

              {adminSaveStatus && (
                <div
                  style={{
                    padding: "10px 14px",
                    borderRadius: "6px",
                    fontSize: "12.5px",
                    background:
                      adminSaveStatus.type === "success"
                        ? "rgba(16, 185, 129, 0.12)"
                        : "rgba(239, 68, 68, 0.12)",
                    border: `1px solid ${
                      adminSaveStatus.type === "success"
                        ? "rgba(16, 185, 129, 0.3)"
                        : "rgba(239, 68, 68, 0.3)"
                    }`,
                    color:
                      adminSaveStatus.type === "success"
                        ? "#10b981"
                        : "#ef4444",
                  }}
                >
                  {adminSaveStatus.msg}
                </div>
              )}
            </form>
          </div>

          {/* Emergency Factory Reset Card */}
          <div
            style={{
              padding: "16px 20px",
              borderRadius: "10px",
              background: "rgba(245, 158, 11, 0.05)",
              border: "1px solid rgba(245, 158, 11, 0.2)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <strong
                style={{ fontSize: "13px", color: "#fbbf24", display: "block" }}
              >
                Emergency Factory Reset
              </strong>
              <span style={{ fontSize: "12px", color: "var(--muted)" }}>
                Reset administrator credentials to the database default (
                <code>admin@masterfilepro.com</code>).
              </span>
            </div>

            <button
              type="button"
              onClick={async () => {
                if (
                  window.confirm(
                    "Are you sure you want to reset administrator credentials to factory defaults (admin@masterfilepro.com)?",
                  )
                ) {
                  try {
                    const currentPassword = window.prompt(
                      "Enter your current administrator password to authorize this reset.",
                    )
                    if (!currentPassword) return
                    await resetAdminToDefaults(currentPassword)
                    setAdminConfig(getAdminConfig())
                    setAdminNameInput("Masterfilepro Administrator")
                    setAdminEmailInput("admin@masterfilepro.com")
                    showToast("Administrator credentials reset to default.")
                  } catch (err: any) {
                    showToast(err.message || "Failed to reset.")
                  }
                }
              }}
              style={{
                fontSize: "12px",
                padding: "6px 14px",
                borderRadius: "6px",
                background: "var(--bg)",
                border: "1px solid rgba(245, 158, 11, 0.4)",
                color: "#fbbf24",
                cursor: "pointer",
              }}
            >
              Reset to Factory Default
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
