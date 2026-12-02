/** What identifies this app to Google. None of these are secrets. */
export interface GoogleConfig {
  clientId: string
  apiKey: string
  /** The Google Cloud project number, which the Picker needs. */
  appId: string
}

export function readGoogleConfig(env: Record<string, unknown>): GoogleConfig | null {
  const get = (name: string) => (typeof env[name] === 'string' ? (env[name] as string).trim() : '')
  const clientId = get('VITE_GOOGLE_CLIENT_ID')
  const apiKey = get('VITE_GOOGLE_API_KEY')
  const appId = get('VITE_GOOGLE_APP_ID')
  return clientId && apiKey && appId ? { clientId, apiKey, appId } : null
}
