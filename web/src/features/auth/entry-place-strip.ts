/** The card's width, its gap, and the strip's side padding (both sides) — what a row's capacity is counted from. */
export const STRIP_CARD_WIDTH = 148
const STRIP_GAP = 8
const STRIP_PADDING = 48
const STRIP_ROWS = 2

/**
 * How many cards the strip shows when the pane is `paneWidth` wide: at most two
 * full rows, and when the places do not fit, the last slot says how many more
 * there are («+N»). A card is never cut by the pane's edge.
 */
export function stripCapacity(total: number, paneWidth: number | null): { readonly shown: number; readonly more: number } {
  if (paneWidth === null) return { shown: total, more: 0 }
  const perRow = Math.max(1, Math.floor((paneWidth - STRIP_PADDING + STRIP_GAP) / (STRIP_CARD_WIDTH + STRIP_GAP)))
  const capacity = perRow * STRIP_ROWS
  if (total <= capacity) return { shown: total, more: 0 }
  return { shown: capacity - 1, more: total - (capacity - 1) }
}
