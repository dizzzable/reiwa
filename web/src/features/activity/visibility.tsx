import type { ReactNode } from 'react'
import { ActivityVisible } from './visibility-context'
import { hubIcons, hubTitle } from './hub'
import { useInventory } from './inventory'
import { useTranslation } from 'react-i18next'

export function ObservedNav({ children }: { children: ReactNode }) {
  const { items } = useInventory(true)
  return <ActivityVisible.Provider value={items.length > 0}>{children}</ActivityVisible.Provider>
}

export function ProfileAvailability({ children }: {
  children: (title: string, icon: ReactNode) => ReactNode
}) {
  const { t, i18n } = useTranslation()
  const { hub, items } = useInventory(true)
  const Icon = hubIcons[hub.icon]
  return items.length ? children(hubTitle(hub, i18n.language, t('bottomNav.activity')), <Icon className="size-5" />) : null
}
