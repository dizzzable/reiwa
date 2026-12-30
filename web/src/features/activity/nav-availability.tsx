import { lazy, Suspense, type ReactNode } from 'react'
import { useBranding } from '@/lib/branding-provider'

import { ActivityVisible } from './visibility-context'

function Essentials({ children }: { children: ReactNode }) {
  return <ActivityVisible.Provider value={false}>{children}</ActivityVisible.Provider>
}

const ObservedNav = lazy(() => import('./visibility')
  .then(mod => ({ default: mod.ObservedNav }))
  .catch(() => ({ default: Essentials })))

export function NavAvailability({ children }: { children: ReactNode }) {
  const { branding } = useBranding()
  return branding.navItems?.some(item => item.id === 'activity' && item.visible)
    ? <Suspense fallback={<Essentials>{children}</Essentials>}><ObservedNav>{children}</ObservedNav></Suspense> : children
}
