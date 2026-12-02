/**
 * Google sign-in, using the token model of Google Identity Services. The access
 * token lives in memory only, lasts about an hour, and can only be renewed from
 * a click, so an expired token pauses saving until you press Reconnect.
 */
import { loadScript } from './loadScript.ts'

/** Files made or picked in this app, plus who is signed in. */
export const SCOPES = 'https://www.googleapis.com/auth/drive.file openid email'
/** A token this close to its end is treated as expired, so a request can't outlive it. */
export const EXPIRY_MARGIN_MS = 60_000
const GIS_URL = 'https://accounts.google.com/gsi/client'
const USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo'

export type AuthStatus = 'signed_out' | 'signing_in' | 'signed_in' | 'expired'

export interface AuthState {
  status: AuthStatus
  email: string | null
  /** When the token stops working, in ms since 1970. */
  expiresAt: number | null
  /** Why the last sign-in didn't happen. */
  error: string | null
  /** Signed in at some point since the page loaded. */
  everSignedIn: boolean
}

interface TokenResponse {
  access_token?: string
  expires_in?: number | string
  error?: string
  error_description?: string
}

interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string; login_hint?: string }): void
}

export interface GisApi {
  initTokenClient(config: {
    client_id: string
    scope: string
    callback: (response: TokenResponse) => void
    error_callback?: (error: { type?: string; message?: string }) => void
  }): TokenClient
  revoke?(token: string, done?: () => void): void
}

export interface AuthDeps {
  clientId: string
  loadGis?: () => Promise<GisApi>
  fetch?: typeof fetch
  now?: () => number
}

const defaultLoadGis = async (): Promise<GisApi> => {
  await loadScript(GIS_URL)
  const gis = (window as unknown as { google?: { accounts?: { oauth2?: GisApi } } }).google
    ?.accounts?.oauth2
  if (!gis) throw new Error('Google sign-in didn’t load.')
  return gis
}

const SIGN_IN_ERRORS: Record<string, string> = {
  popup_closed: 'The sign-in window was closed before you finished.',
  popup_failed_to_open: 'Your browser blocked the sign-in window. Allow pop-ups for this page and try again.',
  access_denied: 'Google didn’t give this app access.',
}

export class GoogleAuth {
  private state: AuthState = {
    status: 'signed_out',
    email: null,
    expiresAt: null,
    error: null,
    everSignedIn: false,
  }
  private token: string | null = null
  private gis: GisApi | null = null
  private client: TokenClient | null = null
  private loading: Promise<void> | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private listeners = new Set<() => void>()
  private deps: Required<AuthDeps>

  constructor(deps: AuthDeps) {
    this.deps = {
      loadGis: defaultLoadGis,
      fetch: (input, init) => fetch(input, init),
      now: Date.now,
      ...deps,
    }
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getSnapshot = (): AuthState => this.state

  private set(change: Partial<AuthState>): void {
    this.state = { ...this.state, ...change }
    for (const listener of this.listeners) listener()
  }

  /**
   * Loads Google's script ahead of time. A sign-in must start inside the click,
   * or the browser may block its window, so this has to finish first.
   */
  preload(): Promise<void> {
    this.loading ??= this.deps.loadGis().then(
      (gis) => {
        this.gis = gis
        this.client = gis.initTokenClient({
          client_id: this.deps.clientId,
          scope: SCOPES,
          callback: (response) => this.onToken(response),
          error_callback: (error) => this.onError(error.type ?? '', error.message),
        })
      },
      (error: Error) => {
        this.loading = null
        this.set({ error: error.message })
        throw error
      },
    )
    return this.loading
  }

  /** The token, or null when there is none or it's about to end. */
  getToken(): string | null {
    if (!this.token || this.state.expiresAt === null) return null
    return this.deps.now() < this.state.expiresAt - EXPIRY_MARGIN_MS ? this.token : null
  }

  /** Call from a click. `switchAccount` asks which Google account to use. */
  signIn(options: { switchAccount?: boolean } = {}): void {
    const request = () => {
      this.set({ status: 'signing_in', error: null })
      this.client!.requestAccessToken({
        prompt: options.switchAccount ? 'select_account' : '',
        ...(this.state.email && !options.switchAccount ? { login_hint: this.state.email } : {}),
      })
    }
    // Only the first call after a failed load takes this slower route.
    if (this.client) request()
    else this.preload().then(request, () => {})
  }

  /** A request was refused as unauthorized: the token is no good, whatever its clock says. */
  invalidate(): void {
    if (!this.token) return
    this.token = null
    clearTimeout(this.timer)
    this.set({ status: 'expired', expiresAt: null })
  }

  signOut(): void {
    const token = this.token
    this.token = null
    clearTimeout(this.timer)
    if (token) this.gis?.revoke?.(token)
    this.set({
      status: 'signed_out',
      email: null,
      expiresAt: null,
      error: null,
      everSignedIn: false,
    })
  }

  private onToken(response: TokenResponse): void {
    if (response.error || !response.access_token) {
      this.failed(response.error_description || SIGN_IN_ERRORS[response.error ?? ''] || 'Sign-in failed.')
      return
    }
    const seconds = Number(response.expires_in) || 3600
    const expiresAt = this.deps.now() + seconds * 1000
    this.token = response.access_token
    clearTimeout(this.timer)
    this.timer = setTimeout(
      () => this.expire(),
      Math.max(0, expiresAt - EXPIRY_MARGIN_MS - this.deps.now()),
    )
    this.set({ status: 'signed_in', expiresAt, error: null, everSignedIn: true })
    void this.loadEmail(response.access_token)
  }

  private onError(type: string, message?: string): void {
    this.failed(SIGN_IN_ERRORS[type] ?? (message || 'Sign-in failed.'))
  }

  /** Back to where we were before the attempt. */
  private failed(error: string): void {
    this.set({ status: this.state.everSignedIn ? 'expired' : 'signed_out', error })
  }

  private expire(): void {
    if (this.state.status === 'signed_in') this.set({ status: 'expired' })
  }

  private async loadEmail(token: string): Promise<void> {
    try {
      const response = await this.deps.fetch(USERINFO_URL, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) return
      const info = (await response.json()) as { email?: unknown }
      if (typeof info.email === 'string' && this.token === token) this.set({ email: info.email })
    } catch {
      // The header just won't name the account.
    }
  }
}
