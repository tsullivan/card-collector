import { createContext, useContext } from 'react'

/**
 * Closes the popover around it. Pass `restoreFocus: false` when the action that closes it sends
 * focus somewhere else itself, such as the search box or a dialog.
 */
export type PopoverClose = (options?: { restoreFocus?: boolean }) => void

export const PopoverCloseContext = createContext<PopoverClose>(() => {})

/** For content inside a `Popover`. */
export function usePopoverClose(): PopoverClose {
  return useContext(PopoverCloseContext)
}
