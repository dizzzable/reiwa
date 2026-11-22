import type { ComponentProps } from 'react'

import { NetworkBg } from '@/components/ui/network-bg'
import { resolveEntryBackground } from '@/lib/auth-background'
import { useBranding } from '@/lib/branding-provider'

export function EntryBackground({ intensity }: { readonly intensity: ComponentProps<typeof NetworkBg>['intensity'] }) {
  const background = resolveEntryBackground(useBranding().branding?.authBackground)
  if (background === null) return <NetworkBg intensity={intensity} />
  return (
    <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden data-entry-background={background.kind}>
      {background.kind === 'video' ? (
        <video
          src={background.url}
          autoPlay={!prefersReducedMotion()}
          muted
          loop
          playsInline
          preload="auto"
          className="h-full w-full object-cover"
        />
      ) : (
        <img src={background.url} alt="" className="h-full w-full object-cover" />
      )}
      <div className="absolute inset-0 bg-(--brand-bg-primary) opacity-60" />
    </div>
  )
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}
