import { ENTRY_DENSITY_CLASS, ENTRY_WIDTH_CLASS, type EntrySettings } from '@/lib/entry-settings'
import { cn } from '@/lib/utils'

// Keep the two axes independent. Classic centres the bounded column, split
// stretches that column and centres the bounded card inside it (Reiwa #28).
export function entryFrame(entry: EntrySettings) {
  const split = entry.format === 'split'
  return {
    main: cn(
      'relative z-10 mx-auto flex min-h-full w-full flex-col items-center justify-center py-8',
      split && 'lg:mx-0 lg:max-w-none lg:flex-row lg:items-stretch lg:justify-start lg:py-0',
    ),
    column: cn(
      'flex w-full flex-col items-center justify-center',
      ENTRY_DENSITY_CLASS[entry.density].column,
      split ? ['lg:w-1/2 lg:max-w-none lg:px-14', entry.side === 'right' && 'lg:order-2'] : ENTRY_WIDTH_CLASS[entry.width],
    ),
    card: cn(
      'flex w-full flex-col',
      split && ENTRY_WIDTH_CLASS[entry.width],
      ENTRY_DENSITY_CLASS[entry.density].sheet,
      entry.sheet === 'glass' && 'entry-panel',
    ),
  }
}
