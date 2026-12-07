import { useState } from "react"
import { AlertCircle, CheckCircle2, LoaderCircle } from "lucide-react"
import {
  DeviceLimitError,
  getGoogleClientId,
  signInWithGoogle,
  type LoginDeviceSummary,
  type UserAccount,
} from "./authService"

export function GoogleIcon({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.16 0 9.94 0 12s.45 3.84 1.25 5.42l4.03-3.15z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
      />
    </svg>
  )
}

function lastSeenLabel(iso: string): string {
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return "recently"
  const days = Math.floor((Date.now() - time) / 86_400_000)
  if (days <= 0) return "today"
  if (days === 1) return "yesterday"
  if (days < 30) return `${days} days ago`
  return "over a month ago"
}

interface GoogleAuthProps {
  onSuccess: (user: UserAccount) => void
  isSignUp?: boolean
}

export default function GoogleAuth({ onSuccess, isSignUp = false }: GoogleAuthProps) {
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle")
  const [errorMessage, setErrorMessage] = useState("")
  const [limitDevices, setLimitDevices] = useState<LoginDeviceSummary[] | null>(null)
  const [pendingToken, setPendingToken] = useState("")
  const [replacing, setReplacing] = useState("")

  const finish = (user: UserAccount) => {
    setStatus("success")
    setLimitDevices(null)
    setTimeout(() => onSuccess(user), 300)
  }

  const launchOAuth = () => {
    const clientId = getGoogleClientId()
    if (!clientId || typeof window === "undefined" || !window.google?.accounts?.oauth2) {
      setStatus("error")
      setErrorMessage("Google sign-in is not configured yet. Please use email sign-in.")
      return
    }

    setStatus("loading")
    setErrorMessage("")
    setLimitDevices(null)
    try {
      const tokenClient = window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: "https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/userinfo.email",
        callback: async (tokenResponse: any) => {
          if (tokenResponse.error || !tokenResponse.access_token) {
            setStatus("error")
            setErrorMessage(tokenResponse.error_description || "Google sign-in was cancelled.")
            return
          }
          try {
            const user = await signInWithGoogle(tokenResponse.access_token)
            finish(user)
          } catch (error: any) {
            if (error instanceof DeviceLimitError) {
              setStatus("idle")
              setPendingToken(tokenResponse.access_token)
              setLimitDevices(error.devices)
              return
            }
            setStatus("error")
            setErrorMessage(error?.message || "Google sign-in could not be verified.")
          }
        },
        error_callback: (error: any) => {
          setStatus("error")
          setErrorMessage(error?.message || "Google sign-in was cancelled.")
        },
      })
      tokenClient.requestAccessToken({ prompt: "consent" })
    } catch (error: any) {
      setStatus("error")
      setErrorMessage(error?.message || "Unable to open Google sign-in.")
    }
  }

  const replaceDevice = async (device: LoginDeviceSummary) => {
    if (!pendingToken) return
    setReplacing(device.id)
    setErrorMessage("")
    try {
      finish(await signInWithGoogle(pendingToken, device.id))
    } catch (error: any) {
      if (error instanceof DeviceLimitError) {
        setLimitDevices(error.devices)
      } else {
        setStatus("error")
        setErrorMessage(error?.message || "Google sign-in could not be completed.")
      }
    } finally {
      setReplacing("")
    }
  }

  return (
    <div className="google-auth-wrapper">
      {limitDevices ? (
        <div
          role="alert"
          style={{
            border: "1px solid var(--border)",
            background: "var(--surface)",
            borderRadius: "12px",
            padding: "14px",
            textAlign: "left",
          }}
        >
          <strong style={{ display: "block", fontSize: "14px" }}>
            You&apos;re signed in on 2 devices
          </strong>
          <p style={{ margin: "4px 0 12px", fontSize: "12px", color: "var(--muted)" }}>
            Pro keeps two devices signed in. Choose one to replace with this
            machine, or cancel.
          </p>
          <div style={{ display: "grid", gap: "8px" }}>
            {limitDevices.map((device) => (
              <button
                key={device.id}
                type="button"
                className="secondary"
                disabled={!!replacing}
                onClick={() => replaceDevice(device)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "10px",
                  padding: "10px 12px",
                  textAlign: "left",
                }}
              >
                <span>
                  <strong style={{ display: "block", fontSize: "13px" }}>{device.label}</strong>
                  <span style={{ fontSize: "11px", color: "var(--muted)" }}>
                    Last used {lastSeenLabel(device.lastSeenAt)}
                  </span>
                </span>
                <span style={{ fontSize: "12px", color: "var(--accent-text)" }}>
                  {replacing === device.id ? "Removing…" : "Use this instead"}
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="text-button"
            disabled={!!replacing}
            onClick={() => {
              setLimitDevices(null)
              setPendingToken("")
            }}
            style={{ marginTop: "10px" }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="google-direct-btn"
          onClick={launchOAuth}
          disabled={status === "loading"}
        >
          <GoogleIcon size={20} />
          <span>
            {status === "loading"
              ? "Connecting to Google…"
              : isSignUp
                ? "Sign up with Google"
                : "Continue with Google"}
          </span>
        </button>
      )}

      {status === "loading" && (
        <div className="google-status-banner">
          <LoaderCircle className="spin" size={16} />
          <span>Signing in with Google…</span>
        </div>
      )}

      {errorMessage && (
        <div className="google-error-alert" role="alert">
          <AlertCircle size={16} />
          {errorMessage}
        </div>
      )}

      {status === "success" && (
        <div className="google-success-alert" role="status">
          <CheckCircle2 size={16} />
          <span>Google sign-in successful. Opening your workspace…</span>
        </div>
      )}
    </div>
  )
}
