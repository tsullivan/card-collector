import { useSyncExternalStore } from 'react'
import type { TransferHistory, TransferState } from '../lib/transferHistory.ts'

const EMPTY: TransferState = { records: [], storageError: false }
const subscribeNothing = () => () => {}
const empty = () => EMPTY

/** Recent transfers, or none when there's no history to show. */
export function useTransferState(history: TransferHistory | null): TransferState {
  return useSyncExternalStore(history?.subscribe ?? subscribeNothing, history?.getSnapshot ?? empty)
}
