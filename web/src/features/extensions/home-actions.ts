import { createContext } from 'react'
import type { HomeActions } from '@/lib/api-client/profile'

export const HomeActionLayout = createContext<HomeActions | undefined>(undefined)
