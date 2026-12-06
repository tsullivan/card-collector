/** The one Google connection for this page: sign-in, file picker and the Sheets API. */
import { createFakeSession } from '../../dev/fakeSession.ts'
import { faultyFetch, parseFaults } from '../devFaults.ts'
import { GoogleAuth } from './auth.ts'
import { readGoogleConfig } from './config.ts'
import { SheetPicker } from './picker.ts'
import { createSheetsApi } from './sheetsApi.ts'
import type { SheetsApi } from './sheetsApi.ts'

export interface GoogleSession {
  auth: GoogleAuth
  picker: SheetPicker
  api: SheetsApi
}

let session: GoogleSession | null | undefined

/** Null when the app has no Google settings, so nothing can be saved. */
export function getSession(): GoogleSession | null {
  if (session !== undefined) return session
  // `npm run dev:fake`: a pretend Google, for looking at the interface. Dropped from production builds.
  if (import.meta.env.MODE === 'fake') return (session = createFakeSession(window.location.search))
  const config = readGoogleConfig(import.meta.env)
  if (!config) return (session = null)
  const auth = new GoogleAuth({ clientId: config.clientId })
  let sheetsFetch: typeof fetch = (input, init) => fetch(input, init)
  // Dropped from production builds, along with the fault code.
  if (import.meta.env.DEV) {
    sheetsFetch = faultyFetch(sheetsFetch, parseFaults(window.location.search))
  }
  return (session = {
    auth,
    picker: new SheetPicker({ apiKey: config.apiKey, appId: config.appId }),
    api: createSheetsApi({
      getToken: () => auth.getToken(),
      onUnauthorized: () => auth.invalidate(),
      fetch: sheetsFetch,
    }),
  })
}
